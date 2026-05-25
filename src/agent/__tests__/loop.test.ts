import { describe, expect, it } from 'vitest'
import type { DBTestConfig, Finding, MCPTools } from '../../types.js'
import type { SkillDefinition } from '../../skills/index.js'
import { runAgentLoop, __test } from '../loop.js'

const tools: MCPTools = {
  listTables: async () => [],
  describeSchema: async () => ({
    name: '',
    columns: [],
    indexes: [],
    primaryKey: [],
    foreignKeys: [],
  }),
  query: async () => ({ rows: [], rowCount: 0 }),
  explain: async () => ({ plan: '' }),
  stats: async () => ({ version: 'x', tableCount: 0 }),
}

const cfg: DBTestConfig = { provider: 'postgres', connectionString: 'x' }

function fakeSkill(name: string, delayMs = 0): SkillDefinition {
  return {
    name,
    description: name,
    supportedProviders: ['postgres'],
    async run(): Promise<Finding[]> {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs))
      return [{ skill: name, severity: 'passed', title: 'ok', detail: 'ok' }]
    },
  }
}

describe('runAgentLoop', () => {
  it('runs sequentially by default', async () => {
    const skills = [fakeSkill('a'), fakeSkill('b'), fakeSkill('c')]
    const results = await runAgentLoop({ tools, config: cfg, skills })
    expect(results.map((r) => r.skill)).toEqual(['a', 'b', 'c'])
    expect(results.every((r) => r.status === 'completed')).toBe(true)
  })

  it('runs in parallel when parallel:true', async () => {
    const skills = [fakeSkill('a', 10), fakeSkill('b', 10), fakeSkill('c', 10)]
    const start = Date.now()
    const results = await runAgentLoop({ tools, config: { ...cfg, parallel: true }, skills })
    const elapsed = Date.now() - start
    expect(results).toHaveLength(3)
    expect(elapsed).toBeLessThan(60) // 3x10ms run in parallel, well under 60ms
  })

  it('honors concurrency cap', async () => {
    let running = 0
    let peak = 0
    const skill = (n: string) => ({
      name: n,
      description: n,
      supportedProviders: ['postgres'] as const,
      async run(): Promise<Finding[]> {
        running++
        peak = Math.max(peak, running)
        await new Promise((r) => setTimeout(r, 20))
        running--
        return []
      },
    })
    const skills = [skill('a'), skill('b'), skill('c'), skill('d')]
    await runAgentLoop({ tools, config: { ...cfg, parallel: true, concurrency: 2 }, skills })
    expect(peak).toBeLessThanOrEqual(2)
  })

  it('emits info when skill does not support provider', async () => {
    const skills: SkillDefinition[] = [
      {
        name: 'mongo-only',
        description: '',
        supportedProviders: ['mongodb'],
        async run() {
          return []
        },
      },
    ]
    const results = await runAgentLoop({ tools, config: cfg, skills })
    expect(results[0].findings[0].severity).toBe('info')
    expect(results[0].findings[0].title).toContain('Skipped')
  })

  it('catches skill errors as failed status', async () => {
    const skills: SkillDefinition[] = [
      {
        name: 'boom',
        description: '',
        supportedProviders: ['postgres'],
        async run() {
          throw new Error('boom!')
        },
      },
    ]
    const results = await runAgentLoop({ tools, config: cfg, skills })
    expect(results[0].status).toBe('failed')
    expect(results[0].findings[0].severity).toBe('critical')
  })
})

describe('coerceFinding', () => {
  it('accepts a well-formed finding', () => {
    const f = __test.coerceFinding({
      skill: 's',
      severity: 'warning',
      title: 't',
      detail: 'd',
      recommendation: 'r',
    })
    expect(f).not.toBeNull()
    expect(f?.recommendation).toBe('r')
  })
  it('rejects bad severity', () => {
    expect(
      __test.coerceFinding({ skill: 's', severity: 'bogus', title: 't', detail: 'd' }),
    ).toBeNull()
  })
  it('rejects missing required fields', () => {
    expect(__test.coerceFinding({ skill: 's', severity: 'info' })).toBeNull()
    expect(__test.coerceFinding(null)).toBeNull()
    expect(__test.coerceFinding('string')).toBeNull()
  })
})
