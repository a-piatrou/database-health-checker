import { describe, expect, it } from 'vitest'
import { quoteIdentifier, quoteStringLiteral } from '../sql.js'

describe('quoteIdentifier', () => {
  it('should wrap in double quotes for postgres', () => {
    expect(quoteIdentifier('users', 'postgres')).toBe('"users"')
  })

  it('should wrap in backticks for mysql', () => {
    expect(quoteIdentifier('users', 'mysql')).toBe('`users`')
  })

  it('should wrap in double quotes for sqlite', () => {
    expect(quoteIdentifier('users', 'sqlite')).toBe('"users"')
  })

  it('should escape internal double quotes for postgres', () => {
    expect(quoteIdentifier('my"table', 'postgres')).toBe('"my""table"')
  })

  it('should escape internal backticks for mysql', () => {
    expect(quoteIdentifier('my`table', 'mysql')).toBe('`my``table`')
  })

  it('should handle identifiers with spaces', () => {
    expect(quoteIdentifier('my table', 'postgres')).toBe('"my table"')
    expect(quoteIdentifier('my table', 'mysql')).toBe('`my table`')
  })

  it('should handle identifiers with dots', () => {
    expect(quoteIdentifier('schema.table', 'postgres')).toBe('"schema.table"')
  })

  it('should handle empty string', () => {
    expect(quoteIdentifier('', 'postgres')).toBe('""')
    expect(quoteIdentifier('', 'mysql')).toBe('``')
  })
})

describe('quoteStringLiteral', () => {
  it('wraps a plain string in single quotes', () => {
    expect(quoteStringLiteral('users')).toBe("'users'")
  })

  it('escapes embedded single quotes by doubling them', () => {
    expect(quoteStringLiteral("O'Brien")).toBe("'O''Brien'")
  })

  it('escapes a classic SQL-injection payload', () => {
    expect(quoteStringLiteral("' OR 1=1 --")).toBe("''' OR 1=1 --'")
  })

  it('handles empty string', () => {
    expect(quoteStringLiteral('')).toBe("''")
  })

  it('rejects NUL bytes to prevent literal-termination tricks on non-conforming drivers', () => {
    expect(() => quoteStringLiteral('users\0DROP TABLE users')).toThrow(/NUL/)
  })
})
