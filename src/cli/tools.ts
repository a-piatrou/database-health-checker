import childProcess from 'node:child_process'
import type {
  ColumnSchema,
  DBProvider,
  DBStats,
  ExplainResult,
  ForeignKey,
  IndexSchema,
  MCPTools,
  QueryResult,
  TableSchema,
} from '../types.js'
import {
  isSQLiteConnection,
  parseConnectionString,
  type ParsedConnection,
} from './connection-string.js'
import { CLIAuthError, CLIConnectionRefusedError, CLIQueryError } from './errors.js'
import { retryOnce, spawnCLI, type SpawnResult } from './executor.js'
import { parseCSV, parseJSONRows, parseTSV } from './parsers.js'

function classifyPostgresError(
  result: SpawnResult,
  provider: string,
  conn: ParsedConnection,
): never {
  const stderr = result.stderr.toLowerCase()
  if (
    stderr.includes('password authentication failed') ||
    stderr.includes('no password supplied')
  ) {
    throw new CLIAuthError(provider, new Error(result.stderr))
  }
  if (stderr.includes('could not connect') || stderr.includes('connection refused')) {
    throw new CLIConnectionRefusedError(provider, conn.host, conn.port, new Error(result.stderr))
  }
  throw new CLIQueryError(
    result.stderr.trim() || `psql exited with code ${result.exitCode}`,
    '',
    new Error(result.stderr),
  )
}

function classifyMySQLError(result: SpawnResult, provider: string, conn: ParsedConnection): never {
  const stderr = result.stderr.toLowerCase()
  if (stderr.includes('access denied')) {
    throw new CLIAuthError(provider, new Error(result.stderr))
  }
  if (stderr.includes("can't connect") || stderr.includes('connection refused')) {
    throw new CLIConnectionRefusedError(provider, conn.host, conn.port, new Error(result.stderr))
  }
  throw new CLIQueryError(
    result.stderr.trim() || `${provider} CLI exited with code ${result.exitCode}`,
    '',
    new Error(result.stderr),
  )
}

function classifySQLiteError(result: SpawnResult, filePath: string): never {
  const stderr = result.stderr.toLowerCase()
  if (stderr.includes('unable to open database') || stderr.includes('no such file')) {
    throw new CLIQueryError(`SQLite database not found: ${filePath}`, '', new Error(result.stderr))
  }
  throw new CLIQueryError(
    result.stderr.trim() || `sqlite3 exited with code ${result.exitCode}`,
    '',
    new Error(result.stderr),
  )
}

/**
 * mongosh launched with `--json=relaxed` JSON-encodes the eval result, so
 * when the eval expression itself returns a JSON string (e.g.
 * `JSON.stringify(...)`), the output is double-encoded. Unwrap one layer
 * of JSON-string wrapping so downstream parsers see the original payload.
 */
function unwrapMongoOutput(output: string): string {
  const trimmed = output.trim()
  if (trimmed.length < 2) return trimmed
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const inner: unknown = JSON.parse(trimmed)
      if (typeof inner === 'string') return inner
    } catch {
      // not valid JSON — return as-is
    }
  }
  return trimmed
}

function classifyMongoError(result: SpawnResult, provider: string, conn: ParsedConnection): never {
  const stderr = result.stderr.toLowerCase()
  const stdout = result.stdout.toLowerCase()
  const combined = stderr + ' ' + stdout
  if (combined.includes('authentication failed')) {
    throw new CLIAuthError(provider, new Error(result.stderr || result.stdout))
  }
  if (combined.includes('econnrefused') || combined.includes('getaddrinfo')) {
    throw new CLIConnectionRefusedError(
      provider,
      conn.host,
      conn.port,
      new Error(result.stderr || result.stdout),
    )
  }
  throw new CLIQueryError(
    result.stderr.trim() || result.stdout.trim() || `mongosh exited with code ${result.exitCode}`,
    '',
    new Error(result.stderr || result.stdout),
  )
}

export function createPostgresCLITools(connectionString: string): MCPTools {
  const conn = parseConnectionString(connectionString, 'postgres') as ParsedConnection

  async function runQuery(sql: string): Promise<QueryResult> {
    const result = await retryOnce(() =>
      spawnCLI({
        command: 'psql',
        args: ['--csv', '-X', connectionString],
        input: sql,
        env: { PGPASSWORD: conn.password },
      }),
    )

    if (result.exitCode !== 0) classifyPostgresError(result, 'postgres', conn)

    const rows = parseCSV(result.stdout)
    return { rows, rowCount: rows.length }
  }

  return {
    async listTables(): Promise<string[]> {
      const result = await runQuery(
        `SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
      )
      return result.rows.map((r) => String(r.name ?? Object.values(r)[0]))
    },

    async describeSchema(table: string): Promise<TableSchema> {
      const safeName = table.replace(/'/g, "''")
      const columns: ColumnSchema[] = []
      const indexes: IndexSchema[] = []
      const foreignKeys: ForeignKey[] = []
      const primaryKey: string[] = []

      const colResult = await runQuery(`
        SELECT column_name, data_type, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = '${safeName}'
        ORDER BY ordinal_position
      `)
      for (const row of colResult.rows) {
        columns.push({
          name: String(row.column_name),
          type: String(row.data_type),
          nullable: String(row.is_nullable) === 'YES',
          defaultValue: row.column_default != null ? String(row.column_default) : null,
          isPrimaryKey: false,
          isForeignKey: false,
        })
      }

      try {
        const pkResult = await runQuery(`
          SELECT kcu.column_name
          FROM information_schema.table_constraints tc
          JOIN information_schema.key_column_usage kcu
            ON tc.constraint_name = kcu.constraint_name
            AND tc.table_schema = kcu.table_schema
          WHERE tc.constraint_type = 'PRIMARY KEY'
            AND tc.table_schema = 'public'
            AND tc.table_name = '${safeName}'
        `)
        for (const row of pkResult.rows) {
          const colName = String(row.column_name)
          primaryKey.push(colName)
          const col = columns.find((c) => c.name === colName)
          if (col) col.isPrimaryKey = true
        }
      } catch {
        // Skip PK detection
      }

      try {
        const idxResult = await runQuery(`
          SELECT indexname AS index_name, indexdef AS index_definition
          FROM pg_indexes
          WHERE tablename = '${safeName}' AND schemaname = 'public'
        `)
        for (const row of idxResult.rows) {
          const def = String(row.index_definition ?? '')
          const match = def.match(/\(([^)]+)\)/)
          const cols = match ? match[1].split(',').map((c) => c.trim().replace(/"/g, '')) : []
          indexes.push({
            name: String(row.index_name),
            columns: cols,
            unique: def.toUpperCase().includes('UNIQUE'),
          })
        }
      } catch {
        // Skip index detection
      }

      try {
        const fkResult = await runQuery(`
          SELECT
            tc.constraint_name,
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
            AND tc.table_name = '${safeName}'
        `)
        for (const row of fkResult.rows) {
          const colName = String(row.source_column)
          foreignKeys.push({
            constraintName: String(row.constraint_name),
            column: colName,
            referencedTable: String(row.target_table),
            referencedColumn: String(row.target_column),
          })
          const col = columns.find((c) => c.name === colName)
          if (col) col.isForeignKey = true
        }
      } catch {
        // Skip FK detection
      }

      return { name: table, columns, indexes, primaryKey, foreignKeys }
    },

    query: runQuery,

    async explain(sql: string): Promise<ExplainResult> {
      const result = await runQuery(`EXPLAIN (FORMAT JSON) ${sql}`)
      return { plan: JSON.stringify(result.rows) }
    },

    async stats(): Promise<DBStats> {
      const [versionResult, countResult] = await Promise.all([
        runQuery('SELECT version() as version'),
        runQuery(
          `SELECT count(*) as count FROM information_schema.tables WHERE table_schema = 'public'`,
        ),
      ])

      const version = versionResult.rows[0]
        ? String(versionResult.rows[0].version ?? 'unknown')
        : 'unknown'
      const tableCount = countResult.rows[0] ? Number(Object.values(countResult.rows[0])[0]) : 0

      return { version, tableCount }
    },
  }
}

function createMySQLCompatibleTools(
  binary: 'mysql' | 'mariadb',
  connectionString: string,
  provider: DBProvider,
): MCPTools {
  const conn = parseConnectionString(connectionString, provider) as ParsedConnection

  async function runQuery(sql: string): Promise<QueryResult> {
    const result = await retryOnce(() =>
      spawnCLI({
        command: binary,
        args: [
          '--batch',
          '--raw',
          '-h',
          conn.host,
          '-P',
          String(conn.port),
          '-u',
          conn.user,
          conn.database,
        ],
        input: sql,
        env: { MYSQL_PWD: conn.password },
      }),
    )

    if (result.exitCode !== 0) classifyMySQLError(result, provider, conn)

    const rows = parseTSV(result.stdout)
    return { rows, rowCount: rows.length }
  }

  return {
    async listTables(): Promise<string[]> {
      const result = await runQuery(
        `SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME`,
      )
      return result.rows.map((r) => String(r.name ?? Object.values(r)[0]))
    },

    async describeSchema(table: string): Promise<TableSchema> {
      const safeName = table.replace(/'/g, "''")
      const columns: ColumnSchema[] = []
      const indexes: IndexSchema[] = []
      const foreignKeys: ForeignKey[] = []
      const primaryKey: string[] = []

      const colResult = await runQuery(`
        SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${safeName}'
        ORDER BY ORDINAL_POSITION
      `)
      for (const row of colResult.rows) {
        const isPK = String(row.column_key) === 'PRI'
        if (isPK) primaryKey.push(String(row.column_name))
        columns.push({
          name: String(row.column_name),
          type: String(row.data_type),
          nullable: String(row.is_nullable) === 'YES',
          defaultValue: row.column_default != null ? String(row.column_default) : null,
          isPrimaryKey: isPK,
          isForeignKey: String(row.column_key) === 'MUL',
        })
      }

      try {
        const idxResult = await runQuery(`
          SELECT INDEX_NAME, COLUMN_NAME, NON_UNIQUE
          FROM information_schema.STATISTICS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${safeName}'
          ORDER BY INDEX_NAME, SEQ_IN_INDEX
        `)
        const indexMap = new Map<string, { columns: string[]; unique: boolean }>()
        for (const row of idxResult.rows) {
          const name = String(row.index_name)
          const entry = indexMap.get(name)
          if (entry) entry.columns.push(String(row.column_name))
          else
            indexMap.set(name, {
              columns: [String(row.column_name)],
              unique: Number(row.non_unique) === 0,
            })
        }
        for (const [name, info] of indexMap) {
          indexes.push({ name, columns: info.columns, unique: info.unique })
        }
      } catch {
        // Skip index detection
      }

      try {
        const fkResult = await runQuery(`
          SELECT CONSTRAINT_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
          FROM information_schema.KEY_COLUMN_USAGE
          WHERE REFERENCED_TABLE_NAME IS NOT NULL
            AND TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME = '${safeName}'
        `)
        for (const row of fkResult.rows) {
          foreignKeys.push({
            constraintName: String(row.constraint_name),
            column: String(row.column_name),
            referencedTable: String(row.referenced_table_name),
            referencedColumn: String(row.referenced_column_name),
          })
        }
      } catch {
        // Skip FK detection
      }

      return { name: table, columns, indexes, primaryKey, foreignKeys }
    },

    query: runQuery,

    async explain(sql: string): Promise<ExplainResult> {
      const result = await runQuery(`EXPLAIN ${sql}`)
      return { plan: JSON.stringify(result.rows) }
    },

    async stats(): Promise<DBStats> {
      const [versionResult, countResult] = await Promise.all([
        runQuery('SELECT version() as version'),
        runQuery(
          `SELECT count(*) as count FROM information_schema.tables WHERE table_schema = DATABASE()`,
        ),
      ])

      const version = versionResult.rows[0]
        ? String(
            versionResult.rows[0].version ?? Object.values(versionResult.rows[0])[0] ?? 'unknown',
          )
        : 'unknown'
      const tableCount = countResult.rows[0] ? Number(Object.values(countResult.rows[0])[0]) : 0

      return { version, tableCount }
    },
  }
}

export function createMySQLCLITools(connectionString: string): MCPTools {
  return createMySQLCompatibleTools('mysql', connectionString, 'mysql')
}

export function createMariaDBCLITools(
  connectionString: string,
  binary: 'mariadb' | 'mysql' = 'mariadb',
): MCPTools {
  return createMySQLCompatibleTools(binary, connectionString, 'mariadb')
}

export function createSQLiteCLITools(connectionString: string): MCPTools {
  const connInfo = parseConnectionString(connectionString, 'sqlite')
  if (!isSQLiteConnection(connInfo)) {
    throw new CLIQueryError('Invalid SQLite connection string', connectionString)
  }
  const filePath = connInfo.filePath

  async function runQuery(sql: string): Promise<QueryResult> {
    const result = await retryOnce(() =>
      spawnCLI({
        command: 'sqlite3',
        args: ['-json', filePath],
        input: sql,
      }),
    )

    if (result.exitCode !== 0) classifySQLiteError(result, filePath)

    if (!result.stdout.trim()) return { rows: [], rowCount: 0 }

    const rows = parseJSONRows(result.stdout)
    return { rows, rowCount: rows.length }
  }

  return {
    async listTables(): Promise<string[]> {
      const result = await runQuery(
        `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
      )
      return result.rows.map((r) => String(r.name ?? Object.values(r)[0]))
    },

    async describeSchema(table: string): Promise<TableSchema> {
      const columns: ColumnSchema[] = []
      const indexes: IndexSchema[] = []
      const foreignKeys: ForeignKey[] = []
      const primaryKey: string[] = []

      const safeName = table.replace(/"/g, '""')

      const colResult = await runQuery(`PRAGMA table_info("${safeName}")`)
      for (const row of colResult.rows) {
        const isPK = Number(row.pk) > 0
        if (isPK) primaryKey.push(String(row.name))
        columns.push({
          name: String(row.name),
          type: String(row.type),
          nullable: Number(row.notnull) === 0,
          defaultValue: row.dflt_value != null ? String(row.dflt_value) : null,
          isPrimaryKey: isPK,
          isForeignKey: false,
        })
      }

      try {
        const idxResult = await runQuery(`PRAGMA index_list("${safeName}")`)
        for (const idx of idxResult.rows) {
          const indexName = String(idx.name)
          try {
            const infoResult = await runQuery(
              `PRAGMA index_info("${indexName.replace(/"/g, '""')}")`,
            )
            const cols = infoResult.rows.map((r) => String(r.name))
            indexes.push({
              name: indexName,
              columns: cols,
              unique: Number(idx.unique) === 1,
            })
          } catch {
            // Skip
          }
        }
      } catch {
        // Skip index detection
      }

      try {
        const fkResult = await runQuery(`PRAGMA foreign_key_list("${safeName}")`)
        for (const row of fkResult.rows) {
          const colName = String(row.from)
          foreignKeys.push({
            constraintName: `fk_${table}_${colName}`,
            column: colName,
            referencedTable: String(row.table),
            referencedColumn: String(row.to),
          })
          const col = columns.find((c) => c.name === colName)
          if (col) col.isForeignKey = true
        }
      } catch {
        // Skip FK detection
      }

      return { name: table, columns, indexes, primaryKey, foreignKeys }
    },

    query: runQuery,

    async explain(sql: string): Promise<ExplainResult> {
      const result = await runQuery(`EXPLAIN QUERY PLAN ${sql}`)
      return { plan: JSON.stringify(result.rows) }
    },

    async stats(): Promise<DBStats> {
      const [versionResult, countResult] = await Promise.all([
        runQuery('SELECT sqlite_version() as version'),
        runQuery(`SELECT count(*) as count FROM sqlite_master WHERE type='table'`),
      ])

      const version = versionResult.rows[0]
        ? String(
            versionResult.rows[0].version ?? Object.values(versionResult.rows[0])[0] ?? 'unknown',
          )
        : 'unknown'
      const tableCount = countResult.rows[0] ? Number(Object.values(countResult.rows[0])[0]) : 0

      return { version, tableCount }
    },
  }
}

function classifyMSSQLError(result: SpawnResult, provider: string, conn: ParsedConnection): never {
  const stderr = result.stderr.toLowerCase()
  if (stderr.includes('login failed') || stderr.includes('password')) {
    throw new CLIAuthError(provider, new Error(result.stderr))
  }
  if (
    stderr.includes('cannot open server') ||
    stderr.includes('connection refused') ||
    stderr.includes('network-related') ||
    stderr.includes('tcp provider')
  ) {
    throw new CLIConnectionRefusedError(provider, conn.host, conn.port, new Error(result.stderr))
  }
  throw new CLIQueryError(
    result.stderr.trim() || `sqlcmd exited with code ${result.exitCode}`,
    '',
    new Error(result.stderr),
  )
}

function parseMSSQLOutput(stdout: string): Record<string, unknown>[] {
  const lines = stdout
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => {
      const trimmed = line.trim()
      if (/^[-\s~]+$/.test(trimmed)) return false
      if (/^\(\d+ rows? affected\)$/.test(trimmed)) return false
      return trimmed.length > 0
    })
  if (lines.length < 1) return []

  const headers = lines[0].split('~').map((h) => h.trim().toLowerCase())
  const rows: Record<string, unknown>[] = []
  for (let i = 1; i < lines.length; i++) {
    const values = lines[i].split('~')
    const row: Record<string, unknown> = {}
    for (let j = 0; j < headers.length; j++) {
      const val = (values[j] ?? '').trim()
      if (val === 'NULL') { row[headers[j]] = null; continue }
      const n = Number(val)
      row[headers[j]] = val !== '' && !isNaN(n) ? n : val
    }
    rows.push(row)
  }
  return rows
}

export function createMSSQLCLITools(connectionString: string): MCPTools {
  const conn = parseConnectionString(connectionString, 'mssql') as ParsedConnection

  async function runQuery(sql: string): Promise<QueryResult> {
    const result = await retryOnce(() =>
      spawnCLI({
        command: 'sqlcmd',
        args: [
          '-S',
          `${conn.host},${conn.port}`,
          '-U',
          conn.user,
          '-d',
          conn.database,
          '-s~',
          '-W',
          '-C',
          '-w',
          '65535',
        ],
        input: `SET NOCOUNT ON;\n${sql}`,
        env: { SQLCMDPASSWORD: conn.password },
      }),
    )

    if (result.exitCode !== 0) classifyMSSQLError(result, 'mssql', conn)

    const rows = parseMSSQLOutput(result.stdout)
    return { rows, rowCount: rows.length }
  }

  return {
    async listTables(): Promise<string[]> {
      const result = await runQuery(
        `SELECT TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE' AND TABLE_SCHEMA = 'dbo' ORDER BY TABLE_NAME`,
      )
      return result.rows.map((r) => String(r.name ?? Object.values(r)[0]))
    },

    async describeSchema(table: string): Promise<TableSchema> {
      const safeName = table.replace(/'/g, "''")
      const columns: ColumnSchema[] = []
      const indexes: IndexSchema[] = []
      const foreignKeys: ForeignKey[] = []
      const primaryKey: string[] = []

      const colResult = await runQuery(`
        SELECT COLUMN_NAME AS column_name, DATA_TYPE AS data_type,
               IS_NULLABLE AS is_nullable, COLUMN_DEFAULT AS column_default
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = SCHEMA_NAME()
          AND TABLE_NAME = '${safeName}'
        ORDER BY ORDINAL_POSITION
      `)
      for (const row of colResult.rows) {
        columns.push({
          name: String(row.column_name),
          type: String(row.data_type),
          nullable: String(row.is_nullable) === 'YES',
          defaultValue: row.column_default != null ? String(row.column_default) : null,
          isPrimaryKey: false,
          isForeignKey: false,
        })
      }

      try {
        const pkResult = await runQuery(`
          SELECT kcu.COLUMN_NAME AS column_name
          FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
          JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
            ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
            AND tc.TABLE_SCHEMA = kcu.TABLE_SCHEMA
          WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
            AND tc.TABLE_SCHEMA = SCHEMA_NAME()
            AND tc.TABLE_NAME = '${safeName}'
        `)
        for (const row of pkResult.rows) {
          const colName = String(row.column_name)
          primaryKey.push(colName)
          const col = columns.find((c) => c.name === colName)
          if (col) col.isPrimaryKey = true
        }
      } catch {
        // Skip PK detection
      }

      try {
        const idxResult = await runQuery(`
          SELECT i.name AS index_name,
                 COL_NAME(ic.object_id, ic.column_id) AS column_name,
                 i.is_unique
          FROM sys.indexes i
          JOIN sys.index_columns ic
            ON i.object_id = ic.object_id AND i.index_id = ic.index_id
          WHERE i.object_id = OBJECT_ID('${safeName}')
            AND i.type > 0
          ORDER BY i.name, ic.key_ordinal
        `)
        const indexMap = new Map<string, { columns: string[]; unique: boolean }>()
        for (const row of idxResult.rows) {
          const name = String(row.index_name)
          const entry = indexMap.get(name)
          if (entry) entry.columns.push(String(row.column_name))
          else
            indexMap.set(name, {
              columns: [String(row.column_name)],
              unique: String(row.is_unique) === '1' || String(row.is_unique).toLowerCase() === 'true',
            })
        }
        for (const [name, info] of indexMap) {
          indexes.push({ name, columns: info.columns, unique: info.unique })
        }
      } catch {
        // Skip index detection
      }

      try {
        const fkResult = await runQuery(`
          SELECT
            fk.name AS constraint_name,
            COL_NAME(fkc.parent_object_id, fkc.parent_column_id) AS source_column,
            OBJECT_NAME(fkc.referenced_object_id) AS target_table,
            COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS target_column
          FROM sys.foreign_keys fk
          JOIN sys.foreign_key_columns fkc
            ON fk.object_id = fkc.constraint_object_id
          WHERE fk.parent_object_id = OBJECT_ID('${safeName}')
        `)
        for (const row of fkResult.rows) {
          const colName = String(row.source_column)
          foreignKeys.push({
            constraintName: String(row.constraint_name),
            column: colName,
            referencedTable: String(row.target_table),
            referencedColumn: String(row.target_column),
          })
          const col = columns.find((c) => c.name === colName)
          if (col) col.isForeignKey = true
        }
      } catch {
        // Skip FK detection
      }

      return { name: table, columns, indexes, primaryKey, foreignKeys }
    },

    query: runQuery,

    async explain(sql: string): Promise<ExplainResult> {
      const result = await retryOnce(() =>
        spawnCLI({
          command: 'sqlcmd',
          args: [
            '-S',
            `${conn.host},${conn.port}`,
            '-U',
            conn.user,
            '-d',
            conn.database,
            '-C',
          ],
          input: `SET SHOWPLAN_TEXT ON\nGO\n${sql}\nGO\nSET SHOWPLAN_TEXT OFF\nGO`,
          env: { SQLCMDPASSWORD: conn.password },
        }),
      )

      if (result.exitCode !== 0) {
        return { plan: result.stderr.trim() || 'EXPLAIN unavailable' }
      }
      return { plan: result.stdout.trim() }
    },

    async stats(): Promise<DBStats> {
      const [versionResult, countResult] = await Promise.all([
        runQuery('SELECT @@VERSION AS version'),
        runQuery(
          `SELECT COUNT(*) AS count FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE' AND TABLE_SCHEMA = 'dbo'`,
        ),
      ])

      const version = versionResult.rows[0]
        ? String(versionResult.rows[0].version ?? 'unknown')
        : 'unknown'
      const tableCount = countResult.rows[0] ? Number(Object.values(countResult.rows[0])[0]) : 0

      return { version, tableCount }
    },
  }
}

export function createMongoDBCLITools(connectionString: string): MCPTools {
  const conn = parseConnectionString(connectionString, 'mongodb') as ParsedConnection
  function mongoshCommand(): { command: string; baseArgs: string[] } {
    try {
      const isWindows = process.platform === 'win32'
      const check = isWindows ? 'where mongosh' : 'which mongosh'
      const { execSync } = childProcess
      execSync(check, { stdio: 'ignore' })
      return { command: 'mongosh', baseArgs: [] }
    } catch {
      return { command: 'npx', baseArgs: ['--yes', 'mongosh'] }
    }
  }

  const { command: mongoCmd, baseArgs } = mongoshCommand()

  async function runEval(expr: string): Promise<string> {
    const result = await retryOnce(() =>
      spawnCLI({
        command: mongoCmd,
        args: [...baseArgs, connectionString, '--json=relaxed', '--quiet', '--eval', expr],
      }),
    )

    if (result.exitCode !== 0) classifyMongoError(result, 'mongodb', conn)

    return result.stdout.trim()
  }

  async function runQuery(expr: string): Promise<QueryResult> {
    const output = await runEval(expr)
    if (!output) return { rows: [], rowCount: 0 }

    const rows = parseJSONRows(unwrapMongoOutput(output))
    return { rows, rowCount: rows.length }
  }

  return {
    async listTables(): Promise<string[]> {
      const output = await runEval('JSON.stringify(db.getCollectionNames())')
      const parsed: unknown = JSON.parse(unwrapMongoOutput(output))
      if (Array.isArray(parsed)) return parsed.map(String)
      return []
    },

    async describeSchema(collection: string): Promise<TableSchema> {
      const columns: ColumnSchema[] = []
      const safeCol = collection.replace(/"/g, '\\"')

      try {
        const output = await runEval(
          `JSON.stringify(db["${safeCol}"].aggregate([{$sample:{size:10}}]).toArray())`,
        )
        const docs = parseJSONRows(unwrapMongoOutput(output))

        const fieldTypes = new Map<string, Set<string>>()
        for (const doc of docs) {
          for (const [key, value] of Object.entries(doc)) {
            const existing = fieldTypes.get(key)
            if (existing) {
              existing.add(typeof value)
            } else {
              fieldTypes.set(key, new Set([typeof value]))
            }
          }
        }

        for (const [name, types] of fieldTypes) {
          columns.push({
            name,
            type: Array.from(types).join(' | '),
            nullable: true,
            defaultValue: null,
            isPrimaryKey: name === '_id',
            isForeignKey: false,
          })
        }
      } catch {
        // Return empty schema on failure
      }

      return {
        name: collection,
        columns,
        indexes: [],
        primaryKey: ['_id'],
        foreignKeys: [],
      }
    },

    query: runQuery,

    async explain(expr: string): Promise<ExplainResult> {
      try {
        const output = await runEval(`JSON.stringify(${expr}.explain())`)
        return { plan: output }
      } catch {
        return { plan: 'MongoDB explain not available for this expression' }
      }
    },

    async stats(): Promise<DBStats> {
      const versionOutput = await runEval('db.version()')
      const countOutput = await runEval('db.getCollectionNames().length')

      return {
        version: `MongoDB ${versionOutput.replace(/"/g, '')}`,
        tableCount: Number(countOutput) || 0,
      }
    },
  }
}
