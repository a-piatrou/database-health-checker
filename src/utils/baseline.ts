import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

export interface DriftThresholds {
  warn: number
  critical: number
}

export const DEFAULT_THRESHOLDS: DriftThresholds = { warn: 0.2, critical: 0.5 }

/**
 * Reads a JSON baseline file. Returns `null` when the file does not exist
 * (so callers can decide to write the snapshot on a first run).
 */
export async function readBaseline<T>(path: string): Promise<T | null> {
  try {
    const raw = await readFile(resolve(path), 'utf-8')
    return JSON.parse(raw) as T
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return null
    throw err
  }
}

export async function writeBaseline<T>(path: string, data: T): Promise<void> {
  const abs = resolve(path)
  await mkdir(dirname(abs), { recursive: true })
  await writeFile(abs, JSON.stringify(data, null, 2), 'utf-8')
}

/**
 * Computes the relative drift between a baseline and a current value.
 * Returns Infinity if the baseline is 0 and the current is not, 0 if both 0.
 */
export function relativeDrift(baseline: number, current: number): number {
  if (baseline === 0 && current === 0) return 0
  if (baseline === 0) return Infinity
  return Math.abs(current - baseline) / Math.abs(baseline)
}

export function classifyDrift(
  drift: number,
  thresholds: DriftThresholds = DEFAULT_THRESHOLDS,
): 'passed' | 'warning' | 'critical' {
  if (drift >= thresholds.critical) return 'critical'
  if (drift >= thresholds.warn) return 'warning'
  return 'passed'
}

export function thresholdsFromConfig(config: {
  baselines?: { warnThreshold?: number; criticalThreshold?: number }
}): DriftThresholds {
  return {
    warn: config.baselines?.warnThreshold ?? DEFAULT_THRESHOLDS.warn,
    critical: config.baselines?.criticalThreshold ?? DEFAULT_THRESHOLDS.critical,
  }
}
