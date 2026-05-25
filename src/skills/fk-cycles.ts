import type { DBTestConfig, Finding, MCPTools, SkillDefinition } from '../types.js'
import { quoteIdentifier } from '../utils/sql.js'

interface Edge {
  source: string
  target: string
  via: string // column name on source
}

/**
 * Detects foreign key cycles between tables (self-references and longer loops
 * such as A → B → A or A → B → C → A).
 *
 * Self-references are reported as `info` (often legitimate, e.g. tree
 * structures) but flagged so the user can ensure they handle them safely.
 * Multi-table cycles are reported as `warning` because they typically
 * indicate a broken data model and make seeding / deletion order ambiguous.
 */
export const fkCycles: SkillDefinition = {
  name: 'fk-cycles',
  description: 'Detects foreign-key cycles (self-references and multi-table loops)',
  // FK cycles are a relational concept; MongoDB has no FK constraints to inspect.
  supportedProviders: ['postgres', 'mysql', 'mariadb', 'sqlite', 'mssql'],

  async run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]> {
    const findings: Finding[] = []
    const provider = config.provider as 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mssql'
    const edges = await collectEdges(tools, provider)

    if (edges.length === 0) {
      findings.push({
        skill: 'fk-cycles',
        severity: 'info',
        title: 'No foreign keys to inspect',
        detail: 'No FK constraints were found, so no cycles can exist.',
      })
      return findings
    }

    // Self references
    const selfRefs = edges.filter((e) => e.source === e.target)
    for (const sr of selfRefs) {
      findings.push({
        skill: 'fk-cycles',
        severity: 'info',
        title: `Self-reference: ${sr.source}.${sr.via}`,
        detail: `Table "${sr.source}" references itself via column "${sr.via}" (e.g. tree/parent structure). Make sure deletes/updates handle the recursion.`,
      })
    }

    // Multi-table cycles via DFS
    const adjacency = new Map<string, Edge[]>()
    for (const e of edges) {
      if (e.source === e.target) continue
      const list = adjacency.get(e.source) ?? []
      list.push(e)
      adjacency.set(e.source, list)
    }

    const seenCycles = new Set<string>()

    function dfs(node: string, path: string[], stack: Set<string>): void {
      const next = adjacency.get(node) ?? []
      for (const edge of next) {
        if (stack.has(edge.target)) {
          const startIdx = path.indexOf(edge.target)
          const cycle = [...path.slice(startIdx), edge.target]
          const key = canonicalCycle(cycle)
          if (!seenCycles.has(key)) {
            seenCycles.add(key)
            findings.push({
              skill: 'fk-cycles',
              severity: 'warning',
              title: `FK cycle: ${cycle.join(' → ')}`,
              detail: `Foreign-key cycle detected across tables: ${cycle.join(' → ')}. This makes seeding and deletion order ambiguous.`,
              recommendation:
                'Break the cycle by making one column nullable and inserting in two passes, or by removing the redundant FK.',
            })
          }
          continue
        }
        stack.add(edge.target)
        path.push(edge.target)
        dfs(edge.target, path, stack)
        path.pop()
        stack.delete(edge.target)
      }
    }

    for (const start of adjacency.keys()) {
      dfs(start, [start], new Set([start]))
    }

    if (findings.length === 0) {
      findings.push({
        skill: 'fk-cycles',
        severity: 'passed',
        title: 'No FK cycles detected',
        detail: `Inspected ${edges.length} foreign key constraint(s); no cycles found.`,
      })
    }

    return findings
  },
}

function canonicalCycle(cycle: string[]): string {
  // Drop the trailing duplicate that closes the cycle, then rotate so the
  // lexicographically smallest table is first.
  const nodes = cycle.slice(0, -1)
  let minIdx = 0
  for (let i = 1; i < nodes.length; i++) {
    if (nodes[i] < nodes[minIdx]) minIdx = i
  }
  const rotated = [...nodes.slice(minIdx), ...nodes.slice(0, minIdx)]
  return rotated.join('->')
}

async function collectEdges(
  tools: MCPTools,
  provider: 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mssql',
): Promise<Edge[]> {
  if (provider === 'sqlite') {
    const edges: Edge[] = []
    const tables = await tools.listTables()
    for (const table of tables) {
      try {
        const result = await tools.query(
          `PRAGMA foreign_key_list(${quoteIdentifier(table, provider)})`,
        )
        for (const row of result.rows) {
          edges.push({
            source: table,
            target: String(row.table),
            via: String(row.from),
          })
        }
      } catch {
        // skip
      }
    }
    return edges
  }

  let sql: string
  if (provider === 'postgres') {
    sql = `SELECT kcu.table_name AS source, ccu.table_name AS target, kcu.column_name AS via
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
         JOIN information_schema.constraint_column_usage ccu
           ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
         WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'`
  } else if (provider === 'mssql') {
    sql = `SELECT
         OBJECT_NAME(fk.parent_object_id) AS source,
         OBJECT_NAME(fkc.referenced_object_id) AS target,
         COL_NAME(fkc.parent_object_id, fkc.parent_column_id) AS via
       FROM sys.foreign_keys fk
       JOIN sys.foreign_key_columns fkc
         ON fk.object_id = fkc.constraint_object_id
       WHERE SCHEMA_NAME(fk.schema_id) = SCHEMA_NAME()`
  } else {
    sql = `SELECT TABLE_NAME AS source, REFERENCED_TABLE_NAME AS target, COLUMN_NAME AS via
         FROM information_schema.KEY_COLUMN_USAGE
         WHERE REFERENCED_TABLE_NAME IS NOT NULL AND TABLE_SCHEMA = DATABASE()`
  }
  try {
    const res = await tools.query(sql)
    return res.rows.map((r) => ({
      source: String(r.source),
      target: String(r.target),
      via: String(r.via),
    }))
  } catch {
    return []
  }
}

export const __test = { canonicalCycle }
