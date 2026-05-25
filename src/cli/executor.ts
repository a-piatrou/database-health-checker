import { spawn } from 'node:child_process'
import { CLIBinaryNotFoundError, CLITimeoutError } from './errors.js'

export interface SpawnOptions {
  command: string
  args: string[]
  input?: string
  timeoutMs?: number
  env?: Record<string, string>
}

export interface SpawnResult {
  stdout: string
  stderr: string
  exitCode: number
}

const DEFAULT_TIMEOUT_MS = 30_000
const isWindows = process.platform === 'win32'

export async function spawnCLI(opts: SpawnOptions): Promise<SpawnResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS

  return new Promise<SpawnResult>((resolve, reject) => {
    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) env[k] = v
    }
    if (opts.env) Object.assign(env, opts.env)

    const child = spawn(opts.command, opts.args, {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      ...(isWindows ? { shell: true } : {}),
    })

    let stdout = ''
    let stderr = ''
    let timedOut = false

    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
    }, timeoutMs)

    child.stdout.on('data', (data: Buffer) => {
      stdout += data.toString()
    })

    child.stderr.on('data', (data: Buffer) => {
      stderr += data.toString()
    })

    if (opts.input !== undefined) {
      child.stdin.write(opts.input)
      child.stdin.end()
    } else {
      child.stdin.end()
    }

    child.on('error', (err: Error) => {
      clearTimeout(timer)
      reject(err)
    })

    child.on('close', (code: number | null) => {
      clearTimeout(timer)
      if (timedOut) {
        reject(new CLITimeoutError(opts.command, timeoutMs))
        return
      }
      resolve({ stdout, stderr, exitCode: code ?? 1 })
    })
  })
}

export async function findBinary(name: string, provider: string): Promise<void> {
  const checkCmd = isWindows ? 'where' : 'which'
  try {
    const result = await spawnCLI({
      command: checkCmd,
      args: [name],
      timeoutMs: 5000,
    })
    if (result.exitCode !== 0) {
      throw new CLIBinaryNotFoundError(name, provider)
    }
  } catch (err) {
    if (err instanceof CLIBinaryNotFoundError) throw err
    throw new CLIBinaryNotFoundError(name, provider)
  }
}

export async function retryOnce<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof CLITimeoutError) throw err
    await new Promise((r) => setTimeout(r, 1000))
    return await fn()
  }
}
