import { describe, expect, it } from 'vitest'
import type { Finding, RunMeta } from '../../types.js'
import { generateHTMLReport } from '../html.js'

const mockFindings: Finding[] = [
  {
    skill: 'fk-violations',
    severity: 'critical',
    title: 'FK violation found',
    detail: '5 orphaned rows',
    query: 'SELECT COUNT(*) FROM orders',
    recommendation: 'DELETE FROM orders WHERE ...',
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

describe('generateHTMLReport', () => {
  it('should generate valid HTML', () => {
    const html = generateHTMLReport(mockFindings, mockMeta)
    expect(html).toContain('<!DOCTYPE html>')
    expect(html).toContain('<html')
    expect(html).toContain('</html>')
  })

  it('should contain all severity badges', () => {
    const html = generateHTMLReport(mockFindings, mockMeta)
    expect(html).toContain('CRITICAL')
    expect(html).toContain('WARNING')
    expect(html).toContain('INFO')
    expect(html).toContain('PASSED')
  })

  it('should sort findings by severity (critical first)', () => {
    const html = generateHTMLReport(mockFindings, mockMeta)
    const criticalPos = html.indexOf('FK violation found')
    const warningPos = html.indexOf('Assertion warning')
    const infoPos = html.indexOf('NOT NULL candidate')
    const passedPos = html.indexOf('Indexes OK')

    expect(criticalPos).toBeLessThan(warningPos)
    expect(warningPos).toBeLessThan(infoPos)
    expect(infoPos).toBeLessThan(passedPos)
  })

  it('should escape HTML special characters', () => {
    const xssFinding: Finding = {
      skill: 'test',
      severity: 'warning',
      title: '<script>alert("xss")</script>',
      detail: 'Test & "special" <chars>',
    }

    const html = generateHTMLReport([xssFinding], mockMeta)
    expect(html).not.toContain('<script>alert')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('&amp;')
    expect(html).toContain('&quot;special&quot;')
  })

  it('should contain meta information', () => {
    const html = generateHTMLReport(mockFindings, mockMeta)
    expect(html).toContain('postgres')
    expect(html).toContain('PostgreSQL 15.4')
    expect(html).toContain('5.0s')
  })

  it('should have no external CDN references', () => {
    const html = generateHTMLReport(mockFindings, mockMeta)
    expect(html).not.toMatch(/https?:\/\/cdn/)
    expect(html).not.toMatch(/https?:\/\/unpkg/)
    expect(html).not.toMatch(/https?:\/\/cdnjs/)
    expect(html).not.toContain('<link rel="stylesheet" href="http')
    expect(html).not.toContain('<script src="http')
  })

  it('should include summary tiles with correct counts', () => {
    const html = generateHTMLReport(mockFindings, mockMeta)
    // 4 total, 1 passed, 1 warning, 1 critical
    expect(html).toContain('>4</div>')
    expect(html).toContain('>1</div>')
  })

  it('should include query and recommendation when present', () => {
    const html = generateHTMLReport(mockFindings, mockMeta)
    expect(html).toContain('SELECT COUNT(*) FROM orders')
    expect(html).toContain('DELETE FROM orders WHERE ...')
  })
})
