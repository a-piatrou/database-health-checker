import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { DBTestConfig, Finding, MCPTools, SkillDefinition, TableSchema } from '../types.js'

interface BaselineSchema {
  tables: Record<string, { columns: string[]; indexes: string[] }>
  createdAt: string
}

export const schemaIntegrity: SkillDefinition = {
  name: 'schema-integrity',
  description: 'Compares current schema against a baseline snapshot to detect drift',
  supportedProviders: ['postgres', 'mysql', 'mariadb', 'sqlite', 'mssql'],

  async run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]> {
    const findings: Finding[] = []
    const baselineRaw = config.baselines?.schema ?? config.baseline
    const baselinePath = baselineRaw ? resolve(baselineRaw) : null

    // Build current schema map
    const tables = await tools.listTables()
    const currentSchema: BaselineSchema = {
      tables: {},
      createdAt: new Date().toISOString(),
    }

    for (const table of tables) {
      try {
        const schema: TableSchema = await tools.describeSchema(table)
        currentSchema.tables[table] = {
          columns: schema.columns.map(
            (c) => `${c.name}:${c.type}:${c.nullable ? 'NULL' : 'NOT NULL'}`,
          ),
          indexes: schema.indexes.map(
            (i) => `${i.name}(${i.columns.join(',')})${i.unique ? ':UNIQUE' : ''}`,
          ),
        }
      } catch {
        currentSchema.tables[table] = { columns: [], indexes: [] }
      }
    }

    if (!baselinePath) {
      findings.push({
        skill: 'schema-integrity',
        severity: 'info',
        title: 'No baseline configured',
        detail:
          'Run with --snapshot to create a baseline schema snapshot, then set "baseline" in your config.',
      })
      return findings
    }

    let baseline: BaselineSchema
    try {
      const raw = await readFile(baselinePath, 'utf-8')
      baseline = JSON.parse(raw) as BaselineSchema
    } catch {
      findings.push({
        skill: 'schema-integrity',
        severity: 'warning',
        title: 'Baseline file not found',
        detail: `Could not read baseline at "${baselinePath}". Run "dbtest snapshot" to create one.`,
      })
      return findings
    }

    // Compare tables
    const currentTables = new Set(Object.keys(currentSchema.tables))
    const baselineTables = new Set(Object.keys(baseline.tables))

    for (const table of currentTables) {
      if (!baselineTables.has(table)) {
        findings.push({
          skill: 'schema-integrity',
          severity: 'warning',
          title: `New table: ${table}`,
          detail: `Table "${table}" exists now but not in baseline (created ${baseline.createdAt}).`,
          recommendation: `Update baseline: dbtest snapshot --output ${baselinePath}`,
        })
      }
    }

    for (const table of baselineTables) {
      if (!currentTables.has(table)) {
        findings.push({
          skill: 'schema-integrity',
          severity: 'critical',
          title: `Missing table: ${table}`,
          detail: `Table "${table}" was in baseline but no longer exists.`,
        })
      }
    }

    // Compare columns for shared tables
    for (const table of currentTables) {
      if (!baselineTables.has(table)) continue
      const currentCols = new Set(currentSchema.tables[table].columns)
      const baselineCols = new Set(baseline.tables[table].columns)

      for (const col of currentCols) {
        if (!baselineCols.has(col)) {
          const colName = col.split(':')[0]
          findings.push({
            skill: 'schema-integrity',
            severity: 'info',
            title: `Column changed: ${table}.${colName}`,
            detail: `Column "${colName}" in "${table}" differs from baseline or is new.`,
          })
        }
      }

      for (const col of baselineCols) {
        if (!currentCols.has(col)) {
          const colName = col.split(':')[0]
          findings.push({
            skill: 'schema-integrity',
            severity: 'warning',
            title: `Column removed: ${table}.${colName}`,
            detail: `Column "${colName}" in "${table}" was in baseline but is now missing or changed.`,
          })
        }
      }
    }

    if (findings.length === 0) {
      findings.push({
        skill: 'schema-integrity',
        severity: 'passed',
        title: 'Schema matches baseline',
        detail: 'No differences found between current schema and baseline.',
      })
    }

    return findings
  },
}

export async function createSnapshot(tools: MCPTools, outputPath: string): Promise<void> {
  const tables = await tools.listTables()
  const schema: BaselineSchema = {
    tables: {},
    createdAt: new Date().toISOString(),
  }

  for (const table of tables) {
    try {
      const tableSchema = await tools.describeSchema(table)
      schema.tables[table] = {
        columns: tableSchema.columns.map(
          (c) => `${c.name}:${c.type}:${c.nullable ? 'NULL' : 'NOT NULL'}`,
        ),
        indexes: tableSchema.indexes.map(
          (i) => `${i.name}(${i.columns.join(',')})${i.unique ? ':UNIQUE' : ''}`,
        ),
      }
    } catch {
      schema.tables[table] = { columns: [], indexes: [] }
    }
  }

  await writeFile(resolve(outputPath), JSON.stringify(schema, null, 2), 'utf-8')
}
