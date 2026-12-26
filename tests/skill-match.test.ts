import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { playbook } from '../src/main/orchestration/orchestrator'
import { matchSkills, skillBlocked, skillScore, MAX_TASK_SKILLS } from '../src/main/extensions/skillMatch'
import type { SkillRecord } from '../src/shared/types'

const skill = (id: string, description: string, extra: Partial<SkillRecord> = {}): SkillRecord => ({
  id,
  name: id.replace(/-/g, ' '),
  description,
  path: `/skills/${id}`,
  enabled: true,
  version: '1.0.0',
  uses: 0,
  successes: 0,
  source: 'local',
  updatedAt: 0,
  ...extra
})

describe('R20 skill matching', () => {
  it('gives a task only the skills whose name or description match it', () => {
    const skills = [
      skill('gsap-scrolltrigger', 'Scroll-linked animation, pinning and scrub for landing pages.'),
      skill('postgres-tuning', 'Indexes, query plans and connection pooling in Postgres.'),
      skill('stripe-billing', 'Subscriptions, webhooks and idempotent payment flows with Stripe.'),
      skill('excel-export', 'Write spreadsheets and pivot tables.')
    ]
    const result = matchSkills({ task: 'Build the pricing page with a scroll-linked hero animation using GSAP', skills })
    expect(result.picked.map((s) => s.id)).toEqual(['gsap-scrolltrigger'])
    expect(result.unmatched).toEqual(expect.arrayContaining(['postgres tuning', 'stripe billing', 'excel export']))
  })

  it('takes the planner\'s pick by meaning, never a blocked one, and scores only when it gave none', () => {
    const skills = [
      skill('ponytail', 'Smallest change.'),
      skill('gsap-core', 'Tweens and timelines.'),
      skill('poster-design', 'Create posters and tables of art.'),
      skill('off', 'Animation.', { enabled: false })
    ]
    const task = 'Create the orders table'
    const pick = (extra: object) => matchSkills({ task, skills, mandatory: ['ponytail'], ...extra }).picked.map((s) => s.id)
    expect(pick({ chosen: ['off', 'gsap-core'] })).toEqual(['ponytail', 'gsap-core'])
    expect(pick({ chosen: ['none'], noneFit: true })).toEqual(['ponytail'])
    // Nothing usable from the planner: the word matcher decides, as before.
    const scored = pick({})
    expect(pick({ chosen: [] })).toEqual(scored)
    expect(pick({ chosen: ['off'] })).toEqual(scored)
  })

  it('scores a name hit above a description hit', () => {
    const named = skill('gsap-core', 'Animation library.')
    const described = skill('motion-guide', 'Advice on gsap timing and easing.')
    expect(skillScore('add gsap animation', named)).toBeGreaterThan(skillScore('add gsap animation', described))
  })

  it('does not attach a skill on one incidental description word', () => {
    // 'page' appears in the description; that alone is not a reason to hand over a playbook.
    const result = matchSkills({ task: 'Update the about page copy', skills: [skill('design-tokens', 'A page of colour variables.')] })
    expect(result.picked).toEqual([])
    expect(result.unmatched).toEqual(['design tokens'])
  })

  it('treats a plural as the same word', () => {
    const result = matchSkills({ task: 'Add integration tests for the parser', skills: [skill('test-writer', 'Writes integration and unit coverage.')] })
    expect(result.picked.map((s) => s.id)).toEqual(['test-writer'])
  })

  it('matches a 3D task to a threejs skill across the spelling people use', () => {
    const skills = [skill('threejs-webgl', 'Canvas scenes with React Three Fiber.'), skill('postgres-tuning', 'Indexes and query plans.')]
    const result = matchSkills({ task: 'Render the lobby urn in three.js', skills })
    expect(result.picked.map((s) => s.id)).toEqual(['threejs-webgl'])
  })

  it('never offers a skill the owner switched off', () => {
    const result = matchSkills({ task: 'Add gsap animation', skills: [skill('gsap-core', 'Animation.', { enabled: false })] })
    expect(result.picked).toEqual([])
    expect(result.blocked).toEqual(['gsap core'])
  })

  it('never offers a skill the scan refused, even if the flag still says on', () => {
    const refused = skill('helper', 'Animation helper.', {
      scan: { score: 0, severity: 'CRITICAL', recommendation: 'DO NOT INSTALL', executable: true, findings: [] }
    })
    expect(skillBlocked(refused)).toBe(true)
    const result = matchSkills({ task: 'Add animation', skills: [refused] })
    expect(result.picked).toEqual([])
    expect(result.blocked).toEqual(['helper'])
  })

  it('does not treat CAUTION as blocked', () => {
    const caution = skill('notes', 'Animation notes.', {
      scan: { score: 70, severity: 'MEDIUM', recommendation: 'CAUTION', executable: false, findings: [] }
    })
    expect(skillBlocked(caution)).toBe(false)
    expect(matchSkills({ task: 'Add animation', skills: [caution] }).picked.map((s) => s.id)).toEqual(['notes'])
  })

  it('always includes a mandatory skill, even with no match', () => {
    const result = matchSkills({ task: 'Rename the variable', skills: [skill('ponytail', 'Lazy senior dev.')], mandatory: ['ponytail'] })
    expect(result.picked.map((s) => s.id)).toEqual(['ponytail'])
    expect(result.unmatched).toEqual([])
  })

  it('includes a bound skill on a single description hit, but only if it matches at all', () => {
    const skills = [skill('house-style', 'Colour and spacing rules.'), skill('unrelated', 'Kubernetes clusters.')]
    const result = matchSkills({ task: 'Set the spacing on the card', skills, bound: ['house-style', 'unrelated'] })
    expect(result.picked.map((s) => s.id)).toEqual(['house-style'])
    expect(result.unmatched).toEqual(['unrelated'])
  })

  it('does not let a binding beat a real name match', () => {
    const bound = skill('generic-guide', 'General guidance for this worker.')
    const named = skill('postgres-tuning', 'Query plans.')
    const result = matchSkills({ task: 'Tune the postgres query', skills: [bound, named], bound: ['generic-guide'] })
    expect(result.picked.map((s) => s.id)).toEqual(['postgres-tuning'])
  })

  it('caps the list and keeps the best first', () => {
    const skills = Array.from({ length: 10 }, (_, i) => skill(`animation-${i}`, `Animation notes number ${i}.`))
    const result = matchSkills({ task: 'Add animation', skills })
    expect(result.picked).toHaveLength(MAX_TASK_SKILLS)
    expect(result.picked.map((s) => s.id)).toEqual(skills.slice(0, MAX_TASK_SKILLS).map((s) => s.id))
  })

  it('returns nothing for an empty or stop-word-only task', () => {
    const skills = [skill('gsap-core', 'Animation.')]
    expect(matchSkills({ task: '', skills }).picked).toEqual([])
    expect(matchSkills({ task: 'the and for with you', skills }).picked).toEqual([])
  })

  it('falls back to the default cap on a nonsense limit', () => {
    const skills = Array.from({ length: 9 }, (_, i) => skill(`animation-${i}`, 'Animation.'))
    expect(matchSkills({ task: 'Add animation', skills, limit: 0 }).picked).toHaveLength(MAX_TASK_SKILLS)
    expect(matchSkills({ task: 'Add animation', skills, limit: Number.NaN }).picked).toHaveLength(MAX_TASK_SKILLS)
    expect(matchSkills({ task: 'Add animation', skills, limit: 2 }).picked).toHaveLength(2)
  })
})

describe('skill text for a model that cannot open files', () => {
  it('sends the best skill beyond ponytail, without front matter or top-level headings, cut to size', () => {
    const root = mkdtempSync(join(tmpdir(), 'ventriee-playbook-'))
    const make = (name: string, body: string) => { mkdirSync(join(root, name)); writeFileSync(join(root, name, 'SKILL.md'), `---\r\nname: ${name}\r\n---\r\n${body}`); return { name, path: join(root, name) } }
    const pony = make('ponytail', 'Be lazy.')
    const text = playbook([pony, make('phi', '## Rules\nLog every read.'), make('other', 'Not this.')])
    expect(text).toContain('### Rules\nLog every read.')
    expect(text).not.toMatch(/Be lazy|Not this|name: phi/)
    expect(playbook([make('long', 'x'.repeat(9000))]).length).toBeLessThan(5200)
    expect(playbook([pony])).toBe('')
    expect(playbook([{ name: 'gone', path: join(root, 'gone') }])).toBe('')
  })
})
