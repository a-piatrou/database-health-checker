import { describe, expect, it } from 'vitest'
import type { DBTestConfig, MCPTools } from '../../types.js'
import { fkCycles, __test } from '../fk-cycles.js'

function tools(rows: Record<string, unknown>[]): MCPTools {
  return {
    listTables: async () => ['a', 'b', 'c'],
    describeSchema: async () => ({
      name: 'x',
      columns: [],
      indexes: [],
      primaryKey: [],
      foreignKeys: [],
    }),
    query: async () => ({ rows, rowCount: rows.length }),
    explain: async () => ({ plan: '' }),
    stats: async () => ({ version: 'x', tableCount: 0 }),
  }
}

const cfg: DBTestConfig = { provider: 'postgres', connectionString: 'x' }

describe('fk-cycles', () => {
  it('canonicalCycle rotates to lex-smallest first', () => {
    expect(__test.canonicalCycle(['b', 'c', 'a', 'b'])).toBe('a->b->c')
    expect(__test.canonicalCycle(['a', 'b', 'a'])).toBe('a->b')
  })

  it('reports info when no FKs', async () => {
    const findings = await fkCycles.run(tools([]), cfg)
    expect(findings[0].severity).toBe('info')
  })

  it('reports info on self-reference', async () => {
    const findings = await fkCycles.run(
      tools([{ source: 'a', target: 'a', via: 'parent_id' }]),
      cfg,
    )
    expect(findings.some((f) => f.title.includes('Self-reference'))).toBe(true)
  })

  it('detects multi-table cycle', async () => {
    const findings = await fkCycles.run(
      tools([
        { source: 'a', target: 'b', via: 'x' },
        { source: 'b', target: 'a', via: 'y' },
      ]),
      cfg,
    )
    expect(findings.some((f) => f.severity === 'warning' && f.title.includes('cycle'))).toBe(true)
  })

  it('reports passed when no cycles', async () => {
    const findings = await fkCycles.run(tools([{ source: 'a', target: 'b', via: 'x' }]), cfg)
    expect(findings.some((f) => f.severity === 'passed')).toBe(true)
  })
})
