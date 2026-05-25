export class MCPConnectionError extends Error {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'MCPConnectionError'
  }
}

export class MCPToolError extends Error {
  constructor(
    message: string,
    public readonly toolName: string,
    public readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'MCPToolError'
  }
}

export class MCPTimeoutError extends Error {
  constructor(
    public readonly toolName: string,
    public readonly timeoutMs: number,
  ) {
    super(`MCP tool "${toolName}" timed out after ${timeoutMs}ms`)
    this.name = 'MCPTimeoutError'
  }
}
