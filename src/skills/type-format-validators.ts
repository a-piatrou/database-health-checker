import type { DBTestConfig, Finding, MCPTools, SkillDefinition } from '../types.js'
import { quoteIdentifier } from '../utils/sql.js'

interface Validator {
  /** Lowercase substring(s) that must appear in the column name to apply this validator. */
  matches: (col: string) => boolean
  label: string
  /** Returns a SQL fragment that selects rows where the value is INVALID (NULL excluded). */
  invalidPredicate: (
    column: string,
    provider: 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mssql',
  ) => string
}

const VALIDATORS: Validator[] = [
  {
    label: 'email',
    matches: (c) => c === 'email' || c.endsWith('_email') || c === 'e_mail',
    invalidPredicate: (col) => `${col} IS NOT NULL AND ${col} NOT LIKE '%_@_%.__%'`,
  },
  {
    label: 'url',
    matches: (c) => c === 'url' || c.endsWith('_url') || c === 'website' || c === 'homepage',
    invalidPredicate: (col) =>
      `${col} IS NOT NULL AND ${col} NOT LIKE 'http://%' AND ${col} NOT LIKE 'https://%'`,
  },
  {
    label: 'iso-date',
    matches: (c) => c.endsWith('_date') || c === 'date',
    invalidPredicate: (col, provider) =>
      provider === 'mssql'
        ? `${col} IS NOT NULL AND CAST(${col} AS VARCHAR(MAX)) NOT LIKE '____-__-__%'`
        : `${col} IS NOT NULL AND CAST(${col} AS CHAR) NOT LIKE '____-__-__%'`,
  },
  {
    label: 'currency',
    matches: (c) => c === 'currency' || c.endsWith('_currency'),
    invalidPredicate: (col, provider) =>
      provider === 'mssql'
        ? `${col} IS NOT NULL AND (LEN(${col}) <> 3 OR ${col} <> UPPER(${col}))`
        : `${col} IS NOT NULL AND (LENGTH(${col}) <> 3 OR ${col} <> UPPER(${col}))`,
  },
]

/**
 * Validates that values in name-matched columns conform to common formats
 * (emails, URLs, ISO dates, currency codes). Uses simple SQL `LIKE` patterns
 * so they run on every relational provider without regex-engine differences.
 */
export const typeFormatValidators: SkillDefinition = {
  name: 'type-format-validators',
  description:
    'Validates email, URL, ISO date, and currency-code columns against simple format rules',
  // Pure-SQL string predicates run on every relational provider; MongoDB
  // covered separately below.
  supportedProviders: ['postgres', 'mysql', 'mariadb', 'sqlite', 'mongodb', 'mssql'],

  async run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]> {
    const { provider } = config
    if (provider === 'mongodb') return runMongo(tools)
    const sqlProvider = provider as 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mssql'

    const findings: Finding[] = []
    const tables = await tools.listTables()

    for (const table of tables) {
      let cols: { name: string; type: string }[]
      try {
        const schema = await tools.describeSchema(table)
        cols = schema.columns.map((c) => ({ name: c.name, type: c.type }))
      } catch {
        continue
      }

      for (const col of cols) {
        if (!isStringy(col.type)) continue
        const validator = VALIDATORS.find((v) => v.matches(col.name.toLowerCase()))
        if (!validator) continue

        const q = (n: string) => quoteIdentifier(n, sqlProvider)
        const predicate = validator.invalidPredicate(q(col.name), sqlProvider)
        const sql = `SELECT COUNT(*) as bad FROM ${q(table)} WHERE ${predicate}`

        try {
          const result = await tools.query(sql)
          const bad = Number(result.rows[0]?.bad ?? 0)
          if (bad > 0) {
            findings.push({
              skill: 'type-format-validators',
              severity: 'warning',
              title: `Invalid ${validator.label}: ${table}.${col.name} (${bad} row${bad === 1 ? '' : 's'})`,
              detail: `${bad} row(s) in "${table}"."${col.name}" do not match the expected ${validator.label} format.`,
              query: sql,
              recommendation: `Inspect offending rows: SELECT ${q(col.name)} FROM ${q(table)} WHERE ${predicate} LIMIT 10;`,
            })
          } else {
            findings.push({
              skill: 'type-format-validators',
              severity: 'passed',
              title: `Format OK: ${table}.${col.name}`,
              detail: `All non-NULL values in "${table}"."${col.name}" match the ${validator.label} format.`,
            })
          }
        } catch {
          // Skip tables/columns we cannot query.
        }
      }
    }

    if (findings.length === 0) {
      findings.push({
        skill: 'type-format-validators',
        severity: 'info',
        title: 'No format-validatable columns found',
        detail:
          'No columns matched email/url/date/currency name patterns. Rename columns or write custom-assertions to enforce custom formats.',
      })
    }

    return findings
  },
}

function isStringy(type: string): boolean {
  const t = type.toLowerCase()
  return (
    t.includes('char') ||
    t.includes('text') ||
    t.includes('string') ||
    t === 'varchar' ||
    t.includes('clob')
  )
}

async function runMongo(tools: MCPTools): Promise<Finding[]> {
  const findings: Finding[] = []
  const collections = await tools.listTables()

  for (const coll of collections) {
    let fields: string[]
    try {
      const schema = await tools.describeSchema(coll)
      fields = schema.columns.map((c) => c.name)
    } catch {
      continue
    }
    for (const field of fields) {
      const validator = VALIDATORS.find((v) => v.matches(field.toLowerCase()))
      if (!validator) continue

      const safeColl = coll.replace(/"/g, '\\"')
      const safeField = field.replace(/"/g, '\\"')
      let pattern: string
      switch (validator.label) {
        case 'email':
          pattern = '^[^@\\\\s]+@[^@\\\\s]+\\\\.[^@\\\\s]+$'
          break
        case 'url':
          pattern = '^https?://'
          break
        case 'iso-date':
          pattern = '^\\\\d{4}-\\\\d{2}-\\\\d{2}'
          break
        case 'currency':
          pattern = '^[A-Z]{3}$'
          break
        default:
          continue
      }
      const expr = `JSON.stringify({value: db["${safeColl}"].countDocuments({"${safeField}":{$ne:null,$not:{$regex:"${pattern}"}}})})`
      try {
        const result = await tools.query(expr)
        const bad = Number(result.rows[0]?.value ?? 0)
        if (bad > 0) {
          findings.push({
            skill: 'type-format-validators',
            severity: 'warning',
            title: `Invalid ${validator.label}: ${coll}.${field} (${bad})`,
            detail: `${bad} document(s) in "${coll}" have an invalid ${validator.label} value in field "${field}".`,
          })
        } else {
          findings.push({
            skill: 'type-format-validators',
            severity: 'passed',
            title: `Format OK: ${coll}.${field}`,
            detail: `All non-null values in "${coll}"."${field}" match the ${validator.label} format.`,
          })
        }
      } catch {
        // skip
      }
    }
  }

  if (findings.length === 0) {
    findings.push({
      skill: 'type-format-validators',
      severity: 'info',
      title: 'No format-validatable fields found',
      detail: 'No fields matched email/url/date/currency name patterns.',
    })
  }
  return findings
}

export const __test = { isStringy, VALIDATORS }
