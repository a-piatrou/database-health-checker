export class CLIConnectionError extends Error {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'CLIConnectionError'
  }
}

function installHint(binary: string): string {
  switch (binary) {
    case 'psql':
      return 'Install: brew install postgresql (macOS), apt install postgresql-client (Linux), or postgresql.org/download (Windows).'
    case 'mysql':
      return 'Install: brew install mysql-client (macOS), apt install mysql-client (Linux), or dev.mysql.com/downloads (Windows).'
    case 'mariadb':
      return 'Install: brew install mariadb (macOS), apt install mariadb-client (Linux), or mariadb.org/download (Windows).'
    case 'sqlite3':
      return 'Install: brew install sqlite (macOS), apt install sqlite3 (Linux), or sqlite.org/download (Windows).'
    case 'mongosh':
      return 'Install: brew install mongosh (macOS), apt install mongosh (Linux), or mongodb.com/try/download/shell (Windows).'
    case 'sqlcmd':
      return 'Install: winget install sqlcmd (Windows), brew install sqlcmd (macOS via go-sqlcmd), or https://learn.microsoft.com/sql/tools/sqlcmd/go-sqlcmd-utility (Linux).'
    default:
      return `Install "${binary}" and ensure it is on your PATH.`
  }
}

export class CLIBinaryNotFoundError extends CLIConnectionError {
  constructor(
    public readonly binary: string,
    provider: string,
  ) {
    super(`Database CLI tool "${binary}" not found on PATH. ${installHint(binary)}`, provider)
    this.name = 'CLIBinaryNotFoundError'
  }
}

export class CLIAuthError extends CLIConnectionError {
  constructor(provider: string, cause?: unknown) {
    super(
      `Authentication failed for ${provider}. Check username and password in your connection string.`,
      provider,
      cause,
    )
    this.name = 'CLIAuthError'
  }
}

export class CLIConnectionRefusedError extends CLIConnectionError {
  constructor(provider: string, host: string, port: number, cause?: unknown) {
    super(
      `Connection refused to ${provider} at ${host}:${port}. Is the server running?`,
      provider,
      cause,
    )
    this.name = 'CLIConnectionRefusedError'
  }
}

export class CLIQueryError extends Error {
  constructor(
    message: string,
    public readonly query: string,
    public readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'CLIQueryError'
  }
}

export class CLITimeoutError extends Error {
  constructor(
    public readonly operation: string,
    public readonly timeoutMs: number,
  ) {
    super(`CLI operation "${operation}" timed out after ${timeoutMs}ms`)
    this.name = 'CLITimeoutError'
  }
}
