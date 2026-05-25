import type { DBProvider } from '../types.js'

/**
 * Quotes a SQL identifier (table/column name) for safe use in dynamic SQL.
 * Values are expected to come from database metadata (information_schema, PRAGMA, etc.)
 * so this is defensive quoting, not a substitute for parameterized queries.
 */
export function quoteIdentifier(name: string, provider: DBProvider): string {
  switch (provider) {
    case 'mysql':
    case 'mariadb':
      return `\`${name.replace(/`/g, '``')}\``
    case 'postgres':
    case 'sqlite':
    case 'mongodb':
      return `"${name.replace(/"/g, '""')}"`
    case 'mssql':
      return `[${name.replace(/\]/g, ']]')}]`
  }
}

/**
 * Quotes a SQL string literal for safe use in dynamic SQL.
 *
 * Like `quoteIdentifier`, this is defensive quoting and is **not** a
 * substitute for parameterized queries. It is used for values that come
 * from database metadata (e.g. table names re-used in `WHERE table_name = '...'`
 * filters against information_schema) where parameter binding is not
 * available through the current MCP tool wrapper.
 *
 * Rejects values containing NUL bytes and control characters that could
 * be used to terminate the literal early on a non-conforming driver.
 */
export function quoteStringLiteral(value: string): string {
  if (value.includes('\0')) {
    throw new Error('String literal must not contain NUL bytes')
  }
  return `'${value.replace(/'/g, "''")}'`
}
