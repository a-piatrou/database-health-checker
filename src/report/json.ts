import type { Finding, RunMeta } from '../types.js'

interface JSONReport {
  meta: {
    provider: string
    version: string
    startedAt: string
    finishedAt: string
    durationMs: number
    skillsRun: string[]
  }
  summary: {
    total: number
    passed: number
    warnings: number
    critical: number
    info: number
  }
  findings: Finding[]
}

export function generateJSONReport(findings: Finding[], meta: RunMeta): string {
  const summary = {
    total: findings.length,
    passed: findings.filter((f) => f.severity === 'passed').length,
    warnings: findings.filter((f) => f.severity === 'warning').length,
    critical: findings.filter((f) => f.severity === 'critical').length,
    info: findings.filter((f) => f.severity === 'info').length,
  }

  const report: JSONReport = {
    meta: {
      provider: meta.provider,
      version: meta.version,
      startedAt: meta.startedAt.toISOString(),
      finishedAt: meta.finishedAt.toISOString(),
      durationMs: meta.duration,
      skillsRun: meta.skillsRun,
    },
    summary,
    findings: sortFindings(findings),
  }

  return JSON.stringify(report, null, 2)
}

function sortFindings(findings: Finding[]): Finding[] {
  const order: Record<string, number> = { critical: 0, warning: 1, info: 2, passed: 3 }
  return [...findings].sort((a, b) => (order[a.severity] ?? 4) - (order[b.severity] ?? 4))
}
