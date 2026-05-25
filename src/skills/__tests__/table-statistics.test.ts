import { describe, expect, it } from 'vitest'
import type { DBTestConfig, MCPTools } from '../../types.js'
import { tableStatistics, __test } from '../table-statistics.js'

describe('table-statistics', () => {
  it('humanBytes formats sizes', () => {
    expect(__test.humanBytes(500)).toBe('500 B')
    expect(__test.humanBytes(2048)).toBe('2.0 KB')
    expect(__test.humanBytes(5 * 1024 * 1024)).toBe('5.0 MB')
  })

  it('emits summary finding', async () => {
    const tools: MCPTools = {
      listTables: async () => ['users'],
      describeSchema: async () => ({
        name: 'users',
        columns: [],
        indexes: [],
        primaryKey: [],
        foreignKeys: [],
      }),
      query: async () => ({ rows: [{ cnt: 10 }], rowCount: 1 }),
      explain: async () => ({ plan: '' }),
      stats: async () => ({ version: 'x', tableCount: 1 }),
    }
    const cfg: DBTestConfig = { provider: 'postgres', connectionString: 'x' }
    const findings = await tableStatistics.run(tools, cfg)
    expect(findings.some((f) => f.title.includes('Table statistics summary'))).toBe(true)
  })

  it('flags very large tables', async () => {
    const tools: MCPTools = {
      listTables: async () => ['big'],
      describeSchema: async () => ({
        name: 'big',
        columns: [],
        indexes: [],
        primaryKey: [],
        foreignKeys: [],
      }),
      query: async (sql) => {
        if (/COUNT\(\*\)/i.test(sql)) return { rows: [{ cnt: 2_000_000 }], rowCount: 1 }
        if (/pg_total_relation_size/.test(sql)) return { rows: [{ sz: 1024 }], rowCount: 1 }
        return { rows: [], rowCount: 0 }
      },
      explain: async () => ({ plan: '' }),
      stats: async () => ({ version: 'x', tableCount: 1 }),
    }
    const cfg: DBTestConfig = { provider: 'postgres', connectionString: 'x' }
    const findings = await tableStatistics.run(tools, cfg)
    expect(findings.some((f) => f.severity === 'warning' && f.title.includes('Very large'))).toBe(
      true,
    )
  })
})
