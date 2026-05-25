import type { DBTestConfig, Finding, MCPTools, SkillDefinition } from '../types.js'
import { quoteIdentifier, quoteStringLiteral } from '../utils/sql.js'

export const indexCoverage: SkillDefinition = {
  name: 'index-coverage',
  description: 'Checks that all tables have indexes and FK columns are indexed',
  supportedProviders: ['postgres', 'mysql', 'mariadb', 'sqlite', 'mongodb', 'mssql'],

  async run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]> {
    const findings: Finding[] = []
    const { provider } = config

    if (provider === 'mongodb') {
      return runMongo(tools)
    }

    const tables = await tools.listTables()

    for (const table of tables) {
      let hasIssues = false

      const indexedColumns = new Set<string>()
      let indexCount = 0

      try {
        if (provider === 'postgres') {
          const result = await tools.query(`
            SELECT indexname AS index_name, indexdef AS index_definition
            FROM pg_indexes
            WHERE tablename = ${quoteStringLiteral(table)}
              AND schemaname = 'public'
          `)
          indexCount = result.rowCount
          for (const row of result.rows) {
            const def = String(row.index_definition ?? '')
            const match = def.match(/\(([^)]+)\)/)
            if (match) {
              for (const col of match[1].split(',')) {
                indexedColumns.add(col.trim().replace(/"/g, ''))
              }
            }
          }
        } else if (provider === 'mysql' || provider === 'mariadb') {
          const result = await tools.query(`
            SELECT INDEX_NAME, COLUMN_NAME
            FROM information_schema.STATISTICS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = ${quoteStringLiteral(table)}
          `)
          indexCount = result.rowCount
          for (const row of result.rows) {
            indexedColumns.add(String(row.COLUMN_NAME))
          }
        } else if (provider === 'sqlite') {
          const listResult = await tools.query(
            `PRAGMA index_list(${quoteIdentifier(table, provider)})`,
          )
          indexCount = listResult.rowCount
          for (const idx of listResult.rows) {
            const indexName = String(idx.name)
            try {
              const infoResult = await tools.query(
                `PRAGMA index_info(${quoteIdentifier(indexName, provider)})`,
              )
              for (const col of infoResult.rows) {
                indexedColumns.add(String(col.name))
              }
            } catch {
              // Skip index info failures
            }
          }
        } else if (provider === 'mssql') {
          const result = await tools.query(`
            SELECT i.name AS index_name,
                   COL_NAME(ic.object_id, ic.column_id) AS column_name
            FROM sys.indexes i
            JOIN sys.index_columns ic
              ON i.object_id = ic.object_id AND i.index_id = ic.index_id
            WHERE i.object_id = OBJECT_ID(${quoteStringLiteral(table)})
              AND i.type > 0
          `)
          indexCount = new Set(result.rows.map((r) => String(r.index_name))).size
          for (const row of result.rows) {
            indexedColumns.add(String(row.column_name))
          }
        }
      } catch {
        findings.push({
          skill: 'index-coverage',
          severity: 'warning',
          title: `Could not check indexes: ${table}`,
          detail: `Failed to query indexes for table "${table}".`,
        })
        continue
      }

      if (indexCount === 0) {
        findings.push({
          skill: 'index-coverage',
          severity: 'warning',
          title: `No indexes on ${table}`,
          detail: `Table "${table}" has no indexes at all. Consider adding at least a primary key index.`,
          recommendation: `Review table "${table}" and add appropriate indexes for frequently queried columns.`,
        })
        continue
      }

      // Check FK columns have indexes
      let fkColumns: string[] = []

      try {
        if (provider === 'postgres') {
          const result = await tools.query(`
            SELECT kcu.column_name
            FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu
              ON tc.constraint_name = kcu.constraint_name
              AND tc.table_schema = kcu.table_schema
            WHERE tc.constraint_type = 'FOREIGN KEY'
              AND tc.table_schema = 'public'
              AND kcu.table_name = ${quoteStringLiteral(table)}
          `)
          fkColumns = result.rows.map((r) => String(r.column_name))
        } else if (provider === 'mysql' || provider === 'mariadb') {
          const result = await tools.query(`
            SELECT COLUMN_NAME AS column_name
            FROM information_schema.KEY_COLUMN_USAGE
            WHERE REFERENCED_TABLE_NAME IS NOT NULL
              AND TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = ${quoteStringLiteral(table)}
          `)
          fkColumns = result.rows.map((r) => String(r.column_name))
        } else if (provider === 'sqlite') {
          const result = await tools.query(
            `PRAGMA foreign_key_list(${quoteIdentifier(table, provider)})`,
          )
          fkColumns = result.rows.map((r) => String(r.from))
        } else if (provider === 'mssql') {
          const result = await tools.query(`
            SELECT COL_NAME(fkc.parent_object_id, fkc.parent_column_id) AS column_name
            FROM sys.foreign_keys fk
            JOIN sys.foreign_key_columns fkc
              ON fk.object_id = fkc.constraint_object_id
            WHERE fk.parent_object_id = OBJECT_ID(${quoteStringLiteral(table)})
          `)
          fkColumns = result.rows.map((r) => String(r.column_name))
        }
      } catch {
        // Skip FK check if query fails
      }

      for (const col of fkColumns) {
        if (!indexedColumns.has(col)) {
          hasIssues = true
          const q = (name: string) => quoteIdentifier(name, provider)
          findings.push({
            skill: 'index-coverage',
            severity: 'critical',
            title: `FK column unindexed: ${table}.${col}`,
            detail: `Foreign key column "${col}" on table "${table}" has no index. This will cause slow JOIN performance.`,
            recommendation: `CREATE INDEX idx_${table}_${col} ON ${q(table)} (${q(col)});`,
          })
        }
      }

      if (!hasIssues) {
        findings.push({
          skill: 'index-coverage',
          severity: 'passed',
          title: `Indexes OK: ${table}`,
          detail: `Table "${table}" has adequate index coverage.`,
        })
      }
    }

    return findings
  },
}

/**
 * MongoDB equivalent: per collection, ensure at least one index beyond the
 * default `_id` index exists, and warn about collections that look like
 * relational join targets (have `*Id` fields) but have no index on those
 * fields.
 */
async function runMongo(tools: MCPTools): Promise<Finding[]> {
  const findings: Finding[] = []
  const collections = await tools.listTables()

  for (const coll of collections) {
    const safeColl = coll.replace(/"/g, '\\"')
    const indexed = new Set<string>()
    try {
      const result = await tools.query(`JSON.stringify(db["${safeColl}"].getIndexes())`)
      for (const row of result.rows) {
        const key = (row as Record<string, unknown>).key
        if (key && typeof key === 'object') {
          for (const k of Object.keys(key as Record<string, unknown>)) indexed.add(k)
        }
      }
    } catch {
      // skip
    }

    if (indexed.size <= 1) {
      findings.push({
        skill: 'index-coverage',
        severity: 'warning',
        title: `Only default _id index on ${coll}`,
        detail: `Collection "${coll}" has no user-defined indexes. Frequently-queried fields will trigger full collection scans.`,
        recommendation: `db["${safeColl}"].createIndex({ /* field */: 1 })`,
      })
      continue
    }

    let fields: string[] = []
    try {
      const schema = await tools.describeSchema(coll)
      fields = schema.columns.map((c) => c.name)
    } catch {
      // skip
    }
    const referenceFields = fields.filter((f) => /Id$/.test(f) && f !== '_id' && !indexed.has(f))
    for (const f of referenceFields) {
      findings.push({
        skill: 'index-coverage',
        severity: 'warning',
        title: `Reference field unindexed: ${coll}.${f}`,
        detail: `Field "${f}" looks like a join key but has no index.`,
        recommendation: `db["${safeColl}"].createIndex({ "${f}": 1 })`,
      })
    }
  }

  if (findings.length === 0) {
    findings.push({
      skill: 'index-coverage',
      severity: 'passed',
      title: 'Index coverage OK',
      detail: 'All inspected collections have indexes beyond the default _id.',
    })
  }
  return findings
}
