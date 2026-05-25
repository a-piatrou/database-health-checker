import { createConnection } from 'node:net'
import { spawnCLI } from '../../cli/executor.js'
import type { DBTestConfig } from '../../types.js'

export function checkPort(host: string, port: number, timeoutMs = 2000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port })
    const timer = setTimeout(() => {
      socket.destroy()
      resolve(false)
    }, timeoutMs)
    socket.on('connect', () => {
      clearTimeout(timer)
      socket.destroy()
      resolve(true)
    })
    socket.on('error', () => {
      clearTimeout(timer)
      resolve(false)
    })
  })
}

export async function isPostgresAvailable(): Promise<boolean> {
  return checkPort('localhost', 5432)
}

export async function isMySQLAvailable(): Promise<boolean> {
  return checkPort('localhost', 3308)
}

export async function isMariaDBAvailable(): Promise<boolean> {
  return checkPort('localhost', 3307)
}

export async function isMongoDBAvailable(): Promise<boolean> {
  return checkPort('localhost', 27017)
}

export async function isMSSQLAvailable(): Promise<boolean> {
  return checkPort('localhost', 1433)
}

export async function isSQLiteAvailable(): Promise<boolean> {
  try {
    const result = await spawnCLI({
      command: 'sqlite3',
      args: ['--version'],
      timeoutMs: 5000,
    })
    return result.exitCode === 0
  } catch {
    return false
  }
}

export const postgresConfig: DBTestConfig = {
  provider: 'postgres',
  connectionString: 'postgresql://postgres:postgres@localhost:5432/testdb',
}

export const mysqlConfig: DBTestConfig = {
  provider: 'mysql',
  connectionString: 'mysql://root:root@localhost:3308/testdb',
}

export const mariadbConfig: DBTestConfig = {
  provider: 'mariadb',
  connectionString: 'mysql://root:root@localhost:3307/testdb',
}

export const sqliteConfig: DBTestConfig = {
  provider: 'sqlite',
  connectionString: './test-integration.db',
}

export const mongodbConfig: DBTestConfig = {
  provider: 'mongodb',
  connectionString: 'mongodb://mongo:mongo@localhost:27017/testdb?authSource=admin',
}

export const mssqlConfig: DBTestConfig = {
  provider: 'mssql',
  connectionString: 'sqlserver://sa:Str0ngP%40ssw0rd!@localhost:1433/testdb',
}
