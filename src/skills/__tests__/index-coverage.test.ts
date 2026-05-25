import { describe, expect, it } from 'vitest'
import type { DBTestConfig, MCPTools } from '../../types.js'
import { indexCoverage } from '../index-coverage.js'

function createMockTools(overrides: Partial<MCPTools> = {}): MCPTools {
  return {
    listTables: async () => ['users', 'orders'],
    describeSchema: async () => ({
      name: 'test',
      columns: [],
      indexes: [],
      primaryKey: [],
      foreignKeys: [],
    }),
    query: async () => ({ rows: [], rowCount: 0 }),
    explain: async () => ({ plan: '' }),
    stats: async () => ({ version: '15.0', tableCount: 2 }),
    ...overrides,
  }
}

const baseConfig: DBTestConfig = {
  provider: 'postgres',
  connectionString: 'postgresql://localhost/test',
}

describe('index-coverage', () => {
  it('should report warning when table has no indexes', async () => {
    const tools = createMockTools({
      listTables: async () => ['empty_table'],
      query: async () => ({ rows: [], rowCount: 0 }),
    })

    const findings = await indexCoverage.run(tools, baseConfig)
    expect(findings.some((f) => f.severity === 'warning' && f.title.includes('No indexes'))).toBe(
      true,
    )
  })

  it('should report passed when table has indexes and no FK issues', async () => {
    const tools = createMockTools({
      listTables: async () => ['users'],
      query: async (sql: string) => {
        if (sql.includes('pg_indexes')) {
          return {
            rows: [
              {
                index_name: 'users_pkey',
                index_definition: 'CREATE UNIQUE INDEX users_pkey ON public.users USING btree (id)',
              },
            ],
            rowCount: 1,
          }
        }
        // FK query — no FK columns
        return { rows: [], rowCount: 0 }
      },
    })

    const findings = await indexCoverage.run(tools, baseConfig)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('passed')
    expect(findings[0].title).toContain('Indexes OK')
  })

  it('should report critical when FK column is not indexed', async () => {
    const tools = createMockTools({
      listTables: async () => ['orders'],
      query: async (sql: string) => {
        if (sql.includes('pg_indexes')) {
          return {
            rows: [
              {
                index_name: 'orders_pkey',
                index_definition:
                  'CREATE UNIQUE INDEX orders_pkey ON public.orders USING btree (id)',
              },
            ],
            rowCount: 1,
          }
        }
        if (sql.includes('FOREIGN KEY')) {
          return {
            rows: [{ column_name: 'user_id' }],
            rowCount: 1,
          }
        }
        return { rows: [], rowCount: 0 }
      },
    })

    const findings = await indexCoverage.run(tools, baseConfig)
    const critical = findings.find((f) => f.severity === 'critical')
    expect(critical).toBeDefined()
    expect(critical?.title).toContain('FK column unindexed')
    expect(critical?.title).toContain('user_id')
    expect(critical?.recommendation).toContain('CREATE INDEX')
  })

  it('should handle query failures gracefully', async () => {
    const tools = createMockTools({
      listTables: async () => ['broken_table'],
      query: async () => {
        throw new Error('connection refused')
      },
    })

    const findings = await indexCoverage.run(tools, baseConfig)
    expect(findings.some((f) => f.severity === 'warning')).toBe(true)
  })

  it('should not produce false passed findings for similarly-named tables', async () => {
    const tools = createMockTools({
      listTables: async () => ['users', 'admin_users'],
      query: async (sql: string) => {
        if (sql.includes('pg_indexes')) {
          return {
            rows: [{ index_name: 'pk', index_definition: 'CREATE INDEX pk ON t (id)' }],
            rowCount: 1,
          }
        }
        if (sql.includes('FOREIGN KEY')) {
          // users has no FK, admin_users has unindexed FK
          if (sql.includes("'users'")) {
            return { rows: [], rowCount: 0 }
          }
          return { rows: [{ column_name: 'user_id' }], rowCount: 1 }
        }
        return { rows: [], rowCount: 0 }
      },
    })

    const findings = await indexCoverage.run(tools, baseConfig)
    const usersPassed = findings.find((f) => f.title === 'Indexes OK: users')
    const adminCritical = findings.find((f) => f.title.includes('admin_users'))
    expect(usersPassed).toBeDefined()
    expect(adminCritical).toBeDefined()
  })
})
