// Fixture: name and description metadata of 14 ECC capabilities (https://github.com/affaan-m/ECC @ 4adeee67, MIT).
import { describe, expect, it } from 'vitest'
import meta from './fixtures/ecc-metadata.json'
import { briefConcepts, conceptSkillScorer, normalizeBrief, offConcept } from '../src/main/capabilities/concepts'
import { searchCapabilities, selectForBrief } from '../src/main/capabilities/registry'
import { matchSkills } from '../src/main/skillMatch'
import type { Capability } from '../src/shared/capabilities'
import type { SkillRecord } from '../src/shared/types'

const caps: Capability[] = (meta as Array<[string, string, Capability['category'], Capability['securityClass'], string]>).map(([id, name, category, securityClass, description]) => ({
  id, name, category, description, securityClass,
  source: { id: 'ecc', url: 'https://github.com/affaan-m/ECC', commit: '4adeee6732a12d1540f49a4d50a38ce8c97f9a53', license: 'MIT', path: '' },
  version: '2.2.3', dependencies: [], runtimes: ['any-llm'], permissions: [], resources: { tokens: 100 }, modelNeeds: {},
  io: { input: '', output: '' }, interface: category === 'skill' ? 'skill-dir' : 'command', status: 'available', file: ''
}))

/** The brief from the 2026-12-14 dev-app run. */
const LOGIN = 'Add a login endpoint with email and password authentication to this Express API, hash passwords with bcrypt, write the tests first, and get a security review of the auth code before it is done.'
const EMAIL_SKILLS = ['email-ops', 'mailtrap-email-integration']

describe('brief meaning', () => {
  it('reads email/password as credentials, not mail', () => {
    expect(normalizeBrief('Login with email and password')).not.toMatch(/email/)
    expect(normalizeBrief('sign in with your email')).not.toMatch(/email/)
    const c = briefConcepts(LOGIN)
    expect([...c]).toEqual(expect.arrayContaining(['auth', 'security', 'testing', 'review']))
    expect(c.has('email')).toBe(false)
  })

  it('still sees a real email brief as email', () => {
    expect(briefConcepts('Send a welcome email to new users with Mailtrap').has('email')).toBe(true)
  })
})

describe('registry selection for the login brief', () => {
  const pick = selectForBrief(LOGIN, caps, [])

  it('picks security and testing skills, never email ones', () => {
    const names = pick.skills.map((c) => c.name)
    expect(names).toEqual(expect.arrayContaining(['security-review', 'tdd-workflow']))
    for (const e of EMAIL_SKILLS) expect(names).not.toContain(e)
    expect(pick.skillShortlist.map((c) => c.name)).not.toEqual(expect.arrayContaining(EMAIL_SKILLS))
  })

  it('drops other stacks and Claude Code config scanners', () => {
    const names = [...pick.skills, ...pick.skillShortlist].map((c) => c.name)
    expect(names).not.toContain('quarkus-security')
    expect(names).not.toContain('security-scan')
  })

  it('picks workflows that share the brief meaning, not loose word matches', () => {
    const names = pick.workflows.map((c) => c.name)
    expect(names.some((n) => ['test-coverage', 'code-review'].includes(n))).toBe(true)
    expect(names).not.toContain('multi-backend')
    expect(names).not.toContain('react-test')
    expect(names).not.toContain('security-scan')
  })

  it('never offers more than a handful', () => {
    expect(pick.skills.length).toBeLessThanOrEqual(4)
    expect(pick.workflows.length).toBeLessThanOrEqual(2)
  })

  it('an email brief gets the email skill back', () => {
    const names = searchCapabilities('Send transactional email receipts through Mailtrap', caps, { categories: ['skill'] }).map((c) => c.name)
    expect(names).toContain('mailtrap-email-integration')
    expect(names).not.toContain('security-review')
  })
})

describe('a strong match on one topic does not hide the other topics', () => {
  // The short wording from the 2026-12-15 dev-app run: security-review won and "tests first" got nothing.
  it('still offers the test-first skill when security-review is already installed', () => {
    // Word rarity decides the scores, so pad the fixture to ECC's size with how many of its 347 skills use each word.
    const used: Record<string, number> = { review: 94, testing: 59, security: 25, first: 24, coverage: 15, 'test-driven': 13, tdd: 13, authentication: 11, endpoint: 5, vulnerability: 2 }
    const filler = Array.from({ length: 330 }, (_, i) => ({
      ...caps.find((c) => c.name === 'backend-patterns')!, id: `x/skill/f${i}`, name: `filler-${i}`,
      // Spread the words out (one per entry where possible), as a passing mention late in the text.
      description: `Guidance for planning everyday project work, with ${Object.keys(used).filter((_, k) => { const start = Object.values(used).slice(0, k).reduce((n, v) => n + v, 0); return i >= start && i < start + Object.values(used)[k] }).join(' ') || 'notes'}`
    }))
    const pick = selectForBrief('Login endpoint with email/password auth, bcrypt, tests first, security review', [...caps, ...filler], ['security-review'])
    expect(pick.skills.map((c) => c.name)).toContain('tdd-workflow')
  })
})

describe('per-task skill matching uses the same meaning', () => {
  const rec = (c: Capability): SkillRecord => ({ id: c.name, name: c.name, description: c.description, path: '', enabled: true, version: '1', uses: 0, successes: 0, source: 'local', updatedAt: 0 })
  const skills = caps.filter((c) => c.category === 'skill').map(rec)

  it('login task: security and testing in, email out', () => {
    const picked = matchSkills({ task: LOGIN, skills, scorer: conceptSkillScorer }).picked.map((s) => s.name)
    expect(picked).toEqual(expect.arrayContaining(['security-review', 'tdd-workflow']))
    for (const e of EMAIL_SKILLS) expect(picked).not.toContain(e)
  })

  it('a skill off the brief concept scores 0', () => {
    const email = caps.find((c) => c.name === 'email-ops')!
    expect(offConcept(LOGIN, email)).toBe(true)
    expect(conceptSkillScorer.score(LOGIN, [email])[0]).toBe(0)
  })
})

describe('ordinary words do not pull in the catalogue', () => {
  const cap = (name: string, category: Capability['category'], description: string) => ({ id: `ecc/${category}/${name}`, name, category, description, status: 'available', securityClass: 'prompt-text' }) as Capability
  const caps = [cap('pytorch-build-resolver', 'agent', 'Fixes build errors in training code'), cap('ui-reviewer', 'agent', 'Reviews frontend pages and components'), cap('gan-build', 'workflow', 'Build a project in a loop')]
  it('"build a website" offers no build-error profile', () => {
    expect(selectForBrief('Build a hotel website with rooms pages', caps, []).profiles.map((c) => c.name)).toEqual(['ui-reviewer'])
  })
  it('a passing mention of a topic is not a match', () => {
    const tokenCard = cap('token-card', 'workflow', 'Render a token-usage stat card from local agent session logs and commit it to the repo.')
    const coverage = cap('test-coverage', 'workflow', 'Analyze coverage, identify gaps, and generate missing tests.')
    expect(selectForBrief('Write the test suite for the login endpoint', [tokenCard, coverage], []).workflows.map((c) => c.name)).toEqual(['test-coverage'])
  })
  it('a brief that names no concept gets nothing', () => {
    const pick = selectForBrief('Build a snake game', caps, [])
    expect([...pick.profiles, ...pick.skills, ...pick.workflows]).toEqual([])
  })
})
