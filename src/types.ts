export type DBProvider = 'postgres' | 'mysql' | 'mariadb' | 'sqlite' | 'mongodb' | 'mssql'
export type Severity = 'critical' | 'warning' | 'info' | 'passed'

export interface Finding {
  skill: string
  severity: Severity
  title: string
  detail: string
  query?: string
  result?: unknown
  recommendation?: string
}

export interface ColumnSchema {
  name: string
  type: string
  nullable: boolean
  defaultValue: string | null
  isPrimaryKey: boolean
  isForeignKey: boolean
  references?: {
    table: string
    column: string
  }
}

export interface IndexSchema {
  name: string
  columns: string[]
  unique: boolean
}

export interface TableSchema {
  name: string
  columns: ColumnSchema[]
  indexes: IndexSchema[]
  primaryKey: string[]
  foreignKeys: ForeignKey[]
}

export interface ForeignKey {
  constraintName: string
  column: string
  referencedTable: string
  referencedColumn: string
}

export interface SchemaMap {
  tables: Record<string, TableSchema>
  provider: DBProvider
  version?: string
}

export interface QueryResult {
  rows: Record<string, unknown>[]
  rowCount: number
}

export interface ExplainResult {
  plan: string
  estimatedCost?: number
  estimatedRows?: number
}

export interface DBStats {
  tableCount: number
  totalSize?: string
  activeConnections?: number
  version: string
}

export interface MCPTools {
  listTables(): Promise<string[]>
  describeSchema(table: string): Promise<TableSchema>
  query(sql: string): Promise<QueryResult>
  explain(sql: string): Promise<ExplainResult>
  stats(): Promise<DBStats>
}

export interface SkillDefinition {
  name: string
  description: string
  supportedProviders: DBProvider[]
  run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]>
}

export interface CustomAssertion {
  name: string
  query: string
  expect: unknown
  severity?: Severity
}

export interface BaselineConfig {
  /** Path to schema baseline JSON snapshot (used by schema-integrity). */
  schema?: string
  /** Path to numeric distribution snapshot (used by distribution-drift). */
  distribution?: string
  /** Path to PK cardinality snapshot (used by cardinality-regressions). */
  cardinality?: string
  /**
   * Drift threshold expressed as a fraction (0..1). e.g. 0.2 = 20% change is
   * a warning, 0.5 = 50% is critical. Defaults: 0.2 warning, 0.5 critical.
   */
  warnThreshold?: number
  criticalThreshold?: number
}

export interface DBTestConfig {
  provider: DBProvider
  connectionString: string
  transport?: 'cli' | 'mcp'
  skills?: string[]
  assertions?: CustomAssertion[]
  output?: {
    format?: 'html' | 'json' | 'both'
    dir?: string
  }
  /**
   * @deprecated Use `baselines.schema` instead. Kept for backwards compatibility
   * — when set, it is used as `baselines.schema` if `baselines` is undefined.
   */
  baseline?: string
  baselines?: BaselineConfig
  maxIterations?: number
  model?: string
  parallel?: boolean
  /** Maximum concurrent skills when `parallel: true`. Defaults to no cap. */
  concurrency?: number
}

export interface RunMeta {
  provider: DBProvider
  version: string
  startedAt: Date
  finishedAt: Date
  duration: number
  skillsRun: string[]
  config: DBTestConfig
}

export interface SkillResult {
  skill: string
  findings: Finding[]
  status: 'completed' | 'failed'
  error?: string
  duration: number
}
