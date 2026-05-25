import type { DBTestConfig, Finding, MCPTools, SkillDefinition } from '../types.js'
import { quoteIdentifier } from '../utils/sql.js'
import {
  classifyDrift,
  readBaseline,
  relativeDrift,
  thresholdsFromConfig,
  writeBaseline,
} from '../utils/baseline.js'

interface CardinalitySnapshot {
  createdAt: string
  provider: string
  tables: Record<string, number> // table name → row count
}

/**
 * Tracks per-table row counts (effectively primary-key cardinality) and
 * compares them to a baseline snapshot. Useful for catching tables that
 * unexpectedly grow, shrink, or are emptied between runs.
 */
export const cardinalityRegressions: SkillDefinition = {
  name: 'cardinality-regressions',
  description: 'Compares per-table row counts against a baseline snapshot',
  supportedProviders: ['postgres', 'mysql', 'mariadb', 'sqlite', 'mongodb', 'mssql'],

  async run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]> {
    const findings: Finding[] = []
    const baselinePath = config.baselines?.cardinality
    if (!baselinePath) {
      return [
        {
          skill: 'cardinality-regressions',
          severity: 'info',
          title: 'No cardinality baseline configured',
          detail:
            'Set `baselines.cardinality` to a JSON file path in your config to enable cardinality regression checks.',
        },
      ]
    }

    const current = await collect(tools, config)
    const baseline = await readBaseline<CardinalitySnapshot>(baselinePath)

    if (!baseline) {
      await writeBaseline(baselinePath, current)
      findings.push({
        skill: 'cardinality-regressions',
        severity: 'info',
        title: 'Baseline snapshot saved',
        detail: `No previous baseline found. Saved current row counts to "${baselinePath}" for ${Object.keys(current.tables).length} tables/collections.`,
      })
      return findings
    }

    const thresholds = thresholdsFromConfig(config)

    for (const [table, count] of Object.entries(current.tables)) {
      const before = baseline.tables[table]
      if (before === undefined) {
        findings.push({
          skill: 'cardinality-regressions',
          severity: 'info',
          title: `New table: ${table} (${count} rows)`,
          detail: `Table "${table}" was not in the baseline.`,
        })
        continue
      }
      const drift = relativeDrift(before, count)
      const verdict = classifyDrift(drift, thresholds)
      const direction = count >= before ? 'grew' : 'shrunk'
      if (verdict === 'passed') {
        findings.push({
          skill: 'cardinality-regressions',
          severity: 'passed',
          title: `Cardinality stable: ${table}`,
          detail: `Row count ${before} → ${count} (within ${(thresholds.warn * 100).toFixed(0)}%).`,
        })
      } else {
        findings.push({
          skill: 'cardinality-regressions',
          severity: verdict,
          title: `Cardinality ${direction}: ${table} (${before} → ${count})`,
          detail: `Row count ${direction} by ${(drift * 100).toFixed(1)}% (baseline ${before}, current ${count}).`,
          recommendation:
            count < before
              ? 'Investigate unexpected deletions or failed ingest.'
              : 'Investigate unexpected growth or update the baseline if the new size is intentional.',
        })
      }
    }

    for (const [table, before] of Object.entries(baseline.tables)) {
      if (!(table in current.tables)) {
        findings.push({
          skill: 'cardinality-regressions',
          severity: 'critical',
          title: `Table missing: ${table}`,
          detail: `Table "${table}" was in the baseline (${before} rows) but is no longer present.`,
        })
      }
    }

    return findings
  },
}

async function collect(tools: MCPTools, config: DBTestConfig): Promise<CardinalitySnapshot> {
  const snap: CardinalitySnapshot = {
    createdAt: new Date().toISOString(),
    provider: config.provider,
    tables: {},
  }
  const tables = await tools.listTables()
  for (const table of tables) {
    try {
      if (config.provider === 'mongodb') {
        const safeColl = table.replace(/"/g, '\\"')
        const result = await tools.query(
          `JSON.stringify({value: db["${safeColl}"].countDocuments({})})`,
        )
        const row = result.rows[0]
        const v = row ? Number(row.value ?? Object.values(row)[0]) : 0
        snap.tables[table] = isNaN(v) ? 0 : v
      } else {
        const provider = config.provider as 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mssql'
        const result = await tools.query(
          `SELECT COUNT(*) AS cnt FROM ${quoteIdentifier(table, provider)}`,
        )
        snap.tables[table] = Number(result.rows[0]?.cnt ?? 0)
      }
    } catch {
      snap.tables[table] = 0
    }
  }
  return snap
}
