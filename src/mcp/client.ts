import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { DBProvider, MCPTools } from '../types.js'
import { MCPConnectionError } from './errors.js'
import { createMCPTools } from './tools.js'

interface MCPServerConfig {
  command: string
  args: string[]
  env?: Record<string, string>
}

function getServerConfig(provider: DBProvider, connectionString: string): MCPServerConfig {
  switch (provider) {
    case 'postgres':
      return {
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-postgres', connectionString],
        env: { DATABASE_URL: connectionString },
      }
    case 'mysql': {
      const url = new URL(connectionString)
      return {
        command: 'npx',
        args: ['-y', 'mcp-server-mysql'],
        env: {
          MYSQL_HOST: url.hostname,
          MYSQL_PORT: url.port || '3306',
          MYSQL_USER: url.username,
          MYSQL_PASS: url.password,
          MYSQL_DB: url.pathname.slice(1),
        },
      }
    }
    case 'sqlite':
      throw new MCPConnectionError(
        'SQLite MCP server is not available. Use CLI transport instead (transport: "cli").',
        provider,
      )
    case 'mariadb':
      throw new MCPConnectionError(
        'MariaDB has no dedicated MCP server. Use CLI transport instead (transport: "cli").',
        provider,
      )
    case 'mongodb':
      throw new MCPConnectionError(
        'MongoDB has no stable MCP server. Use CLI transport instead (transport: "cli").',
        provider,
      )
    case 'mssql':
      throw new MCPConnectionError(
        'SQL Server has no MCP server. Use CLI transport instead (transport: "cli").',
        provider,
      )
  }
}

export interface MCPClientConnection {
  tools: MCPTools
  close(): Promise<void>
}

export async function connectMCP(
  provider: DBProvider,
  connectionString: string,
): Promise<MCPClientConnection> {
  const serverConfig = getServerConfig(provider, connectionString)

  // On Windows, npx is a .cmd file and cannot be spawned directly without shell: true
  const isWindows = process.platform === 'win32'
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v
  }
  if (serverConfig.env) {
    Object.assign(env, serverConfig.env)
  }

  const transport = new StdioClientTransport({
    command: serverConfig.command,
    args: serverConfig.args,
    env,
    ...(isWindows ? { shell: true } : {}),
  })

  const client = new Client({
    name: 'dbtest',
    version: '0.1.0',
  })

  try {
    await client.connect(transport)
  } catch (err) {
    throw new MCPConnectionError(`Failed to connect to ${provider} MCP server`, provider, err)
  }

  const rawClient = {
    async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
      const result = await client.callTool({ name, arguments: args })
      return result
    },
  }

  const tools = createMCPTools(rawClient, provider)

  return {
    tools,
    async close() {
      await client.close()
    },
  }
}
