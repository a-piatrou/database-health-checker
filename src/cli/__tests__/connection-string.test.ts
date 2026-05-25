import { describe, expect, it } from 'vitest'
import { isSQLiteConnection, parseConnectionString } from '../connection-string.js'

describe('parseConnectionString', () => {
  it('should parse postgres URL', () => {
    const result = parseConnectionString('postgresql://user:pass@localhost:5432/mydb', 'postgres')
    if (isSQLiteConnection(result)) throw new Error('unexpected sqlite')
    expect(result.host).toBe('localhost')
    expect(result.port).toBe(5432)
    expect(result.user).toBe('user')
    expect(result.password).toBe('pass')
    expect(result.database).toBe('mydb')
  })

  it('should use default port for postgres', () => {
    const result = parseConnectionString('postgresql://user:pass@host/db', 'postgres')
    if (isSQLiteConnection(result)) throw new Error('unexpected sqlite')
    expect(result.port).toBe(5432)
  })

  it('should parse mysql URL', () => {
    const result = parseConnectionString('mysql://root:secret@db.host:3306/testdb', 'mysql')
    if (isSQLiteConnection(result)) throw new Error('unexpected sqlite')
    expect(result.host).toBe('db.host')
    expect(result.port).toBe(3306)
    expect(result.user).toBe('root')
    expect(result.password).toBe('secret')
    expect(result.database).toBe('testdb')
  })

  it('should parse mariadb URL with mariadb scheme', () => {
    const result = parseConnectionString('mariadb://root:root@localhost:3307/testdb', 'mariadb')
    if (isSQLiteConnection(result)) throw new Error('unexpected sqlite')
    expect(result.host).toBe('localhost')
    expect(result.port).toBe(3307)
    expect(result.database).toBe('testdb')
  })

  it('should parse mariadb URL with mysql scheme', () => {
    const result = parseConnectionString('mysql://root:root@localhost:3307/testdb', 'mariadb')
    if (isSQLiteConnection(result)) throw new Error('unexpected sqlite')
    expect(result.port).toBe(3307)
  })

  it('should parse mongodb URL', () => {
    const result = parseConnectionString(
      'mongodb://mongo:mongo@localhost:27017/testdb?authSource=admin',
      'mongodb',
    )
    if (isSQLiteConnection(result)) throw new Error('unexpected sqlite')
    expect(result.host).toBe('localhost')
    expect(result.port).toBe(27017)
    expect(result.user).toBe('mongo')
    expect(result.database).toBe('testdb')
  })

  it('should parse sqlite as file path', () => {
    const result = parseConnectionString('./test.db', 'sqlite')
    if (!isSQLiteConnection(result)) throw new Error('expected sqlite')
    expect(result.filePath).toContain('test.db')
  })

  it('should handle URL-encoded credentials', () => {
    const result = parseConnectionString('postgresql://user%40corp:p%40ss@host/db', 'postgres')
    if (isSQLiteConnection(result)) throw new Error('unexpected sqlite')
    expect(result.user).toBe('user@corp')
    expect(result.password).toBe('p@ss')
  })
})
