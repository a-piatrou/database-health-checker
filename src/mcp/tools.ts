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
import { MCPTimeoutError, MCPToolError } from './errors.js'

interface RawMCPClient {
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>
}

const TOOL_TIMEOUT_MS = 30_000

async function withTimeout<T>(
  promise: Promise<T>,
  toolName: string,
  timeoutMs = TOOL_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new MCPTimeoutError(toolName, timeoutMs)), timeoutMs)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

async function retryOnce<T>(fn: () => Promise<T>, toolName: string): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof MCPTimeoutError) throw err
    await new Promise((r) => setTimeout(r, 1000))
    try {
      return await fn()
    } catch (retryErr) {
      throw new MCPToolError(`Tool "${toolName}" failed after retry`, toolName, retryErr)
    }
  }
}

function extractText(result: unknown): string {
  if (typeof result === 'string') return result
  if (result && typeof result === 'object' && 'content' in result) {
    const content = (result as { content: unknown[] }).content
    if (Array.isArray(content) && content.length > 0) {
      const first = content[0] as { text?: string }
      if (first.text) return first.text
    }
  }
  return JSON.stringify(result)
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function isUnknownToolError(err: unknown): boolean {
  if (err instanceof MCPToolError && err.cause) {
    const cause = err.cause as Record<string, unknown>
    if (cause.code === -32603 || String(cause.message ?? '').includes('Unknown tool')) return true
  }
  const msg = err instanceof Error ? err.message : String(err)
  return msg.includes('Unknown tool')
}

export function createMCPTools(client: RawMCPClient, provider: DBProvider): MCPTools {
  const queryToolName = provider === 'postgres' ? 'query' : 'mysql_query'

  async function callTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    return retryOnce(() => withTimeout(client.callTool(name, args), name), name)
  }

  async function runQuery(sql: string): Promise<QueryResult> {
    const result = await callTool(queryToolName, { sql })
    const text = extractText(result)
    const parsed = parseJSON(text)

    if (Array.isArray(parsed)) {
      return { rows: parsed as Record<string, unknown>[], rowCount: parsed.length }
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>
      if ('rows' in obj && Array.isArray(obj.rows)) {
        return {
          rows: obj.rows as Record<string, unknown>[],
          rowCount: (obj.rows as unknown[]).length,
        }
      }
    }
    return { rows: [], rowCount: 0 }
  }

  function listTablesSQL(): string {
    switch (provider) {
      case 'postgres':
        return `SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
      case 'mysql':
      case 'mariadb':
        return `SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME`
      case 'sqlite':
        return `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
      default:
        return `SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
    }
  }

  async function listTablesViaSQL(): Promise<string[]> {
    const result = await runQuery(listTablesSQL())
    return result.rows.map((r) =>
      String((r as Record<string, unknown>).name ?? Object.values(r)[0]),
    )
  }

  async function describeSchemaViaSQL(table: string): Promise<TableSchema> {
    const columns: ColumnSchema[] = []
    const indexes: IndexSchema[] = []
    const foreignKeys: ForeignKey[] = []
    const primaryKey: string[] = []

    if (provider === 'postgres') {
      const colResult = await runQuery(`
        SELECT column_name, data_type, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = '${table.replace(/'/g, "''")}'
        ORDER BY ordinal_position
      `)
      for (const row of colResult.rows) {
        const r = row as Record<string, unknown>
        columns.push({
          name: String(r.column_name),
          type: String(r.data_type),
          nullable: String(r.is_nullable) === 'YES',
          defaultValue: r.column_default != null ? String(r.column_default) : null,
          isPrimaryKey: false,
          isForeignKey: false,
        })
      }
    } else if (provider === 'mysql' || provider === 'mariadb') {
      const colResult = await runQuery(`
        SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '${table.replace(/'/g, "''")}'
        ORDER BY ORDINAL_POSITION
      `)
      for (const row of colResult.rows) {
        const r = row as Record<string, unknown>
        const isPK = String(r.COLUMN_KEY) === 'PRI'
        if (isPK) primaryKey.push(String(r.COLUMN_NAME))
        columns.push({
          name: String(r.COLUMN_NAME),
          type: String(r.DATA_TYPE),
          nullable: String(r.IS_NULLABLE) === 'YES',
          defaultValue: r.COLUMN_DEFAULT != null ? String(r.COLUMN_DEFAULT) : null,
          isPrimaryKey: isPK,
          isForeignKey: String(r.COLUMN_KEY) === 'MUL',
        })
      }
    }

    return { name: table, columns, indexes, primaryKey, foreignKeys }
  }

  return {
    async listTables(): Promise<string[]> {
      try {
        const result = await callTool('list_tables')
        const text = extractText(result)
        if (text.includes('Unknown tool')) {
          return listTablesViaSQL()
        }
        const parsed = parseJSON(text)
        if (Array.isArray(parsed)) return parsed as string[]
        if (typeof parsed === 'string') {
          return parsed
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
        }
        return []
      } catch (err) {
        if (isUnknownToolError(err)) {
          return listTablesViaSQL()
        }
        throw err
      }
    },

    async describeSchema(table: string): Promise<TableSchema> {
      try {
        const result = await callTool('describe_table', { table_name: table })
        const text = extractText(result)

        if (text.includes('Unknown tool')) {
          return describeSchemaViaSQL(table)
        }

        const parsed = parseJSON(text)

        if (
          parsed &&
          typeof parsed === 'object' &&
          'columns' in (parsed as Record<string, unknown>)
        ) {
          return parsed as TableSchema
        }

        console.warn(
          `[mcp] describe_table for "${table}" returned an unrecognised payload; ` +
            `falling back to SQL.`,
        )
        return describeSchemaViaSQL(table)
      } catch (err) {
        if (isUnknownToolError(err)) {
          return describeSchemaViaSQL(table)
        }
        throw err
      }
    },

    query: runQuery,

    async explain(sql: string): Promise<ExplainResult> {
      const explainSQL =
        provider === 'mysql' || provider === 'mariadb'
          ? `EXPLAIN ${sql}`
          : `EXPLAIN (FORMAT JSON) ${sql}`
      const result = await callTool(queryToolName, { sql: explainSQL })
      const text = extractText(result)
      return { plan: text }
    },

    async stats(): Promise<DBStats> {
      let versionSQL: string
      let countSQL: string

      switch (provider) {
        case 'postgres':
          versionSQL = 'SELECT version() as version'
          countSQL = `SELECT count(*) as count FROM information_schema.tables WHERE table_schema = 'public'`
          break
        case 'mysql':
        case 'mariadb':
          versionSQL = 'SELECT version() as version'
          countSQL = `SELECT count(*) as count FROM information_schema.tables WHERE table_schema = DATABASE()`
          break
        case 'sqlite':
          versionSQL = `SELECT sqlite_version() as version`
          countSQL = `SELECT count(*) as count FROM sqlite_master WHERE type='table'`
          break
        default:
          versionSQL = 'SELECT version() as version'
          countSQL = 'SELECT 0 as count'
      }

      const [versionResult, countResult] = await Promise.all([
        this.query(versionSQL),
        this.query(countSQL),
      ])

      let version = 'unknown'
      if (versionResult.rows[0]) {
        const row = versionResult.rows[0]
        version = String(
          (row as Record<string, unknown>).version ??
            (row as Record<string, unknown>)['version()'] ??
            Object.values(row)[0] ??
            'unknown',
        )
      }
      const tableCount = countResult.rows[0] ? Number(Object.values(countResult.rows[0])[0]) : 0

      return { version, tableCount }
    },
  }
}
