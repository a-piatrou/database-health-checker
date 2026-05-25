import { describe, expect, it } from 'vitest'
import { createMCPTools } from '../tools.js'

interface MockCall {
  name: string
  args: Record<string, unknown>
}

function createMockClient(responses: unknown[]) {
  let callIndex = 0
  const calls: MockCall[] = []

  return {
    client: {
      async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
        calls.push({ name, args })
        const response = responses[callIndex]
        callIndex++
        if (response instanceof Error) throw response
        return response
      },
    },
    calls,
  }
}

describe('createMCPTools', () => {
  describe('listTables', () => {
    it('should parse array result', async () => {
      const { client } = createMockClient([{ content: [{ text: '["users","orders"]' }] }])
      const tools = createMCPTools(client, 'postgres')

      const tables = await tools.listTables()
      expect(tables).toEqual(['users', 'orders'])
    })

    it('should parse newline-separated string', async () => {
      const { client } = createMockClient([{ content: [{ text: 'users\norders\nproducts' }] }])
      const tools = createMCPTools(client, 'postgres')

      const tables = await tools.listTables()
      expect(tables).toEqual(['users', 'orders', 'products'])
    })

    it('should return empty array for empty result', async () => {
      const { client } = createMockClient([{ content: [{ text: '{}' }] }])
      const tools = createMCPTools(client, 'postgres')

      const tables = await tools.listTables()
      expect(tables).toEqual([])
    })
  })

  describe('query', () => {
    it('should parse rows array', async () => {
      const rows = [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
      ]
      const { client } = createMockClient([{ content: [{ text: JSON.stringify(rows) }] }])
      const tools = createMCPTools(client, 'postgres')

      const result = await tools.query('SELECT * FROM users')
      expect(result.rows).toEqual(rows)
      expect(result.rowCount).toBe(2)
    })

    it('should parse { rows: [...] } structure', async () => {
      const data = { rows: [{ id: 1 }] }
      const { client } = createMockClient([{ content: [{ text: JSON.stringify(data) }] }])
      const tools = createMCPTools(client, 'postgres')

      const result = await tools.query('SELECT 1')
      expect(result.rows).toEqual([{ id: 1 }])
      expect(result.rowCount).toBe(1)
    })

    it('should use correct tool name per provider', async () => {
      const { client: pgClient, calls: pgCalls } = createMockClient([{ content: [{ text: '[]' }] }])
      const pgTools = createMCPTools(pgClient, 'postgres')
      await pgTools.query('SELECT 1')
      expect(pgCalls[0].name).toBe('query')

      const { client: myClient, calls: myCalls } = createMockClient([{ content: [{ text: '[]' }] }])
      const myTools = createMCPTools(myClient, 'mysql')
      await myTools.query('SELECT 1')
      expect(myCalls[0].name).toBe('mysql_query')
    })
  })

  describe('stats', () => {
    it('should parse version and table count', async () => {
      const { client } = createMockClient([
        // version query
        { content: [{ text: JSON.stringify([{ version: 'PostgreSQL 15.4' }]) }] },
        // count query
        { content: [{ text: JSON.stringify([{ count: 5 }]) }] },
      ])
      const tools = createMCPTools(client, 'postgres')

      const stats = await tools.stats()
      expect(stats.version).toBe('PostgreSQL 15.4')
      expect(stats.tableCount).toBe(5)
    })
  })

  describe('retry logic', () => {
    it('should retry on first failure', async () => {
      const { client, calls } = createMockClient([
        new Error('temporary failure'),
        { content: [{ text: '["users"]' }] },
      ])
      const tools = createMCPTools(client, 'postgres')

      const tables = await tools.listTables()
      expect(tables).toEqual(['users'])
      expect(calls).toHaveLength(2)
    })

    it('should fail after retry exhausted', async () => {
      const { client } = createMockClient([new Error('failure 1'), new Error('failure 2')])
      const tools = createMCPTools(client, 'postgres')

      await expect(tools.listTables()).rejects.toThrow()
    })
  })

  describe('extractText', () => {
    it('should handle MCP content structure', async () => {
      const { client } = createMockClient([{ content: [{ text: '["table1"]' }] }])
      const tools = createMCPTools(client, 'postgres')

      const tables = await tools.listTables()
      expect(tables).toEqual(['table1'])
    })

    it('should handle plain string response', async () => {
      const { client } = createMockClient(['["users"]'])
      const tools = createMCPTools(client, 'postgres')

      const tables = await tools.listTables()
      expect(tables).toEqual(['users'])
    })
  })
})
