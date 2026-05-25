import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { SkillDefinition } from '../types.js'

export type { SkillDefinition } from '../types.js'

// Static re-exports for direct import sites (kept for backwards compatibility).
export { customAssertions } from './custom-assertions.js'
export { fkViolations } from './fk-violations.js'
export { indexCoverage } from './index-coverage.js'
export { nullableAudit } from './nullable-audit.js'
export { schemaIntegrity } from './schema-integrity.js'
export { duplicateDetection } from './duplicate-detection.js'
export { fkCycles } from './fk-cycles.js'
export { typeFormatValidators } from './type-format-validators.js'
export { distributionDrift } from './distribution-drift.js'
export { cardinalityRegressions } from './cardinality-regressions.js'
export { tableStatistics } from './table-statistics.js'
export { slowQueryCandidates } from './slow-query-candidates.js'

import { customAssertions } from './custom-assertions.js'
import { fkViolations } from './fk-violations.js'
import { indexCoverage } from './index-coverage.js'
import { nullableAudit } from './nullable-audit.js'
import { schemaIntegrity } from './schema-integrity.js'
import { duplicateDetection } from './duplicate-detection.js'
import { fkCycles } from './fk-cycles.js'
import { typeFormatValidators } from './type-format-validators.js'
import { distributionDrift } from './distribution-drift.js'
import { cardinalityRegressions } from './cardinality-regressions.js'
import { tableStatistics } from './table-statistics.js'
import { slowQueryCandidates } from './slow-query-candidates.js'

/**
 * Built-in skills. Auto-discovery (see `loadAllSkills`) merges these with
 * any third-party `*.skill.ts` / `*.skill.js` files dropped into
 * `src/skills/`.
 */
const builtInSkills: SkillDefinition[] = [
  fkViolations,
  fkCycles,
  indexCoverage,
  nullableAudit,
  schemaIntegrity,
  customAssertions,
  duplicateDetection,
  typeFormatValidators,
  distributionDrift,
  cardinalityRegressions,
  tableStatistics,
  slowQueryCandidates,
]

function isSkill(value: unknown): value is SkillDefinition {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    typeof v.name === 'string' &&
    typeof v.description === 'string' &&
    Array.isArray(v.supportedProviders) &&
    typeof v.run === 'function'
  )
}

/**
 * Discovers third-party skill modules that follow the `*.skill.js` /
 * `*.skill.ts` naming convention next to the built-in skills, then merges
 * them with the built-in list.
 *
 * Plugin discovery is best-effort: individual import failures are ignored.
 * If the directory cannot be read at all (e.g. when running from a bundled
 * output), the built-in list is returned unchanged.
 */
export async function loadAllSkills(): Promise<SkillDefinition[]> {
  const seen = new Map<string, SkillDefinition>()
  for (const s of builtInSkills) seen.set(s.name, s)

  try {
    const here = dirname(fileURLToPath(import.meta.url))
    const files = readdirSync(here).filter((f) => /\.skill\.(js|ts)$/.test(f))
    for (const file of files) {
      try {
        const mod = (await import(pathToFileURL(join(here, file)).href)) as Record<string, unknown>
        for (const exported of Object.values(mod)) {
          if (isSkill(exported) && !seen.has(exported.name)) {
            seen.set(exported.name, exported)
          }
        }
      } catch {
        // Ignore individual plugin failures.
      }
    }
  } catch {
    // Directory not readable — return built-ins only.
  }

  return Array.from(seen.values())
}

/**
 * Synchronous accessor for the built-in skill list. Prefer `loadAllSkills`
 * if you want plugin-discovered skills as well.
 */
export const allSkills: SkillDefinition[] = builtInSkills

export function getSkillsByName(
  names: string[],
  pool: SkillDefinition[] = allSkills,
): SkillDefinition[] {
  return names.map((name) => {
    const skill = pool.find((s) => s.name === name)
    if (!skill) throw new Error(`Unknown skill: "${name}"`)
    return skill
  })
}
