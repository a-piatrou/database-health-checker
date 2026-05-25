import { describe, expect, it, vi } from 'vitest'
import type { SpawnResult } from '../executor.js'

vi.mock('../executor.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../executor.js')>()
  return {
    ...actual,
    spawnCLI: vi.fn(),
    findBinary: vi.fn(),
  }
})

import { spawnCLI } from '../executor.js'
import { createPostgresCLITools, createMySQLCLITools, createSQLiteCLITools } from '../tools.js'

const mockSpawn = vi.mocked(spawnCLI)

function csvResult(csv: string): SpawnResult {
  return { stdout: csv, stderr: '', exitCode: 0 }
}

function tsvResult(tsv: string): SpawnResult {
  return { stdout: tsv, stderr: '', exitCode: 0 }
}

function jsonResult(json: string): SpawnResult {
  return { stdout: json, stderr: '', exitCode: 0 }
}

describe('createPostgresCLITools', () => {
  const tools = createPostgresCLITools('postgresql://user:pass@localhost:5432/testdb')

  it('should list tables', async () => {
    mockSpawn.mockResolvedValueOnce(csvResult('name\nusers\norders'))

    const tables = await tools.listTables()
    expect(tables).toEqual(['users', 'orders'])
    expect(mockSpawn).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'psql',
        env: expect.objectContaining({ PGPASSWORD: 'pass' }),
      }),
    )
  })

  it('should execute query and parse CSV', async () => {
    mockSpawn.mockResolvedValueOnce(csvResult('id,name\n1,Alice\n2,Bob'))

    const result = await tools.query('SELECT * FROM users')
    expect(result.rows).toEqual([
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ])
    expect(result.rowCount).toBe(2)
  })

  it('should handle empty result', async () => {
    mockSpawn.mockResolvedValueOnce(csvResult(''))

    const result = await tools.query('SELECT * FROM empty')
    expect(result.rows).toEqual([])
    expect(result.rowCount).toBe(0)
  })

  it('should get stats', async () => {
    mockSpawn
      .mockResolvedValueOnce(csvResult('version\nPostgreSQL 15.4'))
      .mockResolvedValueOnce(csvResult('count\n5'))

    const stats = await tools.stats()
    expect(stats.version).toBe('PostgreSQL 15.4')
    expect(stats.tableCount).toBe(5)
  })
})

describe('createMySQLCLITools', () => {
  const tools = createMySQLCLITools('mysql://root:root@localhost:3308/testdb')

  it('should list tables', async () => {
    mockSpawn.mockResolvedValueOnce(tsvResult('name\nusers\norders'))

    const tables = await tools.listTables()
    expect(tables).toEqual(['users', 'orders'])
    expect(mockSpawn).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'mysql',
        env: expect.objectContaining({ MYSQL_PWD: 'root' }),
      }),
    )
  })

  it('should handle NULL values in TSV', async () => {
    mockSpawn.mockResolvedValueOnce(tsvResult('id\tname\n1\tNULL'))

    const result = await tools.query('SELECT * FROM users')
    expect(result.rows).toEqual([{ id: 1, name: null }])
  })
})

describe('createSQLiteCLITools', () => {
  const tools = createSQLiteCLITools('./test.db')

  it('should list tables from JSON output', async () => {
    mockSpawn.mockResolvedValueOnce(jsonResult('[{"name":"users"},{"name":"orders"}]'))

    const tables = await tools.listTables()
    expect(tables).toEqual(['users', 'orders'])
    expect(mockSpawn).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'sqlite3',
      }),
    )
  })

  it('should execute query and parse JSON', async () => {
    mockSpawn.mockResolvedValueOnce(jsonResult('[{"id":1,"name":"Alice"}]'))

    const result = await tools.query('SELECT * FROM users')
    expect(result.rows).toEqual([{ id: 1, name: 'Alice' }])
    expect(result.rowCount).toBe(1)
  })

  it('should handle empty result', async () => {
    mockSpawn.mockResolvedValueOnce(jsonResult(''))

    const result = await tools.query('SELECT 1 WHERE 0')
    expect(result.rows).toEqual([])
    expect(result.rowCount).toBe(0)
  })
})
