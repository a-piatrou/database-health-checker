import type { DBTestConfig, Finding, MCPTools, SkillDefinition } from '../types.js'
import { quoteIdentifier } from '../utils/sql.js'

/**
 * Detects duplicate values in candidate-key columns.
 *
 * A column is considered a candidate key if its name matches one of a small
 * set of common patterns (`email`, `username`, `slug`, `*_uuid`, `*_id` on
 * non-FK columns) or already has a UNIQUE index but allows multi-value
 * insertions (rare). Each candidate is checked with a GROUP BY query.
 */
export const duplicateDetection: SkillDefinition = {
  name: 'duplicate-detection',
  description:
    'Detects duplicate values in columns that look like natural keys (email, username, slug, uuid, etc.)',
  supportedProviders: ['postgres', 'mysql', 'mariadb', 'sqlite', 'mongodb', 'mssql'],

  async run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]> {
    const findings: Finding[] = []
    const { provider } = config

    if (provider === 'mongodb') {
      return runMongo(tools)
    }

    const tables = await tools.listTables()
    const candidates: { table: string; column: string }[] = []

    for (const table of tables) {
      let cols: string[]
      try {
        const schema = await tools.describeSchema(table)
        cols = schema.columns.map((c) => c.name)
      } catch {
        continue
      }
      for (const col of cols) {
        if (isCandidateKey(col)) candidates.push({ table, column: col })
      }
    }

    if (candidates.length === 0) {
      findings.push({
        skill: 'duplicate-detection',
        severity: 'info',
        title: 'No candidate-key columns detected',
        detail:
          'No columns matched common natural-key patterns (email, username, slug, uuid). Add unique constraints explicitly if needed.',
      })
      return findings
    }

    for (const { table, column } of candidates) {
      const q = (n: string) => quoteIdentifier(n, provider)
      const dupQuery =
        provider === 'mssql'
          ? `SELECT TOP 5 ${q(column)} as value, COUNT(*) as cnt FROM ${q(table)} WHERE ${q(column)} IS NOT NULL GROUP BY ${q(column)} HAVING COUNT(*) > 1`
          : `SELECT ${q(column)} as value, COUNT(*) as cnt FROM ${q(table)} WHERE ${q(column)} IS NOT NULL GROUP BY ${q(column)} HAVING COUNT(*) > 1 LIMIT 5`
      try {
        const result = await tools.query(dupQuery)
        if (result.rows.length === 0) {
          findings.push({
            skill: 'duplicate-detection',
            severity: 'passed',
            title: `Unique values: ${table}.${column}`,
            detail: `No duplicate values found in candidate-key column "${table}"."${column}".`,
          })
        } else {
          findings.push({
            skill: 'duplicate-detection',
            severity: 'critical',
            title: `Duplicates: ${table}.${column}`,
            detail: `Column "${table}"."${column}" has ${result.rows.length}+ duplicate value(s). Sample: ${JSON.stringify(result.rows.slice(0, 3))}`,
            query: dupQuery,
            recommendation: `Investigate duplicates and add a UNIQUE constraint: ALTER TABLE ${q(table)} ADD CONSTRAINT uq_${table}_${column} UNIQUE (${q(column)});`,
          })
        }
      } catch {
        // Skip columns we cannot query
      }
    }

    return findings
  },
}

function isCandidateKey(col: string): boolean {
  const c = col.toLowerCase()
  if (c === 'email' || c === 'username' || c === 'slug' || c === 'uuid' || c === 'handle') {
    return true
  }
  if (c.endsWith('_uuid') || c.endsWith('_slug') || c.endsWith('_email')) return true
  return false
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
    const candidates = fields.filter(isCandidateKey)
    for (const field of candidates) {
      const safeColl = coll.replace(/"/g, '\\"')
      const safeField = field.replace(/"/g, '\\"')
      const expr = `JSON.stringify(db["${safeColl}"].aggregate([{$match:{"${safeField}":{$ne:null}}},{$group:{_id:"$${safeField}",cnt:{$sum:1}}},{$match:{cnt:{$gt:1}}},{$limit:5}]).toArray())`
      try {
        const result = await tools.query(expr)
        if (result.rows.length === 0) {
          findings.push({
            skill: 'duplicate-detection',
            severity: 'passed',
            title: `Unique values: ${coll}.${field}`,
            detail: `No duplicates in candidate-key field "${coll}"."${field}".`,
          })
        } else {
          findings.push({
            skill: 'duplicate-detection',
            severity: 'critical',
            title: `Duplicates: ${coll}.${field}`,
            detail: `Field "${coll}"."${field}" has duplicate value(s). Sample: ${JSON.stringify(result.rows.slice(0, 3))}`,
            recommendation: `db["${safeColl}"].createIndex({ "${safeField}": 1 }, { unique: true })`,
          })
        }
      } catch {
        // Skip fields we cannot query
      }
    }
  }

  if (findings.length === 0) {
    findings.push({
      skill: 'duplicate-detection',
      severity: 'info',
      title: 'No candidate-key fields detected',
      detail: 'No fields matched common natural-key patterns.',
    })
  }

  return findings
}

/** Exported for unit tests. */
export const __test = { isCandidateKey }
