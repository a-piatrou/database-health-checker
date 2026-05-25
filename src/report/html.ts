import type { Finding, RunMeta } from '../types.js'

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function severityBadge(severity: string): string {
  const colors: Record<string, string> = {
    critical: '#e74c3c',
    warning: '#f39c12',
    info: '#3498db',
    passed: '#27ae60',
  }
  const color = colors[severity] ?? '#95a5a6'
  return `<span class="badge" style="background:${color}">${severity.toUpperCase()}</span>`
}

export function generateHTMLReport(findings: Finding[], meta: RunMeta): string {
  const sorted = sortFindings(findings)
  const summary = {
    total: findings.length,
    passed: findings.filter((f) => f.severity === 'passed').length,
    warnings: findings.filter((f) => f.severity === 'warning').length,
    critical: findings.filter((f) => f.severity === 'critical').length,
  }

  const duration =
    meta.duration < 1000 ? `${meta.duration}ms` : `${(meta.duration / 1000).toFixed(1)}s`

  const findingsHTML = sorted
    .map(
      (f) => `
    <div class="finding ${f.severity}">
      <div class="finding-header" onclick="this.parentElement.classList.toggle('open')">
        ${severityBadge(f.severity)}
        <span class="finding-title">${escapeHtml(f.title)}</span>
        <span class="finding-skill">${escapeHtml(f.skill)}</span>
      </div>
      <div class="finding-body">
        <p>${escapeHtml(f.detail)}</p>
        ${f.query ? `<div class="code-block"><strong>Query:</strong><pre>${escapeHtml(f.query)}</pre></div>` : ''}
        ${f.result !== undefined ? `<div class="code-block"><strong>Result:</strong><pre>${escapeHtml(JSON.stringify(f.result, null, 2))}</pre></div>` : ''}
        ${f.recommendation ? `<div class="recommendation"><strong>Recommendation:</strong><pre>${escapeHtml(f.recommendation)}</pre></div>` : ''}
      </div>
    </div>
  `,
    )
    .join('\n')

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>dbtest Report — ${escapeHtml(meta.provider)}</title>
<style>
  :root {
    --bg: #1a1b2e;
    --surface: #222440;
    --text: #e4e4e7;
    --text-muted: #9ca3af;
    --border: #374151;
  }
  @media (prefers-color-scheme: light) {
    :root {
      --bg: #f8f9fa;
      --surface: #ffffff;
      --text: #1f2937;
      --text-muted: #6b7280;
      --border: #e5e7eb;
    }
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.6;
    padding: 2rem;
  }
  .container { max-width: 960px; margin: 0 auto; }
  header {
    margin-bottom: 2rem;
    padding-bottom: 1rem;
    border-bottom: 1px solid var(--border);
  }
  header h1 { font-size: 1.5rem; margin-bottom: 0.5rem; }
  .meta { color: var(--text-muted); font-size: 0.875rem; }
  .tiles {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 1rem;
    margin-bottom: 2rem;
  }
  .tile {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 1.25rem;
    text-align: center;
  }
  .tile .number { font-size: 2rem; font-weight: 700; }
  .tile .label { font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); }
  .tile.critical .number { color: #e74c3c; }
  .tile.warning .number { color: #f39c12; }
  .tile.passed .number { color: #27ae60; }
  .badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 4px;
    color: white;
    font-size: 0.7rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .finding {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    margin-bottom: 0.75rem;
    overflow: hidden;
  }
  .finding-header {
    padding: 0.75rem 1rem;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  .finding-header:hover { opacity: 0.85; }
  .finding-title { font-weight: 500; flex: 1; }
  .finding-skill { font-size: 0.75rem; color: var(--text-muted); }
  .finding-body {
    display: none;
    padding: 0 1rem 1rem;
    border-top: 1px solid var(--border);
  }
  .finding.open .finding-body { display: block; padding-top: 1rem; }
  .finding-body p { margin-bottom: 0.75rem; }
  .code-block, .recommendation {
    background: var(--bg);
    border-radius: 4px;
    padding: 0.75rem;
    margin-top: 0.5rem;
    font-size: 0.85rem;
  }
  pre {
    white-space: pre-wrap;
    word-break: break-word;
    margin-top: 0.25rem;
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 0.8rem;
  }
  @media print {
    body { background: white; color: black; }
    .finding-body { display: block !important; }
    .finding-header { cursor: default; }
  }
</style>
</head>
<body>
<div class="container">
  <header>
    <h1>Database Health Check Report</h1>
    <div class="meta">
      Provider: <strong>${escapeHtml(meta.provider)}</strong> |
      Version: ${escapeHtml(meta.version)} |
      Duration: ${duration} |
      ${escapeHtml(meta.startedAt.toISOString())}
    </div>
  </header>

  <div class="tiles">
    <div class="tile"><div class="number">${summary.total}</div><div class="label">Total</div></div>
    <div class="tile passed"><div class="number">${summary.passed}</div><div class="label">Passed</div></div>
    <div class="tile warning"><div class="number">${summary.warnings}</div><div class="label">Warnings</div></div>
    <div class="tile critical"><div class="number">${summary.critical}</div><div class="label">Critical</div></div>
  </div>

  <div class="findings">
    ${findingsHTML}
  </div>
</div>
</body>
</html>`
}

function sortFindings(findings: Finding[]): Finding[] {
  const order: Record<string, number> = { critical: 0, warning: 1, info: 2, passed: 3 }
  return [...findings].sort((a, b) => (order[a.severity] ?? 4) - (order[b.severity] ?? 4))
}
