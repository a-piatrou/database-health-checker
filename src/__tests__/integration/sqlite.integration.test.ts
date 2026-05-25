import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connectCLI } from '../../cli/client.js'
import { fkViolations } from '../../skills/fk-violations.js'
import { indexCoverage } from '../../skills/index-coverage.js'
import { nullableAudit } from '../../skills/nullable-audit.js'
import type { MCPTools } from '../../types.js'
import { isSQLiteAvailable, sqliteConfig } from './setup.js'

let tools: MCPTools
let closeFn: (() => Promise<void>) | null = null
let available = false

beforeAll(async () => {
  available = await isSQLiteAvailable()
  if (!available) {
    if (process.env.INTEGRATION) {
      throw new Error(
        'Integration tests requested (INTEGRATION=1) but sqlite3 binary is not available on PATH.',
      )
    }
    return
  }

  const connection = await connectCLI(sqliteConfig.provider, sqliteConfig.connectionString)
  tools = connection.tools
  closeFn = connection.close
}, 30_000)

afterAll(async () => {
  if (closeFn) await closeFn()
})

describe.skipIf(!process.env.INTEGRATION)('SQLite integration', () => {
  it('should connect and list tables', async () => {
    if (!available) return
    const tables = await tools.listTables()
    expect(Array.isArray(tables)).toBe(true)
  })

  it('should get database stats', async () => {
    if (!available) return
    const stats = await tools.stats()
    expect(stats.version).toBeTruthy()
    expect(typeof stats.tableCount).toBe('number')
  })

  it('should run fk-violations skill', async () => {
    if (!available) return
    const findings = await fkViolations.run(tools, sqliteConfig)
    expect(Array.isArray(findings)).toBe(true)
  })

  it('should run index-coverage skill', async () => {
    if (!available) return
    const findings = await indexCoverage.run(tools, sqliteConfig)
    expect(Array.isArray(findings)).toBe(true)
  })

  it('should run nullable-audit skill', async () => {
    if (!available) return
    const findings = await nullableAudit.run(tools, sqliteConfig)
    expect(Array.isArray(findings)).toBe(true)
  })
})
