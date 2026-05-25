import { describe, expect, it } from 'vitest'
import type { DBTestConfig, MCPTools } from '../../types.js'
import { customAssertions } from '../custom-assertions.js'

function createMockTools(overrides: Partial<MCPTools> = {}): MCPTools {
  return {
    listTables: async () => [],
    describeSchema: async () => ({
      name: 'test',
      columns: [],
      indexes: [],
      primaryKey: [],
      foreignKeys: [],
    }),
    query: async () => ({ rows: [], rowCount: 0 }),
    explain: async () => ({ plan: '' }),
    stats: async () => ({ version: '15.0', tableCount: 0 }),
    ...overrides,
  }
}

describe('custom-assertions', () => {
  it('should report info when no assertions configured', async () => {
    const tools = createMockTools()
    const config: DBTestConfig = {
      provider: 'postgres',
      connectionString: 'postgresql://localhost/test',
    }

    const findings = await customAssertions.run(tools, config)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('info')
    expect(findings[0].title).toContain('No assertions')
  })

  it('should pass when assertion result matches expectation', async () => {
    const tools = createMockTools({
      query: async () => ({ rows: [{ count: 10 }], rowCount: 1 }),
    })
    const config: DBTestConfig = {
      provider: 'postgres',
      connectionString: 'postgresql://localhost/test',
      assertions: [
        {
          name: 'Users exist',
          query: 'SELECT COUNT(*) as count FROM users',
          expect: { count: { $gt: 0 } },
        },
      ],
    }

    const findings = await customAssertions.run(tools, config)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('passed')
  })

  it('should fail when assertion result does not match', async () => {
    const tools = createMockTools({
      query: async () => ({ rows: [{ count: 0 }], rowCount: 1 }),
    })
    const config: DBTestConfig = {
      provider: 'postgres',
      connectionString: 'postgresql://localhost/test',
      assertions: [
        {
          name: 'Users exist',
          query: 'SELECT COUNT(*) as count FROM users',
          expect: { count: { $gt: 0 } },
        },
      ],
    }

    const findings = await customAssertions.run(tools, config)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('critical')
  })

  it('should handle rowCount expectation', async () => {
    const tools = createMockTools({
      query: async () => ({ rows: [], rowCount: 0 }),
    })
    const config: DBTestConfig = {
      provider: 'postgres',
      connectionString: 'postgresql://localhost/test',
      assertions: [
        {
          name: 'No duplicates',
          query: 'SELECT email FROM users GROUP BY email HAVING COUNT(*) > 1',
          expect: { rowCount: 0 },
        },
      ],
    }

    const findings = await customAssertions.run(tools, config)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('passed')
  })

  it('should handle query errors', async () => {
    const tools = createMockTools({
      query: async () => {
        throw new Error('table not found')
      },
    })
    const config: DBTestConfig = {
      provider: 'postgres',
      connectionString: 'postgresql://localhost/test',
      assertions: [
        {
          name: 'Check users',
          query: 'SELECT * FROM nonexistent',
          expect: { rowCount: 0 },
        },
      ],
    }

    const findings = await customAssertions.run(tools, config)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('critical')
    expect(findings[0].title).toContain('error')
  })
})
