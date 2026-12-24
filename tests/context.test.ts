import { describe, expect, it } from 'vitest'
import { DEFAULT_CONTEXT_BUDGET, compileContext, contextLine } from '../src/main/orchestration/context'
import { estimateTokens } from '../src/main/orchestration/promptImprove'
import type { MemoryDoc } from '../src/shared/types'

function doc(path: string, body: string, extra: Partial<MemoryDoc> = {}): MemoryDoc {
  return {
    id: path,
    scope: 'project',
    projectId: 'prj_1',
    agentId: null,
    path,
    title: path,
    body,
    tags: [],
    pinned: false,
    confidence: 0.9,
    source: 'test',
    evidence: 'test',
    updatedAt: Date.now(),
    ...extra
  }
}

const TASK = 'Build the booking form\nSave bookings to the database.\nThe form persists a booking and rejects a bad date.'

describe('context compiler', () => {
  it('assembles task, decisions, memory, skills and code in that order', () => {
    const pkg = compileContext({
      task: TASK,
      memory: [
        doc('projects/prj_1/decisions.md', '# Decisions\n\n- Postgres, not Mongo.'),
        doc('projects/prj_1/overview.md', 'A boutique hotel booking site.')
      ],
      skills: [{ name: 'Forms', description: 'Accessible form patterns.', path: 'skills/forms/SKILL.md' }],
      code: [{ path: 'src/db.ts', score: 4.2, text: 'export const db = connect()' }],
      budget: 4000
    })

    expect(pkg.text.indexOf('Decisions already made')).toBeLessThan(pkg.text.indexOf('Project memory'))
    expect(pkg.text.indexOf('Project memory')).toBeLessThan(pkg.text.indexOf('Relevant code in the workspace'))
    expect(pkg.text).toContain('Postgres, not Mongo.')
    expect(pkg.text).toContain('A boutique hotel booking site.')
    expect(pkg.text).toContain('export const db = connect()')
    expect(pkg.skills.map((s) => s.name)).toEqual(['Forms'])
    expect(pkg.tokens).toBeLessThanOrEqual(4000)
    expect(pkg.overBudget).toBe(false)
    expect(pkg.dropped).toEqual([])
  })

  it('never trims the task, and stops adding context when the task alone is too big', () => {
    const huge = 'word '.repeat(20_000)
    const pkg = compileContext({
      task: huge,
      memory: [doc('projects/prj_1/overview.md', 'owner memory that must not appear')],
      code: [{ path: 'src/a.ts', score: 1, text: 'const a = 1' }],
      budget: 500
    })
    expect(pkg.overBudget).toBe(true)
    expect(pkg.text).toBe('')
    expect(pkg.skills).toEqual([])
    expect(pkg.dropped).toContain('projects/prj_1/overview.md')
    expect(pkg.dropped).toContain('src/a.ts')
    expect(contextLine(pkg)).toMatch(/over budget/i)
  })

  it('keeps the package inside the budget when everything fits only in part', () => {
    const pkg = compileContext({
      task: TASK,
      memory: [
        doc('projects/prj_1/decisions.md', `# Decisions\n\n${'  - a settled decision line\n'.repeat(300)}`),
        doc('projects/prj_1/overview.md', 'short note that should survive')
      ],
      code: [{ path: 'src/big.ts', score: 3, text: 'const line = 1\n'.repeat(400) }],
      budget: 800
    })
    expect(pkg.tokens).toBeLessThanOrEqual(800)
    expect(pkg.text).toContain('Decisions already made')
    // The first block was cut, and it says so rather than pretending to be whole.
    expect(pkg.text).toContain('trimmed to fit the context budget')
  })

  it('drops what does not fit by name and says so in the log line', () => {
    // The task leaves 25 tokens: too little for any block to be worth a partial cut.
    const pkg = compileContext({
      task: 'word '.repeat(140),
      memory: [doc('projects/prj_1/overview.md', 'y '.repeat(4000))],
      budget: 200
    })
    expect(pkg.dropped).toContain('projects/prj_1/overview.md')
    expect(pkg.text).toBe('')
    expect(contextLine(pkg)).toContain('left out for budget')
  })

  it('treats a missing, zero or nonsense budget as the default, never as no cap', () => {
    for (const budget of [undefined, 0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      const pkg = compileContext({ task: TASK, budget: budget as number | undefined })
      expect(pkg.budget).toBe(DEFAULT_CONTEXT_BUDGET)
    }
  })

  it('counts every section so the log can explain the package', () => {
    const pkg = compileContext({
      task: TASK,
      memory: [doc('projects/prj_1/overview.md', 'A hotel site.')],
      skills: [{ name: 'Forms', description: 'Accessible forms.', path: 'skills/forms/SKILL.md' }],
      code: [{ path: 'src/db.ts', score: 2, text: 'export const db = 1' }],
      budget: 4000
    })
    expect(pkg.sections.task).toBe(estimateTokens(TASK))
    expect(pkg.sections.decisions).toBe(0)
    expect(pkg.sections.memory).toBeGreaterThan(0)
    expect(pkg.sections.skills).toBeGreaterThan(0)
    expect(pkg.sections.code).toBeGreaterThan(0)
    expect(pkg.tokens).toBe(Object.values(pkg.sections).reduce((a, b) => a + b, 0))
  })

  it('returns an empty package when there is nothing to retrieve', () => {
    const pkg = compileContext({ task: TASK })
    expect(pkg.text).toBe('')
    expect(pkg.skills).toEqual([])
    expect(pkg.dropped).toEqual([])
    expect(pkg.sections.task).toBeGreaterThan(0)
  })
})

it('keeps the matched skills even when memory alone would fill the budget', () => {
  const pkg = compileContext({
    task: 'Build the fly-by',
    budget: 600,
    memory: [doc('projects/prj_1/notes.md', 'a remembered note about the gym\n'.repeat(400))],
    skills: ['design-taste-frontend', 'threejs-webgl', 'gsap-scrolltrigger'].map((name) => ({ name, description: `${name} guidance for this kind of work. `.repeat(8), path: `.agents/skills/${name}/SKILL.md` }))
  })
  expect(pkg.skills.map((s) => s.name)).toEqual(['design-taste-frontend', 'threejs-webgl', 'gsap-scrolltrigger'])
  expect(pkg.tokens).toBeLessThanOrEqual(600)
})

it('keeps room for code when a long memory would fill the budget', () => {
  const pkg = compileContext({
    task: 'Fix the landing page header.',
    memory: [doc('projects/prj_1/overview.md', Array.from({ length: 400 }, (_, i) => `- note ${i} about an older run`).join('\n'))],
    code: [{ path: 'src/pages/Landing.tsx', score: 5, text: Array.from({ length: 40 }, (_, i) => `const line${i} = ${i}`).join('\n') + '\nexport default function Landing() { return null }' }],
    budget: 1500
  })
  // The whole file fits, not a trimmed head of it.
  expect(pkg.text).toContain('export default function Landing()')
  expect(pkg.sections.code).toBeGreaterThan(150)
})
