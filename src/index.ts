import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Command } from 'commander'
import { runAgentLoop, runClaudeAgentLoop } from './agent/loop.js'
import { CLIConnectionError } from './cli/errors.js'
import { ConfigLoadError, loadConfig } from './config/loader.js'
import { connect } from './connection.js'
import { MCPConnectionError } from './mcp/errors.js'
import { generateHTMLReport } from './report/html.js'
import { generateJSONReport } from './report/json.js'
import { allSkills, getSkillsByName } from './skills/index.js'
import { createSnapshot } from './skills/schema-integrity.js'
import type { Finding, RunMeta } from './types.js'
import { maskConnectionString } from './utils/secrets.js'

function reportFilename(ext: string): string {
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  return `report_${ts}.${ext}`
}

const program = new Command()

program.name('dbtest').description('AI-powered database health check CLI').version('0.1.0')

program
  .command('run')
  .description('Run database health checks')
  .requiredOption('-c, --config <path>', 'Path to config file')
  .option('-s, --skills <list>', 'Comma-separated list of skills to run')
  .option('-f, --format <format>', 'Output format: html, json, or both')
  .option('--mode <mode>', 'Execution mode: direct or agent', 'direct')
  .option('--exit-on-critical', 'Exit with code 1 if critical findings exist')
  .action(
    async (opts: {
      config: string
      skills?: string
      format?: string
      mode?: string
      exitOnCritical?: boolean
    }) => {
      const config = await loadConfig(opts.config)
      const format = opts.format ?? config.output?.format ?? 'html'

      console.log(`Connecting to ${config.provider} via ${config.transport ?? 'cli'}...`)
      const connection = await connect(config.provider, config.connectionString, config.transport)

      try {
        const skillNames = opts.skills
          ? opts.skills.split(',').map((s) => s.trim())
          : (config.skills ?? allSkills.map((s) => s.name))

        const skills = getSkillsByName(skillNames)

        console.log(`Running ${skills.length} skill(s): ${skillNames.join(', ')}`)
        const startedAt = new Date()

        let findings: Finding[]

        if (opts.mode === 'agent') {
          findings = await runClaudeAgentLoop({
            tools: connection.tools,
            config,
            skills,
            onFinding: (finding) => {
              const icons = { critical: 'X', warning: '!', info: '.', passed: 'v' }
              console.log(`  ${icons[finding.severity]} [${finding.skill}] ${finding.title}`)
            },
          })
        } else {
          const results = await runAgentLoop({
            tools: connection.tools,
            config,
            skills,
            onSkillStart: (name, index, total) => {
              console.log(`[${index}/${total}] Running ${name}...`)
            },
            onFinding: (finding) => {
              const icons = { critical: 'X', warning: '!', info: '.', passed: 'v' }
              console.log(`  ${icons[finding.severity]} [${finding.skill}] ${finding.title}`)
            },
          })
          findings = results.flatMap((r) => r.findings)
        }

        const finishedAt = new Date()

        // Get DB stats for metadata
        let version = 'unknown'
        try {
          const stats = await connection.tools.stats()
          version = stats.version
        } catch {
          // Use unknown
        }

        const meta: RunMeta = {
          provider: config.provider,
          version,
          startedAt,
          finishedAt,
          duration: finishedAt.getTime() - startedAt.getTime(),
          skillsRun: skillNames,
          // Mask credentials so reports/logs do not leak secrets.
          config: { ...config, connectionString: maskConnectionString(config.connectionString) },
        }

        // Generate reports
        const outputDir = resolve(config.output?.dir ?? './reports')
        await mkdir(outputDir, { recursive: true })

        if (format === 'json' || format === 'both') {
          const jsonReport = generateJSONReport(findings, meta)
          const jsonPath = join(outputDir, reportFilename('json'))
          await writeFile(jsonPath, jsonReport, 'utf-8')
          console.log(`JSON report: ${jsonPath}`)
        }

        if (format === 'html' || format === 'both') {
          const htmlReport = generateHTMLReport(findings, meta)
          const htmlPath = join(outputDir, reportFilename('html'))
          await writeFile(htmlPath, htmlReport, 'utf-8')
          console.log(`HTML report: ${htmlPath}`)
        }

        // Summary
        const critical = findings.filter((f) => f.severity === 'critical').length
        const warnings = findings.filter((f) => f.severity === 'warning').length
        const passed = findings.filter((f) => f.severity === 'passed').length
        console.log(
          `\nDone: ${findings.length} findings (${critical} critical, ${warnings} warnings, ${passed} passed)`,
        )

        if (opts.exitOnCritical && critical > 0) {
          process.exit(1)
        }
      } finally {
        await connection.close()
      }
    },
  )

program
  .command('snapshot')
  .description('Create a schema baseline snapshot')
  .requiredOption('-c, --config <path>', 'Path to config file')
  .option('-o, --output <path>', 'Output path for snapshot', './baseline.json')
  .action(async (opts: { config: string; output: string }) => {
    const config = await loadConfig(opts.config)
    const connection = await connect(config.provider, config.connectionString, config.transport)
    try {
      console.log(`Creating schema snapshot for ${config.provider}...`)
      await createSnapshot(connection.tools, opts.output)
      console.log(`Snapshot saved: ${resolve(opts.output)}`)
    } finally {
      await connection.close()
    }
  })

program
  .command('diff')
  .description('Compare current schema against a baseline')
  .requiredOption('-c, --config <path>', 'Path to config file')
  .requiredOption('-b, --baseline <path>', 'Path to baseline snapshot')
  .action(async (opts: { config: string; baseline: string }) => {
    const config = await loadConfig(opts.config)
    config.baseline = opts.baseline

    const connection = await connect(config.provider, config.connectionString, config.transport)
    try {
      const skills = getSkillsByName(['schema-integrity'])
      const results = await runAgentLoop({
        tools: connection.tools,
        config,
        skills,
        onSkillStart: (name, index, total) => {
          console.log(`[${index}/${total}] Running ${name}...`)
        },
        onFinding: (finding) => {
          const icons = { critical: 'X', warning: '!', info: '.', passed: 'v' }
          console.log(`  ${icons[finding.severity]} ${finding.title}`)
        },
      })

      const findings = results.flatMap((r) => r.findings)
      const driftCount = findings.filter((f) => f.severity !== 'passed').length
      console.log(
        `\n${driftCount === 0 ? 'No schema drift detected.' : `${driftCount} difference(s) found.`}`,
      )
    } finally {
      await connection.close()
    }
  })

program.parseAsync().catch((err: unknown) => {
  if (err instanceof ConfigLoadError) {
    console.error(`Configuration error: ${err.message}`)
  } else if (err instanceof MCPConnectionError || err instanceof CLIConnectionError) {
    console.error(`Connection error: ${err.message}`)
  } else {
    console.error(`Fatal error: ${err instanceof Error ? err.message : String(err)}`)
  }
  process.exit(2)
})
