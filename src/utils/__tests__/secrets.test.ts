import { describe, expect, it } from 'vitest'
import { maskConnectionString } from '../secrets.js'

describe('maskConnectionString', () => {
  it('masks password in postgres URL', () => {
    expect(maskConnectionString('postgres://user:secret@localhost:5432/db')).toBe(
      'postgres://user:***@localhost:5432/db',
    )
  })

  it('masks password in mysql URL', () => {
    expect(maskConnectionString('mysql://root:hunter2@db.example.com:3306/app')).toBe(
      'mysql://root:***@db.example.com:3306/app',
    )
  })

  it('leaves URL without password unchanged', () => {
    expect(maskConnectionString('postgres://user@localhost:5432/db')).toBe(
      'postgres://user@localhost:5432/db',
    )
  })

  it('leaves SQLite file path unchanged', () => {
    expect(maskConnectionString('./test.db')).toBe('./test.db')
    expect(maskConnectionString('/tmp/dbtest.db')).toBe('/tmp/dbtest.db')
  })

  it('redacts secrets in non-URL strings that contain credentials', () => {
    // unusual but still defensively masked
    expect(maskConnectionString('weird://user:pass@host')).toBe('weird://user:***@host')
  })

  it('handles empty string', () => {
    expect(maskConnectionString('')).toBe('')
  })

  it('does not throw on garbage input', () => {
    expect(() => maskConnectionString('not a url at all')).not.toThrow()
  })
})
