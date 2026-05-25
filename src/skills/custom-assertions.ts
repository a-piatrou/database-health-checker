import type { DBTestConfig, Finding, MCPTools, SkillDefinition } from '../types.js'

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === null || b === null) return a === b

  // Handle comparison operators like { $gt: 0 } before type check
  if (a !== null && typeof a === 'object') {
    const aObj = a as Record<string, unknown>
    if ('$gt' in aObj) return Number(b) > Number(aObj.$gt)
    if ('$lt' in aObj) return Number(b) < Number(aObj.$lt)
    if ('$gte' in aObj) return Number(b) >= Number(aObj.$gte)
    if ('$lte' in aObj) return Number(b) <= Number(aObj.$lte)
  }

  if (typeof a !== typeof b) return false
  if (typeof a !== 'object') return String(a) === String(b)

  const aObj = a as Record<string, unknown>
  const bObj = b as Record<string, unknown>

  const aKeys = Object.keys(aObj)
  const bKeys = Object.keys(bObj)
  if (aKeys.length !== bKeys.length) return false
  return aKeys.every((key) => deepEqual(aObj[key], bObj[key]))
}

export const customAssertions: SkillDefinition = {
  name: 'custom-assertions',
  description: 'Runs user-defined SQL assertions from config',
  supportedProviders: ['postgres', 'mysql', 'mariadb', 'sqlite', 'mongodb', 'mssql'],

  async run(tools: MCPTools, config: DBTestConfig): Promise<Finding[]> {
    const findings: Finding[] = []
    const assertions = config.assertions ?? []

    if (assertions.length === 0) {
      findings.push({
        skill: 'custom-assertions',
        severity: 'info',
        title: 'No assertions configured',
        detail:
          'No custom assertions defined in config. Add an "assertions" array to your config file.',
      })
      return findings
    }

    for (const assertion of assertions) {
      try {
        const result = await tools.query(assertion.query)
        const expect = assertion.expect as Record<string, unknown>

        // Handle special "rowCount" expectation
        let matches: boolean
        if (expect && typeof expect === 'object' && 'rowCount' in expect) {
          matches = deepEqual(expect.rowCount, result.rowCount)
        } else if (result.rows.length > 0) {
          const firstRow = result.rows[0]
          matches = Object.entries(expect).every(([key, val]) => deepEqual(val, firstRow[key]))
        } else {
          matches = false
        }

        if (matches) {
          findings.push({
            skill: 'custom-assertions',
            severity: 'passed',
            title: `Assertion passed: ${assertion.name}`,
            detail: `Query returned expected result.`,
            query: assertion.query,
            result: result.rows[0],
          })
        } else {
          findings.push({
            skill: 'custom-assertions',
            severity: assertion.severity ?? 'critical',
            title: `Assertion failed: ${assertion.name}`,
            detail: `Expected ${JSON.stringify(assertion.expect)} but got ${JSON.stringify(result.rows[0] ?? { rowCount: result.rowCount })}`,
            query: assertion.query,
            result: result.rows[0] ?? { rowCount: result.rowCount },
            recommendation: `Investigate why "${assertion.name}" is failing and fix the underlying data issue.`,
          })
        }
      } catch (err) {
        findings.push({
          skill: 'custom-assertions',
          severity: 'critical',
          title: `Assertion error: ${assertion.name}`,
          detail: `Query execution failed: ${err instanceof Error ? err.message : String(err)}`,
          query: assertion.query,
        })
      }
    }

    return findings
  },
}
