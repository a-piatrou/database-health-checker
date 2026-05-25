import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connectCLI } from '../../cli/client.js'
import { customAssertions } from '../../skills/custom-assertions.js'
import { duplicateDetection } from '../../skills/duplicate-detection.js'
import { indexCoverage } from '../../skills/index-coverage.js'
import { nullableAudit } from '../../skills/nullable-audit.js'
import { tableStatistics } from '../../skills/table-statistics.js'
import { typeFormatValidators } from '../../skills/type-format-validators.js'
import type { MCPTools } from '../../types.js'
import { isMongoDBAvailable, mongodbConfig } from './setup.js'

let tools: MCPTools
let closeFn: (() => Promise<void>) | null = null
let available = false

beforeAll(async () => {
  available = await isMongoDBAvailable()
  if (!available) {
    if (process.env.INTEGRATION) {
      throw new Error(
        'Integration tests requested (INTEGRATION=1) but MongoDB is not reachable on localhost:27017. ' +
          'Run `docker compose up -d` and wait for MongoDB to be ready before running the integration suite.',
      )
    }
    return
  }

  const connection = await connectCLI(mongodbConfig.provider, mongodbConfig.connectionString)
  tools = connection.tools
  closeFn = connection.close
}, 30_000)

afterAll(async () => {
  if (closeFn) await closeFn()
})

describe.skipIf(!process.env.INTEGRATION)('MongoDB integration', () => {
  it('should connect and list collections', async () => {
    if (!available) return
    const tables = await tools.listTables()
    expect(Array.isArray(tables)).toBe(true)
    expect(tables.length).toBeGreaterThan(0)
    expect(tables).toContain('users')
  })

  it('should get database stats', async () => {
    if (!available) return
    const stats = await tools.stats()
    expect(stats.version).toContain('MongoDB')
    expect(typeof stats.tableCount).toBe('number')
  })

  it('should run custom assertions', async () => {
    if (!available) return
    const findings = await customAssertions.run(tools, {
      ...mongodbConfig,
      assertions: [],
    })
    expect(findings.length).toBeGreaterThan(0)
    expect(findings[0].severity).toBe('info')
  })

  it('should report table statistics for collections', async () => {
    if (!available) return
    const findings = await tableStatistics.run(tools, mongodbConfig)
    expect(findings.some((f) => f.title.includes('Table statistics summary'))).toBe(true)
  })

  it('should detect required-field candidates via nullable-audit', async () => {
    if (!available) return
    const findings = await nullableAudit.run(tools, mongodbConfig)
    expect(findings.length).toBeGreaterThan(0)
  })

  it('should detect index coverage on collections', async () => {
    if (!available) return
    const findings = await indexCoverage.run(tools, mongodbConfig)
    expect(findings.length).toBeGreaterThan(0)
  })

  it('should run duplicate detection on email field', async () => {
    if (!available) return
    const findings = await duplicateDetection.run(tools, mongodbConfig)
    expect(findings.length).toBeGreaterThan(0)
  })

  it('should run type-format validators on email field', async () => {
    if (!available) return
    const findings = await typeFormatValidators.run(tools, mongodbConfig)
    expect(findings.length).toBeGreaterThan(0)
  })
})
