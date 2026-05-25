import type { DBTestConfig, Finding, MCPTools, SkillDefinition } from '../types.js'
import { quoteIdentifier, quoteStringLiteral } from '../utils/sql.js'

const SCAN_ROW_THRESHOLD = 10_000

/**
 * Detects representative `SELECT * FROM <table> WHERE <indexed_col> = ?`
 * patterns that the database planner expects to scan a large fraction of
 * the table. Uses EXPLAIN to estimate cost. Designed to be cheap — runs at
 * most a couple of EXPLAINs per table.
 *
 * Specifically, for every table this skill:
 *   1. Picks the first non-PK column that has no index;
 *   2. Runs EXPLAIN on a `SELECT * WHERE col = <sample>` query;
 *   3. Flags the query when the planner expects a sequential scan over a
 *      large number of rows.
 */
export const slowQueryCandidates: SkillDefinition = {
  name: 'slow-query-candidates',
  description:
    'Uses EXPLAIN to flag predicates on un-indexed columns that the planner expects to scan many rows',
  // EXPLAIN semantics differ wildly across databases; MongoDB has its own
  // explain shape that is not currently parsed.
  supportedProviders: ['postgres', 'mysql', 'mariadb', 'sqlite', 'mssql'],

  async run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]> {
    const findings: Finding[] = []
    const provider = config.provider as 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mssql'
    const tables = await tools.listTables()

    for (const table of tables) {
      let columns: { name: string; type: string }[]
      let indexed = new Set<string>()
      try {
        const schema = await tools.describeSchema(table)
        columns = schema.columns.map((c) => ({ name: c.name, type: c.type }))
        for (const idx of schema.indexes) {
          for (const col of idx.columns) indexed.add(col)
        }
        if (indexed.size === 0) {
          // describeSchema may not populate indexes for every provider — fall back to listing
          indexed = await fallbackIndexedColumns(tools, table, provider)
        }
      } catch {
        continue
      }

      const candidate = columns.find(
        (c) => !indexed.has(c.name) && isFilterable(c.type) && c.name.toLowerCase() !== 'id',
      )
      if (!candidate) continue

      const q = (n: string) => quoteIdentifier(n, provider)
      const sql =
        provider === 'mssql'
          ? `SELECT TOP 1 * FROM ${q(table)} WHERE ${q(candidate.name)} = ${sampleLiteral(candidate.type)}`
          : `SELECT * FROM ${q(table)} WHERE ${q(candidate.name)} = ${sampleLiteral(candidate.type)} LIMIT 1`

      try {
        const plan = await tools.explain(sql)
        const verdict = analysePlan(plan.plan, provider)
        if (verdict.isSlow && verdict.estimatedRows >= SCAN_ROW_THRESHOLD) {
          findings.push({
            skill: 'slow-query-candidates',
            severity: 'warning',
            title: `Slow predicate: ${table}.${candidate.name}`,
            detail: `Filtering "${table}" by "${candidate.name}" appears to require a sequential scan over ~${verdict.estimatedRows.toLocaleString()} rows.`,
            query: sql,
            recommendation: `CREATE INDEX idx_${table}_${candidate.name} ON ${q(table)} (${q(candidate.name)});`,
          })
        }
      } catch {
        // EXPLAIN may not work for every backend / shape — skip silently.
      }
    }

    if (findings.length === 0) {
      findings.push({
        skill: 'slow-query-candidates',
        severity: 'passed',
        title: 'No obvious slow query candidates',
        detail: 'No un-indexed columns triggered a large sequential scan in the sampled queries.',
      })
    }

    return findings
  },
}

async function fallbackIndexedColumns(
  tools: MCPTools,
  table: string,
  provider: 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mssql',
): Promise<Set<string>> {
  const out = new Set<string>()
  try {
    if (provider === 'postgres') {
      const r = await tools.query(
        `SELECT indexdef FROM pg_indexes WHERE tablename = ${quoteStringLiteral(table)} AND schemaname = 'public'`,
      )
      for (const row of r.rows) {
        const m = String(row.indexdef ?? '').match(/\(([^)]+)\)/)
        if (m) for (const c of m[1].split(',')) out.add(c.trim().replace(/"/g, ''))
      }
    } else if (provider === 'mysql' || provider === 'mariadb') {
      const r = await tools.query(
        `SELECT COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${quoteStringLiteral(table)}`,
      )
      for (const row of r.rows) out.add(String(row.COLUMN_NAME))
    } else if (provider === 'sqlite') {
      const list = await tools.query(`PRAGMA index_list(${quoteIdentifier(table, provider)})`)
      for (const idx of list.rows) {
        try {
          const info = await tools.query(
            `PRAGMA index_info(${quoteIdentifier(String(idx.name), provider)})`,
          )
          for (const c of info.rows) out.add(String(c.name))
        } catch {
          // skip
        }
      }
    } else if (provider === 'mssql') {
      const r = await tools.query(
        `SELECT COL_NAME(ic.object_id, ic.column_id) AS column_name FROM sys.indexes i JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id WHERE i.object_id = OBJECT_ID(${quoteStringLiteral(table)}) AND i.type > 0`,
      )
      for (const row of r.rows) out.add(String(row.column_name))
    }
  } catch {
    // skip
  }
  return out
}

function isFilterable(type: string): boolean {
  const t = type.toLowerCase()
  return (
    t.includes('int') ||
    t.includes('char') ||
    t.includes('text') ||
    t.includes('numeric') ||
    t.includes('decimal') ||
    t === 'date' ||
    t === 'timestamp' ||
    t === 'real' ||
    t === 'double'
  )
}

function sampleLiteral(type: string): string {
  const t = type.toLowerCase()
  if (t.includes('int') || t.includes('numeric') || t.includes('real') || t.includes('double')) {
    return '0'
  }
  return "'__dbtest_sample__'"
}

interface PlanVerdict {
  isSlow: boolean
  estimatedRows: number
}

function analysePlan(plan: string, provider: string): PlanVerdict {
  const text = plan.toLowerCase()
  const isSlow = /(seq scan|table scan|all\b|full)/i.test(text)

  let estimatedRows = 0
  if (provider === 'postgres') {
    const m = plan.match(/rows=(\d+)/)
    if (m) estimatedRows = Number(m[1])
  } else if (provider === 'mysql' || provider === 'mariadb') {
    // EXPLAIN tabular output: "rows" column
    const m = plan.match(/\b(\d{4,})\b/)
    if (m) estimatedRows = Number(m[1])
  } else if (provider === 'sqlite') {
    if (text.includes('scan')) estimatedRows = SCAN_ROW_THRESHOLD
  } else if (provider === 'mssql') {
    if (text.includes('table scan') || text.includes('clustered index scan')) {
      estimatedRows = SCAN_ROW_THRESHOLD
    }
    const m = plan.match(/EstimateRows="?(\d+\.?\d*)"?/i)
    if (m) estimatedRows = Math.round(Number(m[1]))
  }

  return { isSlow, estimatedRows }
}

export const __test = { isFilterable, sampleLiteral, analysePlan }
