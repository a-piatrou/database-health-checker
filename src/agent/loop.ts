import Anthropic from '@anthropic-ai/sdk'
import type { SkillDefinition } from '../skills/index.js'
import type { DBTestConfig, Finding, MCPTools, Severity, SkillResult } from '../types.js'
import { buildSystemPrompt } from './prompts.js'

const MAX_ITERATIONS = 50

export interface AgentLoopOptions {
  tools: MCPTools
  config: DBTestConfig
  skills: SkillDefinition[]
  onFinding?: (finding: Finding) => void
  onSkillStart?: (name: string, index: number, total: number) => void
}

async function executeSkill(
  skill: SkillDefinition,
  tools: MCPTools,
  config: DBTestConfig,
  onFinding?: (finding: Finding) => void,
): Promise<SkillResult> {
  if (!skill.supportedProviders.includes(config.provider)) {
    return {
      skill: skill.name,
      findings: [
        {
          skill: skill.name,
          severity: 'info',
          title: `Skipped: ${skill.name}`,
          detail: `Skill "${skill.name}" does not support provider "${config.provider}".`,
        },
      ],
      status: 'completed',
      duration: 0,
    }
  }

  const start = Date.now()
  try {
    const findings = await skill.run(tools, config)
    const duration = Date.now() - start

    if (onFinding) {
      for (const finding of findings) {
        onFinding(finding)
      }
    }

    return { skill: skill.name, findings, status: 'completed', duration }
  } catch (err) {
    const duration = Date.now() - start
    const errorMessage = err instanceof Error ? err.message : String(err)

    const failureFinding: Finding = {
      skill: skill.name,
      severity: 'critical',
      title: `Skill failed: ${skill.name}`,
      detail: `Skill execution failed: ${errorMessage}`,
    }

    if (onFinding) {
      onFinding(failureFinding)
    }

    return {
      skill: skill.name,
      findings: [failureFinding],
      status: 'failed',
      error: errorMessage,
      duration,
    }
  }
}

/**
 * Bounded-concurrency map. Falls back to `Promise.allSettled` when no cap
 * is configured.
 */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number | undefined,
  worker: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  if (!limit || limit >= items.length) {
    return Promise.allSettled(items.map(worker))
  }
  const results: PromiseSettledResult<R>[] = new Array(items.length)
  let next = 0
  async function runOne(): Promise<void> {
    while (true) {
      const i = next++
      if (i >= items.length) return
      try {
        const value = await worker(items[i])
        results[i] = { status: 'fulfilled', value }
      } catch (reason) {
        results[i] = { status: 'rejected', reason }
      }
    }
  }
  const workers = Array.from({ length: Math.max(1, limit) }, () => runOne())
  await Promise.all(workers)
  return results
}

export async function runAgentLoop(options: AgentLoopOptions): Promise<SkillResult[]> {
  const { tools, config, skills, onFinding, onSkillStart } = options

  if (config.parallel) {
    const indexed = skills.map((skill, i) => ({ skill, i }))
    const settled = await mapWithConcurrency(indexed, config.concurrency, ({ skill, i }) => {
      onSkillStart?.(skill.name, i + 1, skills.length)
      return executeSkill(skill, tools, config, onFinding)
    })
    return settled.map((s) => {
      if (s.status === 'fulfilled') return s.value
      const errorMessage = s.reason instanceof Error ? s.reason.message : String(s.reason)
      return {
        skill: 'unknown',
        findings: [
          {
            skill: 'unknown',
            severity: 'critical' as const,
            title: 'Unexpected error',
            detail: errorMessage,
          },
        ],
        status: 'failed' as const,
        error: errorMessage,
        duration: 0,
      }
    })
  }

  const results: SkillResult[] = []
  for (let i = 0; i < skills.length; i++) {
    onSkillStart?.(skills[i].name, i + 1, skills.length)
    const result = await executeSkill(skills[i], tools, config, onFinding)
    results.push(result)
  }
  return results
}

const VALID_SEVERITIES: Severity[] = ['critical', 'warning', 'info', 'passed']

function coerceFinding(input: unknown): Finding | null {
  if (!input || typeof input !== 'object') return null
  const o = input as Record<string, unknown>
  const severity = String(o.severity ?? '').toLowerCase() as Severity
  if (!VALID_SEVERITIES.includes(severity)) return null
  if (typeof o.skill !== 'string' || typeof o.title !== 'string' || typeof o.detail !== 'string') {
    return null
  }
  const finding: Finding = {
    skill: o.skill,
    severity,
    title: o.title,
    detail: o.detail,
  }
  if (typeof o.query === 'string') finding.query = o.query
  if (typeof o.recommendation === 'string') finding.recommendation = o.recommendation
  if (o.result !== undefined) finding.result = o.result
  return finding
}

export async function runClaudeAgentLoop(options: AgentLoopOptions): Promise<Finding[]> {
  const { tools, config, skills, onFinding } = options
  const client = new Anthropic()
  const model = config.model ?? 'claude-sonnet-4-20250514'

  // Build schema info
  let schemaInfo: string
  try {
    const tables = await tools.listTables()
    schemaInfo = `Tables: ${tables.join(', ')}`
  } catch {
    schemaInfo = 'Could not list tables.'
  }

  const systemPrompt = buildSystemPrompt(config.provider, schemaInfo, skills, config)

  const toolDefinitions: Anthropic.Messages.Tool[] = [
    {
      name: 'run_query',
      description: 'Execute a SQL query against the database',
      input_schema: {
        type: 'object' as const,
        properties: {
          sql: { type: 'string', description: 'The SQL query to execute' },
        },
        required: ['sql'],
      },
    },
    {
      name: 'list_tables',
      description: 'List all tables in the database',
      input_schema: {
        type: 'object' as const,
        properties: {},
      },
    },
    {
      name: 'describe_table',
      description: 'Get schema details for a specific table',
      input_schema: {
        type: 'object' as const,
        properties: {
          table_name: { type: 'string', description: 'The table name' },
        },
        required: ['table_name'],
      },
    },
    {
      name: 'report_findings',
      description:
        'Submit one or more structured findings discovered while executing a skill. Call this every time you complete a skill — do NOT embed findings in your text response.',
      input_schema: {
        type: 'object' as const,
        properties: {
          findings: {
            type: 'array',
            description: 'One or more findings produced by the current skill.',
            items: {
              type: 'object',
              properties: {
                skill: {
                  type: 'string',
                  description: 'Name of the skill that produced this finding.',
                },
                severity: {
                  type: 'string',
                  enum: ['critical', 'warning', 'info', 'passed'],
                },
                title: { type: 'string' },
                detail: { type: 'string' },
                query: {
                  type: 'string',
                  description: 'Optional SQL query that produced the finding.',
                },
                result: {
                  description: 'Optional raw result payload (any JSON value).',
                },
                recommendation: {
                  type: 'string',
                  description: 'Optional remediation suggestion.',
                },
              },
              required: ['skill', 'severity', 'title', 'detail'],
            },
          },
        },
        required: ['findings'],
      },
    },
  ]

  const messages: Anthropic.Messages.MessageParam[] = [
    {
      role: 'user',
      content:
        'Run all database health checks now. After each skill, call the `report_findings` tool with the findings for that skill. Do not include findings in your text response.',
    },
  ]

  let iterations = 0
  const maxIter = config.maxIterations ?? MAX_ITERATIONS
  const findings: Finding[] = []
  const skillsExecuted = new Set<string>()
  const expectedSkills = new Set(
    skills.filter((s) => s.supportedProviders.includes(config.provider)).map((s) => s.name),
  )

  while (iterations < maxIter) {
    iterations++

    const response = await client.messages.create({
      model,
      max_tokens: 4096,
      system: systemPrompt,
      tools: toolDefinitions,
      messages,
    })

    if (response.stop_reason === 'end_turn') {
      break
    }

    // Handle tool use
    const assistantContent = response.content
    messages.push({ role: 'assistant', content: assistantContent })

    const toolResults: Anthropic.Messages.ToolResultBlockParam[] = []

    for (const block of assistantContent) {
      if (block.type !== 'tool_use') continue

      let result: string
      try {
        switch (block.name) {
          case 'run_query': {
            const input = block.input as { sql: string }
            const queryResult = await tools.query(input.sql)
            result = JSON.stringify(queryResult)
            break
          }
          case 'list_tables': {
            const tables = await tools.listTables()
            result = JSON.stringify(tables)
            break
          }
          case 'describe_table': {
            const input = block.input as { table_name: string }
            const schema = await tools.describeSchema(input.table_name)
            result = JSON.stringify(schema)
            break
          }
          case 'report_findings': {
            const input = block.input as { findings?: unknown[] }
            const incoming = Array.isArray(input.findings) ? input.findings : []
            let accepted = 0
            for (const f of incoming) {
              const finding = coerceFinding(f)
              if (finding) {
                findings.push(finding)
                skillsExecuted.add(finding.skill)
                if (onFinding) onFinding(finding)
                accepted++
              }
            }
            result = JSON.stringify({ accepted, rejected: incoming.length - accepted })
            break
          }
          default:
            result = JSON.stringify({ error: `Unknown tool: ${block.name}` })
        }
      } catch (err) {
        result = JSON.stringify({
          error: err instanceof Error ? err.message : String(err),
        })
      }

      toolResults.push({
        type: 'tool_result',
        tool_use_id: block.id,
        content: result,
      })
    }

    if (toolResults.length > 0) {
      messages.push({ role: 'user', content: toolResults })
    }
  }

  // Per-skill execution enforcement: emit `failed` findings for skills the
  // agent never actually called report_findings for.
  for (const skillName of expectedSkills) {
    if (!skillsExecuted.has(skillName)) {
      const failure: Finding = {
        skill: skillName,
        severity: 'critical',
        title: `Skill not executed: ${skillName}`,
        detail: `The Claude agent did not produce any findings for skill "${skillName}" after ${iterations} iteration(s). The skill may have been skipped due to token limits, errors, or model behavior.`,
      }
      findings.push(failure)
      if (onFinding) onFinding(failure)
    }
  }

  return findings
}

export const __test = { coerceFinding, mapWithConcurrency }
