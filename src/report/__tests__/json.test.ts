import { describe, expect, it } from 'vitest'
import type { Finding, RunMeta } from '../../types.js'
import { generateJSONReport } from '../json.js'

const mockFindings: Finding[] = [
  {
    skill: 'fk-violations',
    severity: 'critical',
    title: 'FK violation found',
    detail: '5 orphaned rows',
    query: 'SELECT ...',
    recommendation: 'DELETE ...',
  },
  {
    skill: 'index-coverage',
    severity: 'passed',
    title: 'Indexes OK',
    detail: 'All tables have indexes',
  },
  {
    skill: 'nullable-audit',
    severity: 'info',
    title: 'NOT NULL candidate',
    detail: 'Column x has 0 nulls',
  },
  {
    skill: 'custom-assertions',
    severity: 'warning',
    title: 'Assertion warning',
    detail: 'Check returned unexpected result',
  },
]

const mockMeta: RunMeta = {
  provider: 'postgres',
  version: 'PostgreSQL 15.4',
  startedAt: new Date('2024-01-01T10:00:00Z'),
  finishedAt: new Date('2024-01-01T10:00:05Z'),
  duration: 5000,
  skillsRun: ['fk-violations', 'index-coverage', 'nullable-audit', 'custom-assertions'],
  config: {
    provider: 'postgres',
    connectionString: 'postgresql://localhost/test',
  },
}

describe('generateJSONReport', () => {
  it('should generate valid JSON', () => {
    const result = generateJSONReport(mockFindings, mockMeta)
    expect(() => JSON.parse(result)).not.toThrow()
  })

  it('should include correct summary counts', () => {
    const result = JSON.parse(generateJSONReport(mockFindings, mockMeta))
    expect(result.summary.total).toBe(4)
    expect(result.summary.critical).toBe(1)
    expect(result.summary.warnings).toBe(1)
    expect(result.summary.info).toBe(1)
    expect(result.summary.passed).toBe(1)
  })

  it('should sort findings by severity', () => {
    const result = JSON.parse(generateJSONReport(mockFindings, mockMeta))
    const severities = result.findings.map((f: Finding) => f.severity)
    expect(severities).toEqual(['critical', 'warning', 'info', 'passed'])
  })

  it('should include meta information', () => {
    const result = JSON.parse(generateJSONReport(mockFindings, mockMeta))
    expect(result.meta.provider).toBe('postgres')
    expect(result.meta.version).toBe('PostgreSQL 15.4')
    expect(result.meta.durationMs).toBe(5000)
    expect(result.meta.skillsRun).toHaveLength(4)
  })
})
