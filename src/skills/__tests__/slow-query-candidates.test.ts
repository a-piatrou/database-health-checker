import { describe, expect, it } from 'vitest'
import type { DBTestConfig, MCPTools } from '../../types.js'
import { slowQueryCandidates, __test } from '../slow-query-candidates.js'

describe('slow-query-candidates', () => {
  it('analysePlan detects seq scan', () => {
    const v = __test.analysePlan(
      'Seq Scan on users (cost=0.00..15000.00 rows=50000 width=10)',
      'postgres',
    )
    expect(v.isSlow).toBe(true)
    expect(v.estimatedRows).toBe(50000)
  })

  it('reports passed when planner uses index', async () => {
    const tools: MCPTools = {
      listTables: async () => ['users'],
      describeSchema: async () => ({
        name: 'users',
        columns: [
          {
            name: 'id',
            type: 'integer',
            nullable: false,
            defaultValue: null,
            isPrimaryKey: true,
            isForeignKey: false,
          },
          {
            name: 'email',
            type: 'varchar',
            nullable: false,
            defaultValue: null,
            isPrimaryKey: false,
            isForeignKey: false,
          },
        ],
        indexes: [{ name: 'idx_email', columns: ['email'], unique: true }],
        primaryKey: ['id'],
        foreignKeys: [],
      }),
      query: async () => ({ rows: [], rowCount: 0 }),
      explain: async () => ({ plan: 'Index Scan on idx_email rows=1' }),
      stats: async () => ({ version: 'x', tableCount: 1 }),
    }
    const cfg: DBTestConfig = { provider: 'postgres', connectionString: 'x' }
    const findings = await slowQueryCandidates.run(tools, cfg)
    expect(findings.some((f) => f.severity === 'passed')).toBe(true)
  })

  it('warns on large seq scan', async () => {
    const tools: MCPTools = {
      listTables: async () => ['big'],
      describeSchema: async () => ({
        name: 'big',
        columns: [
          {
            name: 'id',
            type: 'integer',
            nullable: false,
            defaultValue: null,
            isPrimaryKey: true,
            isForeignKey: false,
          },
          {
            name: 'note',
            type: 'text',
            nullable: true,
            defaultValue: null,
            isPrimaryKey: false,
            isForeignKey: false,
          },
        ],
        indexes: [{ name: 'big_pkey', columns: ['id'], unique: true }],
        primaryKey: ['id'],
        foreignKeys: [],
      }),
      query: async () => ({ rows: [], rowCount: 0 }),
      explain: async () => ({ plan: 'Seq Scan on big (cost=... rows=99999 width=...)' }),
      stats: async () => ({ version: 'x', tableCount: 1 }),
    }
    const cfg: DBTestConfig = { provider: 'postgres', connectionString: 'x' }
    const findings = await slowQueryCandidates.run(tools, cfg)
    expect(
      findings.some((f) => f.severity === 'warning' && f.title.includes('Slow predicate')),
    ).toBe(true)
  })
})
