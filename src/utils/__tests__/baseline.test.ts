import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  classifyDrift,
  readBaseline,
  relativeDrift,
  thresholdsFromConfig,
  writeBaseline,
} from '../baseline.js'

let tmp: string
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'dbtest-base-'))
})
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true })
})

describe('baseline utils', () => {
  it('relativeDrift handles zero baseline', () => {
    expect(relativeDrift(0, 0)).toBe(0)
    expect(relativeDrift(0, 5)).toBe(Infinity)
    expect(relativeDrift(100, 130)).toBeCloseTo(0.3)
  })

  it('classifyDrift respects thresholds', () => {
    expect(classifyDrift(0.1)).toBe('passed')
    expect(classifyDrift(0.3)).toBe('warning')
    expect(classifyDrift(0.6)).toBe('critical')
  })

  it('thresholdsFromConfig falls back to defaults', () => {
    expect(thresholdsFromConfig({})).toEqual({ warn: 0.2, critical: 0.5 })
    expect(
      thresholdsFromConfig({ baselines: { warnThreshold: 0.1, criticalThreshold: 0.4 } }),
    ).toEqual({ warn: 0.1, critical: 0.4 })
  })

  it('readBaseline returns null when file missing', async () => {
    expect(await readBaseline(join(tmp, 'nope.json'))).toBeNull()
  })

  it('writeBaseline + readBaseline round-trips', async () => {
    const path = join(tmp, 'b.json')
    await writeBaseline(path, { hello: 'world' })
    const out = await readBaseline<{ hello: string }>(path)
    expect(out?.hello).toBe('world')
  })
})
