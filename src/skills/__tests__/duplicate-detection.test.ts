import { describe, expect, it } from 'vitest'
import type { DBTestConfig, MCPTools } from '../../types.js'
import { duplicateDetection, __test } from '../duplicate-detection.js'

function createMockTools(overrides: Partial<MCPTools> = {}): MCPTools {
  return {
    listTables: async () => ['users'],
    describeSchema: async (table) => ({
      name: table,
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
        {
          name: 'phone',
          type: 'varchar',
          nullable: true,
          defaultValue: null,
          isPrimaryKey: false,
          isForeignKey: false,
        },
      ],
      indexes: [],
      primaryKey: ['id'],
      foreignKeys: [],
    }),
    query: async () => ({ rows: [], rowCount: 0 }),
    explain: async () => ({ plan: '' }),
    stats: async () => ({ version: '15.0', tableCount: 1 }),
    ...overrides,
  }
}

const baseConfig: DBTestConfig = {
  provider: 'postgres',
  connectionString: 'postgresql://localhost/test',
}

describe('duplicate-detection', () => {
  it('detects candidate-key column patterns', () => {
    expect(__test.isCandidateKey('email')).toBe(true)
    expect(__test.isCandidateKey('username')).toBe(true)
    expect(__test.isCandidateKey('user_email')).toBe(true)
    expect(__test.isCandidateKey('id')).toBe(false)
    expect(__test.isCandidateKey('name')).toBe(false)
  })

  it('reports info when no candidate keys present', async () => {
    const tools = createMockTools({
      describeSchema: async () => ({
        name: 'x',
        columns: [
          {
            name: 'id',
            type: 'integer',
            nullable: false,
            defaultValue: null,
            isPrimaryKey: true,
            isForeignKey: false,
          },
        ],
        indexes: [],
        primaryKey: ['id'],
        foreignKeys: [],
      }),
    })
    const findings = await duplicateDetection.run(tools, baseConfig)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('info')
  })

  it('reports passed when candidate-key column has no duplicates', async () => {
    const tools = createMockTools({
      query: async () => ({ rows: [], rowCount: 0 }),
    })
    const findings = await duplicateDetection.run(tools, baseConfig)
    expect(findings.some((f) => f.severity === 'passed')).toBe(true)
  })

  it('reports critical when duplicates found', async () => {
    const tools = createMockTools({
      query: async () => ({ rows: [{ value: 'a@x.com', cnt: 2 }], rowCount: 1 }),
    })
    const findings = await duplicateDetection.run(tools, baseConfig)
    expect(findings.some((f) => f.severity === 'critical')).toBe(true)
  })
})
