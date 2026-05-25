import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connectCLI } from '../../cli/client.js'
import { fkViolations } from '../../skills/fk-violations.js'
import { indexCoverage } from '../../skills/index-coverage.js'
import { nullableAudit } from '../../skills/nullable-audit.js'
import type { MCPTools } from '../../types.js'
import { isMySQLAvailable, mysqlConfig } from './setup.js'

let tools: MCPTools
let closeFn: (() => Promise<void>) | null = null
let available = false

beforeAll(async () => {
  available = await isMySQLAvailable()
  if (!available) {
    if (process.env.INTEGRATION) {
      throw new Error(
        'Integration tests requested (INTEGRATION=1) but MySQL is not reachable on localhost:3308. ' +
          'Run `docker compose up -d` and wait for MySQL to be ready before running the integration suite.',
      )
    }
    return
  }

  const connection = await connectCLI(mysqlConfig.provider, mysqlConfig.connectionString)
  tools = connection.tools
  closeFn = connection.close
}, 30_000)

afterAll(async () => {
  if (closeFn) await closeFn()
})

describe.skipIf(!process.env.INTEGRATION)('MySQL integration', () => {
  it('should connect and list tables', async () => {
    if (!available) return
    const tables = await tools.listTables()
    expect(tables.length).toBeGreaterThan(0)
    expect(tables).toContain('users')
  })

  it('should detect FK violations', async () => {
    if (!available) return
    const findings = await fkViolations.run(tools, mysqlConfig)
    const critical = findings.filter((f) => f.severity === 'critical')
    expect(critical.length).toBeGreaterThan(0)
  })

  it('should report index coverage (MySQL auto-indexes FK columns)', async () => {
    if (!available) return
    const findings = await indexCoverage.run(tools, mysqlConfig)
    expect(findings.length).toBeGreaterThan(0)
    const passed = findings.filter((f) => f.severity === 'passed')
    expect(passed.length).toBeGreaterThan(0)
  })

  it('should detect NOT NULL candidates', async () => {
    if (!available) return
    const findings = await nullableAudit.run(tools, mysqlConfig)
    const candidates = findings.filter((f) => f.severity === 'info')
    expect(candidates.length).toBeGreaterThan(0)
  })
})
