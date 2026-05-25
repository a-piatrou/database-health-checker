import { describe, expect, it, vi } from 'vitest'
import type { DBTestConfig, MCPTools } from '../../types.js'
import { schemaIntegrity } from '../schema-integrity.js'

vi.mock('node:fs/promises', async () => {
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  return {
    ...actual,
    readFile: vi.fn(),
    writeFile: vi.fn(),
  }
})

import { readFile } from 'node:fs/promises'

const mockedReadFile = vi.mocked(readFile)

function createMockTools(overrides: Partial<MCPTools> = {}): MCPTools {
  return {
    listTables: async () => ['users', 'orders'],
    describeSchema: async (table: string) => ({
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
          name: 'name',
          type: 'varchar',
          nullable: false,
          defaultValue: null,
          isPrimaryKey: false,
          isForeignKey: false,
        },
      ],
      indexes: [{ name: `${table}_pkey`, columns: ['id'], unique: true }],
      primaryKey: ['id'],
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

describe('schema-integrity', () => {
  it('should report info when no baseline configured', async () => {
    const tools = createMockTools()
    const findings = await schemaIntegrity.run(tools, baseConfig)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('info')
    expect(findings[0].title).toContain('No baseline')
  })

  it('should report warning when baseline file not found', async () => {
    mockedReadFile.mockRejectedValueOnce(new Error('ENOENT'))
    const tools = createMockTools()
    const config: DBTestConfig = { ...baseConfig, baseline: './missing.json' }

    const findings = await schemaIntegrity.run(tools, config)
    expect(
      findings.some((f) => f.severity === 'warning' && f.title.includes('Baseline file not found')),
    ).toBe(true)
  })

  it('should report passed when schema matches baseline', async () => {
    const baseline = {
      tables: {
        users: {
          columns: ['id:integer:NOT NULL', 'name:varchar:NOT NULL'],
          indexes: ['users_pkey(id):UNIQUE'],
        },
        orders: {
          columns: ['id:integer:NOT NULL', 'name:varchar:NOT NULL'],
          indexes: ['orders_pkey(id):UNIQUE'],
        },
      },
      createdAt: '2024-01-01T00:00:00.000Z',
    }
    mockedReadFile.mockResolvedValueOnce(JSON.stringify(baseline))

    const tools = createMockTools()
    const config: DBTestConfig = { ...baseConfig, baseline: './baseline.json' }

    const findings = await schemaIntegrity.run(tools, config)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('passed')
    expect(findings[0].title).toContain('Schema matches baseline')
  })

  it('should detect missing tables', async () => {
    const baseline = {
      tables: {
        users: { columns: ['id:integer:NOT NULL'], indexes: [] },
        orders: { columns: ['id:integer:NOT NULL'], indexes: [] },
        products: { columns: ['id:integer:NOT NULL'], indexes: [] },
      },
      createdAt: '2024-01-01T00:00:00.000Z',
    }
    mockedReadFile.mockResolvedValueOnce(JSON.stringify(baseline))

    const tools = createMockTools()
    const config: DBTestConfig = { ...baseConfig, baseline: './baseline.json' }

    const findings = await schemaIntegrity.run(tools, config)
    const missing = findings.find(
      (f) => f.severity === 'critical' && f.title.includes('Missing table'),
    )
    expect(missing).toBeDefined()
    expect(missing?.title).toContain('products')
  })

  it('should detect new tables', async () => {
    const baseline = {
      tables: {
        users: {
          columns: ['id:integer:NOT NULL', 'name:varchar:NOT NULL'],
          indexes: ['users_pkey(id):UNIQUE'],
        },
      },
      createdAt: '2024-01-01T00:00:00.000Z',
    }
    mockedReadFile.mockResolvedValueOnce(JSON.stringify(baseline))

    const tools = createMockTools()
    const config: DBTestConfig = { ...baseConfig, baseline: './baseline.json' }

    const findings = await schemaIntegrity.run(tools, config)
    const newTable = findings.find((f) => f.title.includes('New table'))
    expect(newTable).toBeDefined()
    expect(newTable?.severity).toBe('warning')
    expect(newTable?.title).toContain('orders')
  })
})
