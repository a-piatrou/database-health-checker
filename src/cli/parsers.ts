export function parseCSV(output: string): Record<string, unknown>[] {
  const lines = output
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0)
  if (lines.length < 1) return []

  const headers = parseCSVLine(lines[0]).map((h) => h.toLowerCase())
  const rows: Record<string, unknown>[] = []

  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i])
    const row: Record<string, unknown> = {}
    for (let j = 0; j < headers.length; j++) {
      row[headers[j]] = coerce(values[j] ?? '')
    }
    rows.push(row)
  }

  return rows
}

function parseCSVLine(line: string): string[] {
  const fields: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        current += ch
      }
    } else {
      if (ch === '"') {
        inQuotes = true
      } else if (ch === ',') {
        fields.push(current)
        current = ''
      } else {
        current += ch
      }
    }
  }
  fields.push(current)
  return fields
}

export function parseTSV(output: string): Record<string, unknown>[] {
  const lines = output
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0)
  if (lines.length < 1) return []

  const headers = lines[0].split('\t').map((h) => h.toLowerCase())
  const rows: Record<string, unknown>[] = []

  for (let i = 1; i < lines.length; i++) {
    const values = lines[i].split('\t')
    const row: Record<string, unknown> = {}
    for (let j = 0; j < headers.length; j++) {
      const val = values[j] ?? ''
      row[headers[j]] = val === 'NULL' ? null : coerce(val)
    }
    rows.push(row)
  }

  return rows
}

export function parseJSONRows(output: string): Record<string, unknown>[] {
  const trimmed = output.trim()
  if (!trimmed) return []

  const parsed: unknown = JSON.parse(trimmed)

  if (Array.isArray(parsed)) {
    return parsed as Record<string, unknown>[]
  }

  if (parsed && typeof parsed === 'object') {
    return [parsed as Record<string, unknown>]
  }

  return []
}

function coerce(value: string): unknown {
  if (value === '') return value
  if (value === 'true') return true
  if (value === 'false') return false
  const num = Number(value)
  if (!Number.isNaN(num) && value.trim() !== '') return num
  return value
}
