import type { DBTestConfig, Finding, MCPTools, SkillDefinition } from '../types.js'
import { quoteIdentifier, quoteStringLiteral } from '../utils/sql.js'

interface TableStat {
  table: string
  rowCount: number
  sizeBytes?: number
  bloatRatio?: number
}

const HUGE_TABLE_ROWS = 1_000_000
const HUGE_TABLE_BYTES = 5 * 1024 * 1024 * 1024 // 5 GB
const BLOAT_WARN = 0.3
const BLOAT_CRITICAL = 0.6

/**
 * Collects per-table row counts, sizes, and bloat ratios. Emits warnings for
 * extremely large tables (so the user can plan partitioning/archival) and
 * for tables with high dead-tuple ratios on PostgreSQL.
 */
export const tableStatistics: SkillDefinition = {
  name: 'table-statistics',
  description: 'Reports per-table row counts, sizes, and (where available) bloat ratios',
  supportedProviders: ['postgres', 'mysql', 'mariadb', 'sqlite', 'mongodb', 'mssql'],

  async run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]> {
    const findings: Finding[] = []
    const stats = await collect(tools, config)

    if (stats.length === 0) {
      findings.push({
        skill: 'table-statistics',
        severity: 'info',
        title: 'No tables found',
        detail: 'Database appears empty or schema is inaccessible.',
      })
      return findings
    }

    for (const s of stats) {
      const sizeStr = s.sizeBytes !== undefined ? ` (${humanBytes(s.sizeBytes)})` : ''
      if (s.rowCount >= HUGE_TABLE_ROWS || (s.sizeBytes ?? 0) >= HUGE_TABLE_BYTES) {
        findings.push({
          skill: 'table-statistics',
          severity: 'warning',
          title: `Very large table: ${s.table}${sizeStr}`,
          detail: `Table "${s.table}" has ${s.rowCount.toLocaleString()} rows${sizeStr}. Consider partitioning or archival.`,
        })
      }
      if (s.bloatRatio !== undefined) {
        if (s.bloatRatio >= BLOAT_CRITICAL) {
          findings.push({
            skill: 'table-statistics',
            severity: 'critical',
            title: `Severe bloat: ${s.table}`,
            detail: `Table "${s.table}" has ${(s.bloatRatio * 100).toFixed(1)}% dead tuples. Run VACUUM FULL or pg_repack.`,
            recommendation: `VACUUM FULL ${quoteIdentifier(s.table, 'postgres')};`,
          })
        } else if (s.bloatRatio >= BLOAT_WARN) {
          findings.push({
            skill: 'table-statistics',
            severity: 'warning',
            title: `Bloat: ${s.table}`,
            detail: `Table "${s.table}" has ${(s.bloatRatio * 100).toFixed(1)}% dead tuples.`,
            recommendation: `VACUUM ANALYZE ${quoteIdentifier(s.table, 'postgres')};`,
          })
        }
      }
    }

    findings.push({
      skill: 'table-statistics',
      severity: 'info',
      title: 'Table statistics summary',
      detail: `Inspected ${stats.length} table(s). Total rows: ${stats.reduce((a, s) => a + s.rowCount, 0).toLocaleString()}.`,
      result: stats,
    })

    return findings
  },
}

async function collect(tools: MCPTools, config: DBTestConfig): Promise<TableStat[]> {
  const tables = await tools.listTables()
  const stats: TableStat[] = []
  const { provider } = config

  for (const table of tables) {
    const stat: TableStat = { table, rowCount: 0 }
    try {
      if (provider === 'mongodb') {
        const safeColl = table.replace(/"/g, '\\"')
        const cnt = await tools.query(
          `JSON.stringify({value: db["${safeColl}"].countDocuments({})})`,
        )
        const row = cnt.rows[0]
        stat.rowCount = row ? Number(row.value ?? Object.values(row)[0]) : 0
        try {
          const sz = await tools.query(`JSON.stringify({value: db["${safeColl}"].stats().size})`)
          const sr = sz.rows[0]
          stat.sizeBytes = sr ? Number(sr.value ?? Object.values(sr)[0]) : undefined
        } catch {
          // mongo stats unavailable
        }
      } else {
        const p = provider as 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mssql'
        const cntRes = await tools.query(`SELECT COUNT(*) AS cnt FROM ${quoteIdentifier(table, p)}`)
        stat.rowCount = Number(cntRes.rows[0]?.cnt ?? 0)

        if (p === 'postgres') {
          try {
            const sz = await tools.query(
              `SELECT pg_total_relation_size(${quoteStringLiteral(table)}) AS sz`,
            )
            stat.sizeBytes = Number(sz.rows[0]?.sz ?? 0)
          } catch {
            // skip
          }
          try {
            const bloat = await tools.query(
              `SELECT n_dead_tup, n_live_tup FROM pg_stat_user_tables WHERE relname = ${quoteStringLiteral(table)}`,
            )
            const r = bloat.rows[0]
            if (r) {
              const dead = Number(r.n_dead_tup ?? 0)
              const live = Number(r.n_live_tup ?? 0)
              if (dead + live > 0) stat.bloatRatio = dead / (dead + live)
            }
          } catch {
            // skip
          }
        } else if (p === 'mysql' || p === 'mariadb') {
          try {
            const sz = await tools.query(
              `SELECT (DATA_LENGTH + INDEX_LENGTH) AS sz FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${quoteStringLiteral(table)}`,
            )
            stat.sizeBytes = Number(sz.rows[0]?.sz ?? 0)
          } catch {
            // skip
          }
        } else if (p === 'mssql') {
          try {
            const sz = await tools.query(
              `SELECT SUM(ps.used_page_count) * 8 * 1024 AS sz FROM sys.dm_db_partition_stats ps JOIN sys.tables t ON ps.object_id = t.object_id WHERE t.name = ${quoteStringLiteral(table)} AND SCHEMA_NAME(t.schema_id) = SCHEMA_NAME()`,
            )
            stat.sizeBytes = Number(sz.rows[0]?.sz ?? 0)
          } catch {
            // skip
          }
        }
      }
    } catch {
      // skip table
    }
    stats.push(stat)
  }
  return stats
}

function humanBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}

export const __test = { humanBytes }
