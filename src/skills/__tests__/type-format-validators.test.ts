import { describe, expect, it } from 'vitest'
import type { DBTestConfig, MCPTools } from '../../types.js'
import { typeFormatValidators, __test } from '../type-format-validators.js'

function mkTools(badCount: number): MCPTools {
  return {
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
        {
          name: 'website',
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
    query: async () => ({ rows: [{ bad: badCount }], rowCount: 1 }),
    explain: async () => ({ plan: '' }),
    stats: async () => ({ version: 'x', tableCount: 1 }),
  }
}

const cfg: DBTestConfig = { provider: 'postgres', connectionString: 'x' }

describe('type-format-validators', () => {
  it('isStringy classifies common text types', () => {
    expect(__test.isStringy('varchar')).toBe(true)
    expect(__test.isStringy('text')).toBe(true)
    expect(__test.isStringy('integer')).toBe(false)
  })

  it('reports passed when no invalid values', async () => {
    const findings = await typeFormatValidators.run(mkTools(0), cfg)
    expect(findings.some((f) => f.severity === 'passed' && f.title.includes('email'))).toBe(true)
  })

  it('reports warning when invalid values found', async () => {
    const findings = await typeFormatValidators.run(mkTools(7), cfg)
    expect(
      findings.some((f) => f.severity === 'warning' && f.title.includes('Invalid email')),
    ).toBe(true)
  })
})
