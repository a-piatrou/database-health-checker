import { describe, expect, it } from 'vitest'
import type { DBTestConfig, MCPTools } from '../../types.js'
import { fkViolations } from '../fk-violations.js'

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

describe('fk-violations', () => {
  it('should report info when no FK constraints exist', async () => {
    const tools = createMockTools({
      query: async () => ({ rows: [], rowCount: 0 }),
    })

    const findings = await fkViolations.run(tools, baseConfig)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('info')
    expect(findings[0].title).toContain('No foreign keys')
  })

  it('should report critical when orphaned rows are found', async () => {
    let callCount = 0
    const tools = createMockTools({
      query: async () => {
        callCount++
        if (callCount === 1) {
          // FK constraints query
          return {
            rows: [
              {
                constraint_name: 'fk_orders_user',
                source_table: 'orders',
                source_column: 'user_id',
                target_table: 'users',
                target_column: 'id',
              },
            ],
            rowCount: 1,
          }
        }
        // Violation count query
        return { rows: [{ orphan_count: 5 }], rowCount: 1 }
      },
    })

    const findings = await fkViolations.run(tools, baseConfig)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('critical')
    expect(findings[0].title).toContain('FK violation')
    expect(findings[0].recommendation).toBeDefined()
  })

  it('should report passed when no orphaned rows exist', async () => {
    let callCount = 0
    const tools = createMockTools({
      query: async () => {
        callCount++
        if (callCount === 1) {
          return {
            rows: [
              {
                constraint_name: 'fk_orders_user',
                source_table: 'orders',
                source_column: 'user_id',
                target_table: 'users',
                target_column: 'id',
              },
            ],
            rowCount: 1,
          }
        }
        return { rows: [{ orphan_count: 0 }], rowCount: 1 }
      },
    })

    const findings = await fkViolations.run(tools, baseConfig)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('passed')
  })

  it('should handle query failures gracefully', async () => {
    const tools = createMockTools({
      query: async () => {
        throw new Error('connection refused')
      },
    })

    const findings = await fkViolations.run(tools, baseConfig)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('warning')
  })
})
