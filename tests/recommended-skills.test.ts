import { describe, expect, it } from 'vitest'
import { RECOMMENDED_SKILLS } from '../src/shared/recommendedSkills'
import { vetCandidate } from '../src/main/extensions/skillsDiscovery'

describe('recommended skills', () => {
  it('every entry matches its ref', () => {
    for (const s of RECOMMENDED_SKILLS) {
      expect(`${s.owner}/${s.repo}@${s.skill}`).toBe(s.ref)
    }
  })

  it('every entry passes vetting', () => {
    for (const s of RECOMMENDED_SKILLS) {
      const vet = vetCandidate({ ref: s.ref, owner: s.owner, repo: s.repo, skill: s.skill, installs: 1000, url: '', query: '' })
      expect(vet.ok, `${s.ref}: ${vet.notes.join('; ')}`).toBe(true)
    }
  })

  it('refs are unique', () => {
    expect(new Set(RECOMMENDED_SKILLS.map((s) => s.ref)).size).toBe(RECOMMENDED_SKILLS.length)
  })
})
