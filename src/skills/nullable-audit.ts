import type { DBProvider, DBTestConfig, Finding, MCPTools, SkillDefinition } from '../types.js'
import { quoteIdentifier } from '../utils/sql.js'

interface NullableColumn {
  table: string
  column: string
  dataType: string
}

export const nullableAudit: SkillDefinition = {
  name: 'nullable-audit',
  description: 'Finds nullable columns that contain no NULL values (candidates for NOT NULL)',
  supportedProviders: ['postgres', 'mysql', 'mariadb', 'sqlite', 'mongodb', 'mssql'],

  async run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]> {
    const findings: Finding[] = []
    const { provider } = config

    if (provider === 'mongodb') {
      return runMongo(tools)
    }

    let nullableColumns: NullableColumn[]

    if (provider === 'sqlite') {
      nullableColumns = await getSQLiteNullableColumns(tools)
    } else if (provider === 'postgres' || provider === 'mysql' || provider === 'mariadb' || provider === 'mssql') {
      const result = await getSQLNullableColumns(tools, provider)
      if (result === null) {
        findings.push({
          skill: 'nullable-audit',
          severity: 'warning',
          title: 'Could not query nullable columns',
          detail: 'Failed to read nullable columns from information_schema.',
        })
        return findings
      }
      nullableColumns = result
    } else {
      return [
        {
          skill: 'nullable-audit',
          severity: 'info',
          title: `Provider not supported: ${provider}`,
          detail: `Nullable audit is not supported for "${provider}".`,
        },
      ]
    }

    if (nullableColumns.length === 0) {
      findings.push({
        skill: 'nullable-audit',
        severity: 'passed',
        title: 'No nullable columns found',
        detail: 'All columns are already NOT NULL.',
      })
      return findings
    }

    for (const col of nullableColumns) {
      const q = (name: string) => quoteIdentifier(name, provider)
      const countQuery = `SELECT COUNT(*) as null_count FROM ${q(col.table)} WHERE ${q(col.column)} IS NULL`

      try {
        const result = await tools.query(countQuery)
        const nullCount = Number(result.rows[0]?.null_count ?? 0)

        if (nullCount === 0) {
          findings.push({
            skill: 'nullable-audit',
            severity: 'info',
            title: `NOT NULL candidate: ${col.table}.${col.column}`,
            detail: `Column "${col.column}" on "${col.table}" is nullable but has 0 NULL values. Consider adding NOT NULL constraint.`,
            query: countQuery,
            recommendation: getAlterRecommendation(col, provider),
          })
        }
      } catch {
        // Skip columns we can't check
      }
    }

    if (findings.length === 0) {
      findings.push({
        skill: 'nullable-audit',
        severity: 'passed',
        title: 'All nullable columns contain NULLs',
        detail: 'Every nullable column has at least one NULL value — no candidates for NOT NULL.',
      })
    }

    return findings
  },
}

async function getSQLNullableColumns(
  tools: MCPTools,
  provider: 'postgres' | 'mysql' | 'mariadb' | 'mssql',
): Promise<NullableColumn[] | null> {
  const schemaFilter =
    provider === 'postgres'
      ? `table_schema = 'public'`
      : provider === 'mssql'
        ? `table_schema = SCHEMA_NAME()`
        : `table_schema = DATABASE()`

  const query = `
    SELECT table_name, column_name, data_type
    FROM information_schema.columns
    WHERE is_nullable = 'YES'
      AND ${schemaFilter}
    ORDER BY table_name, ordinal_position
  `

  try {
    const result = await tools.query(query)
    return result.rows.map((row) => ({
      table: String(row.table_name),
      column: String(row.column_name),
      dataType: String(row.data_type),
    }))
  } catch {
    return null
  }
}

async function getSQLiteNullableColumns(tools: MCPTools): Promise<NullableColumn[]> {
  const columns: NullableColumn[] = []
  const tables = await tools.listTables()

  for (const table of tables) {
    try {
      const result = await tools.query(`PRAGMA table_info(${quoteIdentifier(table, 'sqlite')})`)
      for (const row of result.rows) {
        if (Number(row.notnull) === 0 && Number(row.pk) === 0) {
          columns.push({
            table,
            column: String(row.name),
            dataType: String(row.type),
          })
        }
      }
    } catch {
      // Skip tables we can't inspect
    }
  }

  return columns
}

function getAlterRecommendation(col: NullableColumn, provider: DBProvider): string {
  const q = (name: string) => quoteIdentifier(name, provider)

  switch (provider) {
    case 'postgres':
      return `ALTER TABLE ${q(col.table)} ALTER COLUMN ${q(col.column)} SET NOT NULL;`
    case 'mysql':
    case 'mariadb':
      return `ALTER TABLE ${q(col.table)} MODIFY COLUMN ${q(col.column)} ${col.dataType} NOT NULL;`
    case 'mssql':
      return `ALTER TABLE ${q(col.table)} ALTER COLUMN ${q(col.column)} ${col.dataType} NOT NULL;`
    case 'sqlite':
      return `SQLite requires table recreation to add NOT NULL constraint to "${col.table}"."${col.column}".`
    default:
      return `Add NOT NULL constraint to "${col.table}"."${col.column}".`
  }
}

/**
 * MongoDB equivalent: for each field discovered in a sampled set of
 * documents, check if any document contains a null/missing value. Fields
 * that always have a value are flagged as candidates for `$jsonSchema`
 * required-field validation.
 */
async function runMongo(tools: MCPTools): Promise<Finding[]> {
  const findings: Finding[] = []
  const collections = await tools.listTables()

  for (const coll of collections) {
    let fields: string[]
    try {
      const schema = await tools.describeSchema(coll)
      fields = schema.columns.map((c) => c.name).filter((n) => n !== '_id')
    } catch {
      continue
    }

    const safeColl = coll.replace(/"/g, '\\"')
    for (const field of fields) {
      const safeField = field.replace(/"/g, '\\"')
      const expr = `JSON.stringify({value: db["${safeColl}"].countDocuments({$or:[{"${safeField}":null},{"${safeField}":{$exists:false}}]})})`
      try {
        const result = await tools.query(expr)
        const row = result.rows[0]
        const nullCount = row ? Number(row.value ?? Object.values(row)[0] ?? 0) : 0
        if (nullCount === 0) {
          findings.push({
            skill: 'nullable-audit',
            severity: 'info',
            title: `Required-field candidate: ${coll}.${field}`,
            detail: `Field "${field}" in collection "${coll}" is always present and non-null. Consider enforcing it with a $jsonSchema validator.`,
            recommendation: `db.runCommand({ collMod: "${safeColl}", validator: { $jsonSchema: { required: ["${safeField}"] } } })`,
          })
        }
      } catch {
        // skip
      }
    }
  }

  if (findings.length === 0) {
    findings.push({
      skill: 'nullable-audit',
      severity: 'passed',
      title: 'No required-field candidates found',
      detail: 'Every sampled field has at least one null/missing occurrence.',
    })
  }
  return findings
}
