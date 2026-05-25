import { resolve } from 'node:path'
import type { DBProvider } from '../types.js'

export interface ParsedConnection {
  host: string
  port: number
  user: string
  password: string
  database: string
}

export interface ParsedSQLiteConnection {
  filePath: string
}

export type ConnectionInfo = ParsedConnection | ParsedSQLiteConnection

export function isSQLiteConnection(info: ConnectionInfo): info is ParsedSQLiteConnection {
  return 'filePath' in info
}

export function parseConnectionString(
  connectionString: string,
  provider: DBProvider,
): ConnectionInfo {
  if (provider === 'sqlite') {
    return { filePath: resolve(connectionString) }
  }

  const url = new URL(connectionString)

  const defaultPorts: Record<string, number> = {
    postgres: 5432,
    mysql: 3306,
    mariadb: 3306,
    mongodb: 27017,
    mssql: 1433,
  }

  return {
    host: url.hostname || 'localhost',
    port: url.port ? Number(url.port) : (defaultPorts[provider] ?? 0),
    user: decodeURIComponent(url.username || ''),
    password: decodeURIComponent(url.password || ''),
    database: url.pathname.slice(1) || '',
  }
}
