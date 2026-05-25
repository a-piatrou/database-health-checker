import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DBTestConfig } from '../types.js'
import { dbTestConfigSchema } from './schema.js'

export class ConfigLoadError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'ConfigLoadError'
  }
}

export async function loadConfig(configPath: string): Promise<DBTestConfig> {
  const absolutePath = resolve(configPath)

  try {
    await readFile(absolutePath)
  } catch {
    throw new ConfigLoadError(`Config file not found: ${absolutePath}`)
  }

  let rawConfig: unknown
  try {
    const fileUrl = pathToFileURL(absolutePath).href
    const mod = (await import(fileUrl)) as { default?: unknown }
    rawConfig = mod.default ?? mod
  } catch (err) {
    throw new ConfigLoadError(`Failed to import config file: ${absolutePath}`, err)
  }

  const result = dbTestConfigSchema.safeParse(rawConfig)
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n')
    throw new ConfigLoadError(`Invalid config:\n${issues}`)
  }

  return result.data as DBTestConfig
}
