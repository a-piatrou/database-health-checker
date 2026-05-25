import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DBTestConfig, MCPTools } from '../../types.js'
import { cardinalityRegressions } from '../cardinality-regressions.js'

let tmp: string
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'dbtest-card-'))
})
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true })
})

function mkTools(counts: Record<string, number>): MCPTools {
  return {
    listTables: async () => Object.keys(counts),
    describeSchema: async (table) => ({
      name: table,
      columns: [],
      indexes: [],
      primaryKey: [],
      foreignKeys: [],
    }),
    query: async (sql) => {
      const m = sql.match(/FROM\s+["`]?(\w+)/i)
      const table = m ? m[1] : ''
      return { rows: [{ cnt: counts[table] ?? 0 }], rowCount: 1 }
    },
    explain: async () => ({ plan: '' }),
    stats: async () => ({ version: 'x', tableCount: 0 }),
  }
}

const baseCfg: DBTestConfig = { provider: 'postgres', connectionString: 'x' }

describe('cardinality-regressions', () => {
  it('returns info when no baseline configured', async () => {
    const findings = await cardinalityRegressions.run(mkTools({ users: 100 }), baseCfg)
    expect(findings[0].severity).toBe('info')
  })

  it('saves snapshot on first run', async () => {
    const path = join(tmp, 'card.json')
    const cfg = { ...baseCfg, baselines: { cardinality: path } }
    const findings = await cardinalityRegressions.run(mkTools({ users: 100 }), cfg)
    expect(findings.some((f) => f.title.includes('Baseline snapshot saved'))).toBe(true)
  })

  it('reports passed when row count stable', async () => {
    const path = join(tmp, 'card.json')
    const cfg = { ...baseCfg, baselines: { cardinality: path } }
    await cardinalityRegressions.run(mkTools({ users: 100 }), cfg)
    const findings = await cardinalityRegressions.run(mkTools({ users: 105 }), cfg)
    expect(findings.some((f) => f.severity === 'passed')).toBe(true)
  })

  it('reports warning on growth > threshold', async () => {
    const path = join(tmp, 'card.json')
    const cfg = { ...baseCfg, baselines: { cardinality: path } }
    await cardinalityRegressions.run(mkTools({ users: 100 }), cfg)
    const findings = await cardinalityRegressions.run(mkTools({ users: 130 }), cfg)
    expect(findings.some((f) => f.severity === 'warning' && f.title.includes('grew'))).toBe(true)
  })

  it('reports critical when table missing', async () => {
    const path = join(tmp, 'card.json')
    const cfg = { ...baseCfg, baselines: { cardinality: path } }
    await cardinalityRegressions.run(mkTools({ users: 100, orders: 50 }), cfg)
    const findings = await cardinalityRegressions.run(mkTools({ users: 100 }), cfg)
    expect(
      findings.some((f) => f.severity === 'critical' && f.title.includes('Table missing')),
    ).toBe(true)
  })
})
