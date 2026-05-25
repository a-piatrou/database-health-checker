import type { DBProvider, MCPTools } from './types.js'
import { connectCLI } from './cli/client.js'
import { connectMCP } from './mcp/client.js'

export interface DBConnection {
  tools: MCPTools
  close(): Promise<void>
}

export async function connect(
  provider: DBProvider,
  connectionString: string,
  transport: 'cli' | 'mcp' = 'cli',
): Promise<DBConnection> {
  if (transport === 'mcp') {
    if (provider !== 'postgres' && provider !== 'mysql') {
      throw new Error(
        `MCP transport is only available for postgres and mysql. ` +
          `Provider "${provider}" must use CLI transport.`,
      )
    }
    return connectMCP(provider, connectionString)
  }

  return connectCLI(provider, connectionString)
}
