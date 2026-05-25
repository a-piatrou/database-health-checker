import type { DBTestConfig, Finding, MCPTools, SkillDefinition } from '../types.js'
import { quoteIdentifier } from '../utils/sql.js'
import {
  classifyDrift,
  readBaseline,
  relativeDrift,
  thresholdsFromConfig,
  writeBaseline,
} from '../utils/baseline.js'

interface ColumnStats {
  count: number
  min: number
  max: number
  avg: number
  stddev: number
}

interface DistributionSnapshot {
  createdAt: string
  provider: string
  columns: Record<string, ColumnStats> // key: "table.column"
}

/**
 * Captures basic descriptive statistics (count, min, max, avg, stddev) for
 * every numeric column and compares them to a baseline snapshot. On the
 * first run with no baseline, an `info` finding is emitted and the snapshot
 * is persisted.
 *
 * Drift thresholds default to 20% warning, 50% critical and can be tuned
 * via `baselines.warnThreshold` / `baselines.criticalThreshold`.
 */
export const distributionDrift: SkillDefinition = {
  name: 'distribution-drift',
  description:
    'Compares numeric column distribution (avg/stddev/min/max) against a baseline snapshot',
  // Numeric stats are SQL-only; MongoDB skipped because aggregation cost is
  // very different and field types are dynamic.
  supportedProviders: ['postgres', 'mysql', 'mariadb', 'sqlite', 'mssql'],

  async run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]> {
    const findings: Finding[] = []
    const provider = config.provider as 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mssql'
    const baselinePath = config.baselines?.distribution
    if (!baselinePath) {
      return [
        {
          skill: 'distribution-drift',
          severity: 'info',
          title: 'No distribution baseline configured',
          detail:
            'Set `baselines.distribution` to a JSON file path in your config to enable distribution drift checks.',
        },
      ]
    }

    const current = await collectStats(tools, provider)

    const baseline = await readBaseline<DistributionSnapshot>(baselinePath)
    if (!baseline) {
      await writeBaseline<DistributionSnapshot>(baselinePath, current)
      findings.push({
        skill: 'distribution-drift',
        severity: 'info',
        title: 'Baseline snapshot saved',
        detail: `No previous baseline found. Saved current distribution snapshot to "${baselinePath}" with ${Object.keys(current.columns).length} columns.`,
      })
      return findings
    }

    const thresholds = thresholdsFromConfig(config)

    for (const [key, currentStats] of Object.entries(current.columns)) {
      const baseStats = baseline.columns[key]
      if (!baseStats) {
        findings.push({
          skill: 'distribution-drift',
          severity: 'info',
          title: `New numeric column: ${key}`,
          detail: `Column "${key}" was not in the baseline snapshot. avg=${currentStats.avg}.`,
        })
        continue
      }

      const drifts = {
        avg: relativeDrift(baseStats.avg, currentStats.avg),
        stddev: relativeDrift(baseStats.stddev, currentStats.stddev),
        count: relativeDrift(baseStats.count, currentStats.count),
      }
      const worst = Math.max(drifts.avg, drifts.stddev, drifts.count)
      const verdict = classifyDrift(worst, thresholds)

      if (verdict === 'passed') {
        findings.push({
          skill: 'distribution-drift',
          severity: 'passed',
          title: `Distribution stable: ${key}`,
          detail: `avg/stddev/count within ${(thresholds.warn * 100).toFixed(0)}% of baseline.`,
        })
      } else {
        findings.push({
          skill: 'distribution-drift',
          severity: verdict,
          title: `Distribution drift: ${key}`,
          detail: `avg drift=${pct(drifts.avg)}, stddev drift=${pct(drifts.stddev)}, row-count drift=${pct(drifts.count)}. Baseline avg=${baseStats.avg}, current avg=${currentStats.avg}.`,
          recommendation:
            'Investigate ETL/ingest changes or update the baseline if the new distribution is intentional.',
        })
      }
    }

    for (const key of Object.keys(baseline.columns)) {
      if (!(key in current.columns)) {
        findings.push({
          skill: 'distribution-drift',
          severity: 'warning',
          title: `Numeric column removed: ${key}`,
          detail: `Column "${key}" was in the baseline but is no longer present.`,
        })
      }
    }

    return findings
  },
}

function pct(n: number): string {
  if (!isFinite(n)) return '∞'
  return `${(n * 100).toFixed(1)}%`
}

async function collectStats(
  tools: MCPTools,
  provider: 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mssql',
): Promise<DistributionSnapshot> {
  const snap: DistributionSnapshot = {
    createdAt: new Date().toISOString(),
    provider,
    columns: {},
  }

  const tables = await tools.listTables()
  for (const table of tables) {
    let cols: { name: string; type: string }[]
    try {
      const schema = await tools.describeSchema(table)
      cols = schema.columns.map((c) => ({ name: c.name, type: c.type }))
    } catch {
      continue
    }
    for (const col of cols) {
      if (!isNumeric(col.type)) continue
      const q = (n: string) => quoteIdentifier(n, provider)
      const stddevExpr =
        provider === 'sqlite'
          ? '0 AS sd'
          : provider === 'mssql'
            ? `COALESCE(STDEV(${q(col.name)}),0) AS sd`
            : `COALESCE(STDDEV_SAMP(${q(col.name)}),0) AS sd`
      const sql = `SELECT COUNT(*) AS cnt, COALESCE(MIN(${q(col.name)}),0) AS mn, COALESCE(MAX(${q(col.name)}),0) AS mx, COALESCE(AVG(${q(col.name)}),0) AS av, ${stddevExpr} FROM ${q(table)}`
      try {
        const result = await tools.query(sql)
        const r = result.rows[0] ?? {}
        snap.columns[`${table}.${col.name}`] = {
          count: Number(r.cnt ?? 0),
          min: Number(r.mn ?? 0),
          max: Number(r.mx ?? 0),
          avg: Number(r.av ?? 0),
          stddev: Number(r.sd ?? 0),
        }
      } catch {
        // skip
      }
    }
  }

  return snap
}

function isNumeric(type: string): boolean {
  const t = type.toLowerCase()
  return (
    t === 'integer' ||
    t === 'int' ||
    t.startsWith('int') ||
    t.startsWith('bigint') ||
    t.startsWith('smallint') ||
    t.startsWith('numeric') ||
    t.startsWith('decimal') ||
    t.startsWith('double') ||
    t.startsWith('float') ||
    t === 'real' ||
    t === 'number'
  )
}

export const __test = { isNumeric }
