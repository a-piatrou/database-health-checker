import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DBTestConfig, MCPTools } from '../../types.js'
import { distributionDrift } from '../distribution-drift.js'

let tmp: string
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'dbtest-dist-'))
})
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true })
})

function mkTools(avg: number): MCPTools {
  return {
    listTables: async () => ['orders'],
    describeSchema: async () => ({
      name: 'orders',
      columns: [
        {
          name: 'id',
          type: 'integer',
          nullable: false,
          defaultValue: null,
          isPrimaryKey: true,
          isForeignKey: false,
        },
        {
          name: 'total',
          type: 'numeric',
          nullable: false,
          defaultValue: null,
          isPrimaryKey: false,
          isForeignKey: false,
        },
      ],
      indexes: [],
      primaryKey: ['id'],
      foreignKeys: [],
    }),
    query: async () => ({ rows: [{ cnt: 100, mn: 0, mx: 1000, av: avg, sd: 50 }], rowCount: 1 }),
    explain: async () => ({ plan: '' }),
    stats: async () => ({ version: 'x', tableCount: 1 }),
  }
}

describe('distribution-drift', () => {
  it('returns info when no baseline configured', async () => {
    const cfg: DBTestConfig = { provider: 'postgres', connectionString: 'x' }
    const findings = await distributionDrift.run(mkTools(50), cfg)
    expect(findings).toHaveLength(1)
    expect(findings[0].severity).toBe('info')
  })

  it('writes baseline on first run', async () => {
    const path = join(tmp, 'dist.json')
    const cfg: DBTestConfig = {
      provider: 'postgres',
      connectionString: 'x',
      baselines: { distribution: path },
    }
    const findings = await distributionDrift.run(mkTools(50), cfg)
    expect(findings.some((f) => f.title.includes('Baseline snapshot saved'))).toBe(true)
    const written = JSON.parse(await readFile(path, 'utf-8'))
    expect(written.columns['orders.total'].avg).toBe(50)
  })

  it('reports passed when avg stable', async () => {
    const path = join(tmp, 'dist.json')
    const cfg: DBTestConfig = {
      provider: 'postgres',
      connectionString: 'x',
      baselines: { distribution: path },
    }
    await distributionDrift.run(mkTools(100), cfg)
    const findings = await distributionDrift.run(mkTools(105), cfg)
    expect(findings.some((f) => f.severity === 'passed')).toBe(true)
  })

  it('reports warning on drift > warn threshold', async () => {
    const path = join(tmp, 'dist.json')
    const cfg: DBTestConfig = {
      provider: 'postgres',
      connectionString: 'x',
      baselines: { distribution: path, warnThreshold: 0.2, criticalThreshold: 0.5 },
    }
    await distributionDrift.run(mkTools(100), cfg)
    const findings = await distributionDrift.run(mkTools(130), cfg)
    expect(findings.some((f) => f.severity === 'warning' && f.title.includes('drift'))).toBe(true)
  })

  it('reports critical on drift > critical threshold', async () => {
    const path = join(tmp, 'dist.json')
    const cfg: DBTestConfig = {
      provider: 'postgres',
      connectionString: 'x',
      baselines: { distribution: path },
    }
    await distributionDrift.run(mkTools(100), cfg)
    const findings = await distributionDrift.run(mkTools(200), cfg)
    expect(findings.some((f) => f.severity === 'critical')).toBe(true)
  })
})
