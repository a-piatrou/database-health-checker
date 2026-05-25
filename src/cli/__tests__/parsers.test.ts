import { describe, expect, it } from 'vitest'
import { parseCSV, parseJSONRows, parseTSV } from '../parsers.js'

describe('parseCSV', () => {
  it('should parse empty output', () => {
    expect(parseCSV('')).toEqual([])
  })

  it('should parse headers-only output', () => {
    expect(parseCSV('name,age')).toEqual([])
  })

  it('should parse single row', () => {
    const rows = parseCSV('name,age\nAlice,30')
    expect(rows).toEqual([{ name: 'Alice', age: 30 }])
  })

  it('should parse multiple rows', () => {
    const rows = parseCSV('id,name\n1,Alice\n2,Bob')
    expect(rows).toEqual([
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ])
  })

  it('should handle quoted fields with commas', () => {
    const rows = parseCSV('name,desc\nAlice,"hello, world"')
    expect(rows).toEqual([{ name: 'Alice', desc: 'hello, world' }])
  })

  it('should handle escaped quotes', () => {
    const rows = parseCSV('name,desc\nAlice,"say ""hi"""')
    expect(rows).toEqual([{ name: 'Alice', desc: 'say "hi"' }])
  })

  it('should coerce numeric values', () => {
    const rows = parseCSV('count,rate\n42,3.14')
    expect(rows).toEqual([{ count: 42, rate: 3.14 }])
  })

  it('should handle boolean coercion', () => {
    const rows = parseCSV('flag\ntrue\nfalse')
    expect(rows).toEqual([{ flag: true }, { flag: false }])
  })
})

describe('parseTSV', () => {
  it('should parse empty output', () => {
    expect(parseTSV('')).toEqual([])
  })

  it('should parse tab-separated data with headers', () => {
    const rows = parseTSV('id\tname\n1\tAlice\n2\tBob')
    expect(rows).toEqual([
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ])
  })

  it('should handle NULL literals as null', () => {
    const rows = parseTSV('id\tname\n1\tNULL')
    expect(rows).toEqual([{ id: 1, name: null }])
  })

  it('should coerce numeric values', () => {
    const rows = parseTSV('count\n42')
    expect(rows).toEqual([{ count: 42 }])
  })
})

describe('parseJSONRows', () => {
  it('should parse empty output', () => {
    expect(parseJSONRows('')).toEqual([])
  })

  it('should parse JSON array', () => {
    const rows = parseJSONRows('[{"id":1,"name":"Alice"},{"id":2,"name":"Bob"}]')
    expect(rows).toEqual([
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ])
  })

  it('should parse single JSON object as one-element array', () => {
    const rows = parseJSONRows('{"id": 1}')
    expect(rows).toEqual([{ id: 1 }])
  })

  it('should parse whitespace-padded output', () => {
    const rows = parseJSONRows('  [{"x": 1}]  \n')
    expect(rows).toEqual([{ x: 1 }])
  })
})
