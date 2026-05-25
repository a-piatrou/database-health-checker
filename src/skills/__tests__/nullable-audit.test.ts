import { describe, expect, it } from 'vitest'
import type { DBTestConfig, MCPTools } from '../../types.js'
import { nullableAudit } from '../nullable-audit.js'

function createMockTools(overrides: Partial<MCPTools> = {}): MCPTools {
  return {
    listTables: async () => ['users'],
    describeSchema: async () => ({
      name: 'test',
      columns: [],
      indexes: [],
      primaryKey: [],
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

describe('nullable-audit', () => {
  it('should report passed when no nullable columns exist', async () => {
    const tools = createMockTools({
      query: async () => ({ rows: [], rowCount: 0 }),
    })

    const findings = await nullableAudit.run(tools, baseConfig)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('passed')
    expect(findings[0].title).toContain('No nullable columns')
  })

  it('should report info for NOT NULL candidates (0 nulls)', async () => {
    let callCount = 0
    const tools = createMockTools({
      query: async () => {
        callCount++
        if (callCount === 1) {
          return {
            rows: [{ table_name: 'users', column_name: 'bio', data_type: 'text' }],
            rowCount: 1,
          }
        }
        return { rows: [{ null_count: 0 }], rowCount: 1 }
      },
    })

    const findings = await nullableAudit.run(tools, baseConfig)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('info')
    expect(findings[0].title).toContain('NOT NULL candidate')
    expect(findings[0].recommendation).toContain('SET NOT NULL')
  })

  it('should not report columns that have NULLs', async () => {
    let callCount = 0
    const tools = createMockTools({
      query: async () => {
        callCount++
        if (callCount === 1) {
          return {
            rows: [{ table_name: 'users', column_name: 'bio', data_type: 'text' }],
            rowCount: 1,
          }
        }
        return { rows: [{ null_count: 5 }], rowCount: 1 }
      },
    })

    const findings = await nullableAudit.run(tools, baseConfig)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('passed')
    expect(findings[0].title).toContain('All nullable columns contain NULLs')
  })

  it('should handle metadata query failure', async () => {
    const tools = createMockTools({
      query: async () => {
        throw new Error('connection refused')
      },
    })

    const findings = await nullableAudit.run(tools, baseConfig)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('warning')
  })

  it('should use MySQL-specific recommendation', async () => {
    let callCount = 0
    const tools = createMockTools({
      query: async () => {
        callCount++
        if (callCount === 1) {
          return {
            rows: [{ table_name: 'users', column_name: 'bio', data_type: 'text' }],
            rowCount: 1,
          }
        }
        return { rows: [{ null_count: 0 }], rowCount: 1 }
      },
    })

    const mysqlConfig: DBTestConfig = { ...baseConfig, provider: 'mysql' }
    const findings = await nullableAudit.run(tools, mysqlConfig)
    expect(findings).toHaveLength(1)
    expect(findings[0].recommendation).toContain('MODIFY COLUMN')
  })

  it('should use SQLite-specific path', async () => {
    const tools = createMockTools({
      listTables: async () => ['users'],
      query: async (sql: string) => {
        if (sql.includes('PRAGMA table_info')) {
          return {
            rows: [{ name: 'bio', type: 'TEXT', notnull: 0, pk: 0 }],
            rowCount: 1,
          }
        }
        // null count query
        return { rows: [{ null_count: 0 }], rowCount: 1 }
      },
    })

    const sqliteConfig: DBTestConfig = {
      ...baseConfig,
      provider: 'sqlite',
      connectionString: './test.db',
    }
    const findings = await nullableAudit.run(tools, sqliteConfig)
    expect(
      findings.some((f) => f.severity === 'info' && f.title.includes('NOT NULL candidate')),
    ).toBe(true)
    expect(findings[0].recommendation).toContain('table recreation')
  })
})
