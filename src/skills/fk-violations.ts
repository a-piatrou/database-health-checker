import type { DBTestConfig, Finding, MCPTools, QueryResult, SkillDefinition } from '../types.js'
import { quoteIdentifier } from '../utils/sql.js'

export const fkViolations: SkillDefinition = {
  name: 'fk-violations',
  description: 'Detects orphaned rows by checking all foreign key constraints',
  supportedProviders: ['postgres', 'mysql', 'mariadb', 'sqlite', 'mssql'],

  async run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]> {
    const { provider } = config

    if (provider === 'sqlite') {
      return runSQLite(tools)
    }

    if (
      provider === 'postgres' ||
      provider === 'mysql' ||
      provider === 'mariadb' ||
      provider === 'mssql'
    ) {
      return runSQL(tools, provider)
    }

    return [
      {
        skill: 'fk-violations',
        severity: 'info',
        title: `Provider not supported: ${provider}`,
        detail: `FK violation checks are not supported for "${provider}".`,
      },
    ]
  },
}

interface FKConstraint {
  sourceTable: string
  sourceColumn: string
  targetTable: string
  targetColumn: string
  constraintName: string
}

async function getFKConstraints(
  tools: MCPTools,
  provider: 'postgres' | 'mysql' | 'mariadb' | 'mssql',
): Promise<FKConstraint[] | null> {
  let fkQuery: string
  if (provider === 'postgres') {
    fkQuery = `
      SELECT
        tc.constraint_name,
        kcu.table_name AS source_table,
        kcu.column_name AS source_column,
        ccu.table_name AS target_table,
        ccu.column_name AS target_column
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      JOIN information_schema.constraint_column_usage ccu
        ON ccu.constraint_name = tc.constraint_name
        AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND tc.table_schema = 'public'
    `
  } else if (provider === 'mssql') {
    fkQuery = `
      SELECT
        fk.name AS constraint_name,
        OBJECT_NAME(fk.parent_object_id) AS source_table,
        COL_NAME(fkc.parent_object_id, fkc.parent_column_id) AS source_column,
        OBJECT_NAME(fkc.referenced_object_id) AS target_table,
        COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS target_column
      FROM sys.foreign_keys fk
      JOIN sys.foreign_key_columns fkc
        ON fk.object_id = fkc.constraint_object_id
      WHERE SCHEMA_NAME(fk.schema_id) = SCHEMA_NAME()
    `
  } else {
    fkQuery = `
      SELECT
        CONSTRAINT_NAME AS constraint_name,
        TABLE_NAME AS source_table,
        COLUMN_NAME AS source_column,
        REFERENCED_TABLE_NAME AS target_table,
        REFERENCED_COLUMN_NAME AS target_column
      FROM information_schema.KEY_COLUMN_USAGE
      WHERE REFERENCED_TABLE_NAME IS NOT NULL
        AND TABLE_SCHEMA = DATABASE()
    `
  }

  try {
    const result = await tools.query(fkQuery)
    return result.rows.map((row) => ({
      sourceTable: String(row.source_table),
      sourceColumn: String(row.source_column),
      targetTable: String(row.target_table),
      targetColumn: String(row.target_column),
      constraintName: String(row.constraint_name),
    }))
  } catch {
    return null
  }
}

function checkViolation(
  fk: { sourceTable: string; sourceColumn: string; targetTable: string; targetColumn: string },
  provider: 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mssql',
): string {
  const q = (name: string) => quoteIdentifier(name, provider)
  return `
    SELECT COUNT(*) as orphan_count
    FROM ${q(fk.sourceTable)} s
    LEFT JOIN ${q(fk.targetTable)} t ON s.${q(fk.sourceColumn)} = t.${q(fk.targetColumn)}
    WHERE s.${q(fk.sourceColumn)} IS NOT NULL AND t.${q(fk.targetColumn)} IS NULL
  `
}

function deleteRecommendation(
  fk: { sourceTable: string; sourceColumn: string; targetTable: string; targetColumn: string },
  provider: 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mssql',
): string {
  const q = (name: string) => quoteIdentifier(name, provider)
  return `DELETE FROM ${q(fk.sourceTable)} WHERE ${q(fk.sourceColumn)} NOT IN (SELECT ${q(fk.targetColumn)} FROM ${q(fk.targetTable)}) AND ${q(fk.sourceColumn)} IS NOT NULL;`
}

async function runSQL(
  tools: MCPTools,
  provider: 'postgres' | 'mysql' | 'mariadb' | 'mssql',
): Promise<Finding[]> {
  const findings: Finding[] = []

  const constraints = await getFKConstraints(tools, provider)
  if (constraints === null) {
    findings.push({
      skill: 'fk-violations',
      severity: 'warning',
      title: 'Could not query FK constraints',
      detail: 'Failed to read foreign key constraints from information_schema.',
    })
    return findings
  }

  if (constraints.length === 0) {
    findings.push({
      skill: 'fk-violations',
      severity: 'info',
      title: 'No foreign keys defined',
      detail: 'No foreign key constraints found in the database.',
    })
    return findings
  }

  for (const fk of constraints) {
    const violationQuery = checkViolation(fk, provider)

    try {
      const result = await tools.query(violationQuery)
      const count = Number(result.rows[0]?.orphan_count ?? 0)

      if (count > 0) {
        findings.push({
          skill: 'fk-violations',
          severity: 'critical',
          title: `FK violation: ${fk.sourceTable}.${fk.sourceColumn}`,
          detail: `${count} orphaned row(s) in "${fk.sourceTable}" referencing non-existent rows in "${fk.targetTable}" via constraint "${fk.constraintName}".`,
          query: violationQuery.trim(),
          result: { orphanCount: count },
          recommendation: deleteRecommendation(fk, provider),
        })
      } else {
        findings.push({
          skill: 'fk-violations',
          severity: 'passed',
          title: `FK OK: ${fk.constraintName}`,
          detail: `No orphaned rows for "${fk.sourceTable}"."${fk.sourceColumn}" -> "${fk.targetTable}"."${fk.targetColumn}".`,
          query: violationQuery.trim(),
        })
      }
    } catch {
      findings.push({
        skill: 'fk-violations',
        severity: 'warning',
        title: `FK check failed: ${fk.constraintName}`,
        detail: `Could not validate FK constraint "${fk.constraintName}" on "${fk.sourceTable}"."${fk.sourceColumn}".`,
      })
    }
  }

  return findings
}

async function runSQLite(tools: MCPTools): Promise<Finding[]> {
  const findings: Finding[] = []
  const tables = await tools.listTables()
  const provider = 'sqlite' as const

  let totalFKs = 0

  for (const table of tables) {
    const pragmaQuery = `PRAGMA foreign_key_list(${quoteIdentifier(table, provider)})`

    let fkResult: QueryResult
    try {
      fkResult = await tools.query(pragmaQuery)
    } catch {
      continue
    }

    for (const row of fkResult.rows) {
      totalFKs++
      const targetTable = String(row.table)
      const sourceColumn = String(row.from)
      const targetColumn = String(row.to)

      const fk = { sourceTable: table, sourceColumn, targetTable, targetColumn }
      const violationQuery = checkViolation(fk, provider)

      try {
        const result = await tools.query(violationQuery)
        const count = Number(result.rows[0]?.orphan_count ?? 0)

        if (count > 0) {
          findings.push({
            skill: 'fk-violations',
            severity: 'critical',
            title: `FK violation: ${table}.${sourceColumn}`,
            detail: `${count} orphaned row(s) in "${table}" referencing non-existent rows in "${targetTable}".`,
            query: violationQuery.trim(),
            result: { orphanCount: count },
            recommendation: deleteRecommendation(fk, provider),
          })
        } else {
          findings.push({
            skill: 'fk-violations',
            severity: 'passed',
            title: `FK OK: ${table}.${sourceColumn}`,
            detail: `No orphaned rows for "${table}"."${sourceColumn}" -> "${targetTable}"."${targetColumn}".`,
            query: violationQuery.trim(),
          })
        }
      } catch {
        findings.push({
          skill: 'fk-violations',
          severity: 'warning',
          title: `FK check failed: ${table}.${sourceColumn}`,
          detail: `Could not validate FK on "${table}"."${sourceColumn}".`,
        })
      }
    }
  }

  if (totalFKs === 0) {
    findings.push({
      skill: 'fk-violations',
      severity: 'info',
      title: 'No foreign keys defined',
      detail: 'No foreign key constraints found in the database.',
    })
  }

  return findings
}
