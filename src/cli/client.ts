import type { DBProvider, MCPTools } from '../types.js'
import { CLIBinaryNotFoundError } from './errors.js'
import { findBinary } from './executor.js'
import {
  createMariaDBCLITools,
  createMongoDBCLITools,
  createMSSQLCLITools,
  createMySQLCLITools,
  createPostgresCLITools,
  createSQLiteCLITools,
} from './tools.js'

export interface CLIClientConnection {
  tools: MCPTools
  close(): Promise<void>
}

const binaryForProvider: Record<DBProvider, string> = {
  postgres: 'psql',
  mysql: 'mysql',
  mariadb: 'mariadb',
  sqlite: 'sqlite3',
  mongodb: 'mongosh',
  mssql: 'sqlcmd',
}

async function findBinaryWithFallback(provider: DBProvider): Promise<void> {
  const binary = binaryForProvider[provider]
  try {
    await findBinary(binary, provider)
  } catch (err) {
    if (provider === 'mariadb' && err instanceof CLIBinaryNotFoundError) {
      await findBinary('mysql', provider)
      return
    }
    if (provider === 'mongodb' && err instanceof CLIBinaryNotFoundError) {
      try {
        await findBinary('npx', provider)
        return
      } catch {
        throw err
      }
    }
    throw err
  }
}

async function resolveMariaDBBinary(): Promise<'mariadb' | 'mysql'> {
  try {
    await findBinary('mariadb', 'mariadb')
    return 'mariadb'
  } catch {
    return 'mysql'
  }
}

export async function connectCLI(
  provider: DBProvider,
  connectionString: string,
): Promise<CLIClientConnection> {
  await findBinaryWithFallback(provider)

  let tools: MCPTools

  switch (provider) {
    case 'postgres':
      tools = createPostgresCLITools(connectionString)
      break
    case 'mysql':
      tools = createMySQLCLITools(connectionString)
      break
    case 'mariadb': {
      const binary = await resolveMariaDBBinary()
      tools = createMariaDBCLITools(connectionString, binary)
      break
    }
    case 'sqlite':
      tools = createSQLiteCLITools(connectionString)
      break
    case 'mongodb':
      tools = createMongoDBCLITools(connectionString)
      break
    case 'mssql':
      tools = createMSSQLCLITools(connectionString)
      break
  }

  return {
    tools,
    async close() {
      // CLI connections are stateless — nothing to clean up
    },
  }
}
