import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectCLI } from '../../cli/client.js'
import { cardinalityRegressions } from '../../skills/cardinality-regressions.js'
import { distributionDrift } from '../../skills/distribution-drift.js'
import { duplicateDetection } from '../../skills/duplicate-detection.js'
import { fkCycles } from '../../skills/fk-cycles.js'
import { fkViolations } from '../../skills/fk-violations.js'
import { indexCoverage } from '../../skills/index-coverage.js'
import { nullableAudit } from '../../skills/nullable-audit.js'
import { slowQueryCandidates } from '../../skills/slow-query-candidates.js'
import { tableStatistics } from '../../skills/table-statistics.js'
import { typeFormatValidators } from '../../skills/type-format-validators.js'
import type { MCPTools } from '../../types.js'
import { isPostgresAvailable, postgresConfig } from './setup.js'

let tools: MCPTools
let closeFn: (() => Promise<void>) | null = null
let available = false

beforeAll(async () => {
  available = await isPostgresAvailable()
  if (!available) {
    if (process.env.INTEGRATION) {
      throw new Error(
        'Integration tests requested (INTEGRATION=1) but Postgres is not reachable on localhost:5432. ' +
          'Run `docker compose up -d` and wait for Postgres to be ready before running the integration suite.',
      )
    }
    return
  }

  const connection = await connectCLI(postgresConfig.provider, postgresConfig.connectionString)
  tools = connection.tools
  closeFn = connection.close
}, 30_000)

afterAll(async () => {
  if (closeFn) await closeFn()
})

describe.skipIf(!process.env.INTEGRATION)('Postgres integration', () => {
  it('should connect and list tables', async () => {
    if (!available) return
    const tables = await tools.listTables()
    expect(tables.length).toBeGreaterThan(0)
    expect(tables).toContain('users')
    expect(tables).toContain('orders')
  })

  it('should detect FK violations (orphan row)', async () => {
    if (!available) return
    const findings = await fkViolations.run(tools, postgresConfig)
    const critical = findings.filter((f) => f.severity === 'critical')
    expect(critical.length).toBeGreaterThan(0)
    expect(critical.some((f) => f.title.includes('orders'))).toBe(true)
  })

  it('should detect unindexed FK columns', async () => {
    if (!available) return
    const findings = await indexCoverage.run(tools, postgresConfig)
    const unindexed = findings.filter(
      (f) => f.severity === 'critical' && f.title.includes('unindexed'),
    )
    expect(unindexed.length).toBeGreaterThan(0)
    expect(unindexed.some((f) => f.title.includes('user_id'))).toBe(true)
  })

  it('should detect NOT NULL candidates', async () => {
    if (!available) return
    const findings = await nullableAudit.run(tools, postgresConfig)
    const candidates = findings.filter(
      (f) => f.severity === 'info' && f.title.includes('NOT NULL candidate'),
    )
    expect(candidates.length).toBeGreaterThan(0)
    expect(candidates.some((f) => f.title.includes('phone'))).toBe(true)
  })

  it('should get database stats', async () => {
    if (!available) return
    const stats = await tools.stats()
    expect(stats.version).toContain('PostgreSQL')
    expect(stats.tableCount).toBeGreaterThan(0)
  })

  it('should detect FK cycles (self-references at minimum)', async () => {
    if (!available) return
    const findings = await fkCycles.run(tools, postgresConfig)
    // Categories has parent_id -> categories (self-ref). Expect at least one finding.
    expect(findings.length).toBeGreaterThan(0)
  })

  it('should detect duplicate-key candidate columns (email is unique => passed)', async () => {
    if (!available) return
    const findings = await duplicateDetection.run(tools, postgresConfig)
    expect(findings.length).toBeGreaterThan(0)
  })

  it('should run type-format validators on email columns', async () => {
    if (!available) return
    const findings = await typeFormatValidators.run(tools, postgresConfig)
    expect(findings.some((f) => f.title.toLowerCase().includes('email'))).toBe(true)
  })

  it('should produce a table-statistics summary', async () => {
    if (!available) return
    const findings = await tableStatistics.run(tools, postgresConfig)
    expect(findings.some((f) => f.title.includes('Table statistics summary'))).toBe(true)
  })

  it('should run slow-query-candidates without erroring', async () => {
    if (!available) return
    const findings = await slowQueryCandidates.run(tools, postgresConfig)
    expect(Array.isArray(findings)).toBe(true)
  })

  it('should write distribution-drift baseline on first run', async () => {
    if (!available) return
    const tmp = await mkdtemp(join(tmpdir(), 'dbtest-pg-dist-'))
    try {
      const findings = await distributionDrift.run(tools, {
        ...postgresConfig,
        baselines: { distribution: join(tmp, 'd.json') },
      })
      expect(findings.some((f) => f.title.includes('Baseline snapshot saved'))).toBe(true)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })

  it('should write cardinality-regressions baseline on first run', async () => {
    if (!available) return
    const tmp = await mkdtemp(join(tmpdir(), 'dbtest-pg-card-'))
    try {
      const findings = await cardinalityRegressions.run(tools, {
        ...postgresConfig,
        baselines: { cardinality: join(tmp, 'c.json') },
      })
      expect(findings.some((f) => f.title.includes('Baseline snapshot saved'))).toBe(true)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })
})
