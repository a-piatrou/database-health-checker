import { describe, expect, it } from 'vitest'
import { allSkills, getSkillsByName, loadAllSkills } from '../index.js'

describe('skills index', () => {
  it('exposes all built-in skills', () => {
    const names = allSkills.map((s) => s.name).sort()
    expect(names).toContain('fk-violations')
    expect(names).toContain('fk-cycles')
    expect(names).toContain('duplicate-detection')
    expect(names).toContain('type-format-validators')
    expect(names).toContain('distribution-drift')
    expect(names).toContain('cardinality-regressions')
    expect(names).toContain('table-statistics')
    expect(names).toContain('slow-query-candidates')
  })

  it('loadAllSkills returns at least built-in skills', async () => {
    const loaded = await loadAllSkills()
    expect(loaded.length).toBeGreaterThanOrEqual(allSkills.length)
  })

  it('getSkillsByName throws on unknown skill', () => {
    expect(() => getSkillsByName(['nope'])).toThrow(/Unknown skill/)
  })

  it('getSkillsByName returns matched skills', () => {
    const out = getSkillsByName(['fk-violations', 'fk-cycles'])
    expect(out.map((s) => s.name)).toEqual(['fk-violations', 'fk-cycles'])
  })
})
