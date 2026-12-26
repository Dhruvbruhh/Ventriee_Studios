import { describe, expect, it } from 'vitest'
import { applyHeuristicRoles, classifyBrief, designFirst, foundationFirst, heuristicPlan, orderTasks, parsePlanAnswer, pickSpecialists, skillMenu } from '../src/main/orchestration/planner'

const roles = (plan: ReturnType<typeof heuristicPlan>) => plan.tasks.map((t) => t.role)

describe('classifyBrief', () => {
  it('recognises a portfolio website', () => {
    const p = classifyBrief('Build a beautiful interactive portfolio website with a responsive layout')
    expect(p.category).toBe('web')
    expect(p.visual).toBe(true)
  })

  it('recognises a python utility instead of forcing web work', () => {
    const p = classifyBrief('Write a standalone Python utility that converts CSV to JSON')
    expect(p.category).toBe('automation')
    expect(p.api).toBe(false)
  })

  it('recognises documents, research and games', () => {
    expect(classifyBrief('Write a whitepaper as a PDF').category).toBe('document')
    expect(classifyBrief('Research the competitor market for a study').category).toBe('research')
    expect(classifyBrief('Make a 3d browser game with shaders').category).toBe('game')
  })

  it('flags deployment and SEO only when asked', () => {
    const plain = classifyBrief('Build a landing page')
    expect(plain.deploy).toBe(false)
    expect(plain.seo).toBe(false)
    const full = classifyBrief('Build a site, add SEO and deploy to production')
    expect(full.deploy).toBe(true)
    expect(full.seo).toBe(true)
  })
})

describe('heuristicPlan', () => {
  it('gives a website the full build spine', () => {
    const plan = heuristicPlan('Build a marketing website with a contact form and SEO')
    expect(plan.source).toBe('heuristic')
    expect(roles(plan)).toEqual(
      expect.arrayContaining(['researcher', 'architect', 'designer', 'frontend', 'reviewer', 'qa'])
    )
    expect(plan.tasks.every((t) => t.acceptance.length > 10)).toBe(true)
  })

  it('never assigns a design system to a python utility', () => {
    const plan = heuristicPlan('Write a small python script that renames files')
    const r = roles(plan)
    expect(r).not.toContain('designer')
    expect(r).not.toContain('frontend')
    expect(r).toContain('reviewer')
  })

  it('skips deployment and SEO when the brief does not ask', () => {
    const plan = heuristicPlan('Build a website')
    expect(roles(plan)).not.toContain('deployment')
    expect(roles(plan)).not.toContain('seo')
    expect(plan.skipped.length).toBeGreaterThan(0)
  })

  it('keeps every dependency pointing at a real task', () => {
    const plan = heuristicPlan('Build a SaaS app with auth, billing and a deploy')
    const keys = new Set(plan.tasks.map((t) => t.key))
    for (const task of plan.tasks) {
      for (const dep of task.dependsOnKeys) expect(keys.has(dep)).toBe(true)
    }
    expect(new Set(plan.tasks.map((t) => t.key)).size).toBe(plan.tasks.length)
  })

  it('orders tasks so dependencies come first', () => {
    const plan = heuristicPlan('Build a website with an API and deploy it')
    const byKey = new Map(plan.tasks.map((t) => [t.key, t]))
    const ordered = orderTasks(plan.tasks)
    expect(ordered).toHaveLength(plan.tasks.length)
    const seen = new Set<string>()
    for (const task of ordered) {
      for (const dep of task.dependsOnKeys) expect(seen.has(dep)).toBe(true)
      seen.add(task.key)
      expect(byKey.has(task.key)).toBe(true)
    }
  })
})

describe('parsePlanAnswer', () => {
  it('reads a fenced JSON plan from a model answer', () => {
    const answer = `Here is the plan.
\`\`\`json
{ "summary": "Ship a portfolio", "tasks": [
  { "key": "a", "title": "Research", "description": "d", "acceptance": "a", "role": "researcher", "phase": "research", "dependsOnKeys": [] },
  { "key": "b", "title": "Build", "description": "d", "acceptance": "a", "role": "dev", "phase": "build", "dependsOnKeys": ["a"] }
] }
\`\`\``
    const plan = parsePlanAnswer(answer, ['researcher', 'frontend'])
    expect(plan?.tasks).toHaveLength(2)
    expect(plan?.tasks[1].role).toBe('frontend')
    // model keys are renumbered to t1..tN; dependencies must follow the rename
    expect(plan?.tasks[1].dependsOnKeys).toEqual([plan?.tasks[0].key])
  })

  it('returns null for prose with no plan', () => {
    expect(parsePlanAnswer('I would start by reading the brief.', ['frontend'])).toBeNull()
  })

  it('reads a plan with a missing closing bracket, but never half a plan', () => {
    const task = (key: string) => `{"key":"${key}","title":"Task ${key}","description":"a } in \\"text\\"","role":"frontend","covers":[1]}`
    // Seen live: the bracket after "requirements" was left out, so everything else sat inside "analysis".
    const missing = `{"analysis":{"requirements":["Sign-in"],"summary":"Beds","tasks":[${task('a')},${task('b')}],"ideSuggestions":[]}`
    expect(parsePlanAnswer(missing, ['frontend'])).toMatchObject({ summary: 'Beds', tasks: [{ title: 'Task a' }, { title: 'Task b' }] })
    expect(parsePlanAnswer(`{"tasks":[${task('a')},{"key":"b","title":"Task b","covers":[2]]}`, ['frontend'])?.tasks).toHaveLength(2)
    expect(parsePlanAnswer(`{"tasks":[${task('a')},${task('b')}`, ['frontend'])).toBeNull()
  })

  it('points out a task that was handed most of a long brief', () => {
    const plan = (covers: number[]) => parsePlanAnswer(JSON.stringify({
      analysis: { requirements: Array.from({ length: 12 }, (_, i) => `r${i}`) },
      tasks: [{ title: 'Everything', role: 'frontend', covers }, { title: 'Rest', role: 'frontend', covers: [11, 12] }]
    }), ['frontend'])
    expect(plan([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])?.crowded).toBe('Everything')
    expect(plan([1, 2, 3, 4, 5, 6])?.crowded).toBeUndefined()
  })

  it('drops dependencies on tasks that do not exist', () => {
    const answer = JSON.stringify({
      summary: 's',
      tasks: [{ key: 'a', title: 't', description: 'd', acceptance: 'x', role: 'frontend', phase: 'build', dependsOnKeys: ['ghost'] }]
    })
    const plan = parsePlanAnswer(answer, ['frontend'])
    expect(plan?.tasks[0].dependsOnKeys).toEqual([])
  })
})

describe('specialist skills', () => {
  it('keeps up to 3 string skill ids from the plan', () => {
    const answer = '{"tasks":[{"title":"SEO pass","role":"seo","skills":["marketing-seo-specialist",7,"a","b","c"]}]}'
    expect(parsePlanAnswer(answer, ['seo'])?.tasks[0].skills).toEqual(['marketing-seo-specialist', 'a', 'b'])
  })

  it('keeps installed ids, an explicit none, and nothing for an unusable answer', () => {
    const skills = (v: unknown) => parsePlanAnswer(JSON.stringify({ tasks: [{ title: 'A', role: 'seo', skills: v }] }), ['seo'], ['gsap', 'fonts'])?.tasks[0].skills
    expect(skills(['made-up', 'gsap', 'none'])).toEqual(['gsap'])
    expect(skills(['none'])).toEqual(['none'])
    expect(skills(['made-up'])).toBeUndefined()
    expect(skills([])).toBeUndefined()
  })

  it('gives the last task what the planner listed from the brief but gave to no task', () => {
    const plan = (requirements: unknown, ...covers: unknown[]) => parsePlanAnswer(JSON.stringify({ analysis: { requirements }, tasks: covers.map((c, i) => ({ title: `Task ${i}`, role: 'seo', covers: c })) }), ['seo'])?.uncovered
    expect(plan(['Bed board', 'Pharmacy', 'Lab', 7], [1], ['3', 9])).toEqual(['Pharmacy'])
    expect(plan(['Bed board', 'Pharmacy'], [1, 2])).toBeUndefined()
    expect(plan(['Bed board'], undefined)).toBeUndefined()
    expect(plan('all of it', [1])).toBeUndefined()
    const tasks = parsePlanAnswer('{"analysis":{"requirements":["Beds","Migration plan"]},"tasks":[{"title":"A","role":"seo","covers":[1]},{"title":"B","role":"seo","covers":[]}]}', ['seo'])!.tasks
    expect(tasks.map((t) => t.description.includes('- Migration plan'))).toEqual([false, true])
  })

  it('offers the planner skills that share no word with the brief, matching ones first', () => {
    const skills = [{ id: 'gsap', description: 'Tweens and timelines.' }, { id: 'fonts', description: 'Pick fonts for a website.' }]
    expect(skillMenu('Website where words fly in', skills).map((s) => s.id)).toEqual(['fonts', 'gsap'])
    expect(skillMenu('Website where words fly in', skills, 1).map((s) => s.id)).toEqual(['fonts'])
  })

  it('ranks installed skills by overlap with the brief', () => {
    const skills = [
      { id: 'marketing-seo-specialist', description: 'Technical SEO and organic search growth' },
      { id: 'engineering-frontend-developer', description: 'React frontend developer' },
      { id: 'sales-coach', description: 'Coaching reps' }
    ]
    const picked = pickSpecialists('Build a React landing page with strong SEO for organic search', skills)
    expect(picked.map((s) => s.id)).toEqual(['marketing-seo-specialist', 'engineering-frontend-developer'])
  })
})

describe('website pipeline', () => {
  it('puts database before backend and security before review', () => {
    const plan = heuristicPlan('Build a SaaS web app with login, a dashboard and an API backed by a database', true)
    const key = (k: string) => plan.tasks.find((t) => t.key === k)
    expect(key('backend')?.dependsOnKeys).toContain('database')
    expect(key('security')?.role).toBe('security')
    expect(key('review')?.dependsOnKeys).toContain('security')
  })

  it('leaves database and security out of a normal run', () => {
    const roles = heuristicPlan('Build a SaaS web app with login, a dashboard and an API backed by a database').tasks.map((t) => t.role)
    expect(roles).not.toContain('database')
    expect(roles).not.toContain('security')
  })
})

describe('small brief fallback', () => {
  it('gives a typo brief a 2-task plan with no qa/fixer/deploy', () => {
    const plan = heuristicPlan('Fix the typo in the homepage heading')
    expect(plan.source).toBe('heuristic')
    expect(plan.tasks.map((t) => t.role)).toEqual(['frontend', 'reviewer'])
    expect(plan.tasks).toHaveLength(2)
    expect(roles(plan)).not.toContain('qa')
    expect(roles(plan)).not.toContain('fixer')
    expect(roles(plan)).not.toContain('deployment')
  })

  it('gives a rename brief a small plan', () => {
    const plan = heuristicPlan('Rename the button to Send')
    expect(plan.tasks.length).toBeGreaterThanOrEqual(1)
    expect(plan.tasks.length).toBeLessThanOrEqual(3)
  })

  it.each(['Build a color picker app', 'Make me a colour palette tool'])('does not treat new work as a small edit: %s', (brief) => {
    expect(heuristicPlan(brief).tasks.length).toBeGreaterThan(3)
  })

  it('keeps the full spine for a large brief', () => {
    const plan = heuristicPlan('Build a complete marketing website with a contact form, blog and SEO')
    expect(plan.tasks.length).toBeGreaterThan(3)
    expect(roles(plan)).toContain('researcher')
  })
})

describe('applyHeuristicRoles', () => {
  const plan = heuristicPlan('Build a marketing website with SEO', true)

  it('keeps security and SEO when those roles are enabled', () => {
    const out = applyHeuristicRoles(plan, ['frontend', 'reviewer', 'security', 'seo', 'aeo', 'researcher', 'architect', 'designer', 'database', 'backend', 'integration', 'qa', 'fixer', 'deployment'])
    const r = out.tasks.map((t) => t.role)
    expect(r).toContain('security')
    expect(r).toContain('seo')
    expect(r).toContain('aeo')
  })

  it('drops security and SEO when the owner disabled those roles', () => {
    const out = applyHeuristicRoles(plan, ['frontend', 'reviewer', 'researcher', 'architect', 'designer', 'database', 'backend', 'integration', 'qa', 'fixer', 'deployment'])
    const r = out.tasks.map((t) => t.role)
    expect(r).not.toContain('security')
    expect(r).not.toContain('seo')
    expect(r).not.toContain('aeo')
    const keys = new Set(out.tasks.map((t) => t.key))
    expect(out.tasks.flatMap((t) => t.dependsOnKeys).filter((k) => !keys.has(k))).toEqual([])
    const started = (p: typeof plan) => p.tasks.filter((t) => !t.dependsOnKeys.length).map((t) => t.key)
    expect(started(out)).toEqual(started(plan))
  })

  it('gives AI-search work to the SEO agent when there is no separate one', () => {
    expect(applyHeuristicRoles(plan, ['assistant', 'seo']).tasks.find((t) => t.key === 'aeo')?.role).toBe('seo')
  })
})

describe('role fallback with a small team', () => {
  it('never hands an unknown role to the planner itself', async () => {
    const { normalizeRole } = await import('../src/main/orchestration/planner')
    expect(normalizeRole('frontend', ['orchestrator', 'assistant'])).toBe('assistant')
    expect(normalizeRole('qa engineer', ['orchestrator', 'assistant'])).toBe('assistant')
  })
})

describe('designFirst', () => {
  const task = (key: string, role: string, dependsOnKeys: string[] = []) => ({ key, title: key, description: '', acceptance: '', role, phase: 'build' as const, dependsOnKeys })
  const plan = (tasks: ReturnType<typeof task>[]) => ({ summary: '', tasks, source: 'model' as const, skipped: [] as string[], team: [] as Array<{ role: string; name: string; title: string; instructions: string; skills: string[]; tier: 'low'; writesCode: boolean }> })

  it('puts a designer in front of a website plan that has none', () => {
    const p = plan([task('base', 'foundation'), task('pages', 'frontend', ['base'])])
    expect(designFirst(p, 'website for my gym')).toBe(true)
    expect(p.tasks.map((t) => [t.role, t.dependsOnKeys])).toEqual([['designer', []], ['foundation', ['design-system']], ['frontend', ['base']]])
    expect(p.tasks[0]!.description).toContain('under 1,800 words')
    expect(p.team.map((m) => m.role)).toEqual(['designer'])
  })

  it('uses the designer the plan made, under the name the checks know', () => {
    const p = plan([task('base', 'foundation'), task('look', 'visual-design')])
    p.team.push({ role: 'visual-design', name: 'Vi', title: 'Visual designer', instructions: 'x', skills: [], tier: 'low', writesCode: true })
    expect(designFirst(p, 'website for my gym')).toBe(false)
    expect(p.tasks.map((t) => [t.role, t.dependsOnKeys])).toEqual([['foundation', ['look']], ['designer', []]])
    expect(p.team[0]!.role).toBe('designer')
  })

  it('adds nobody to work without a face', () => {
    expect(designFirst(plan([task('a', 'backend')]), 'a script to rename files')).toBe(false)
  })
})

describe('foundationFirst', () => {
  const task = (key: string, title: string, role: string, dependsOnKeys: string[] = []) => ({ key, title, description: '', acceptance: '', role, phase: 'build' as const, dependsOnKeys })
  const plan = (tasks: ReturnType<typeof task>[]) => ({ summary: '', tasks, source: 'model' as const, skipped: [] })

  it('makes the other coding tasks wait for the one that sets the project up', () => {
    const p = plan([task('t1', 'Contact API', 'api'), task('t2', 'Create the runnable foundation and page', 'web'), task('t3', 'Research rivals', 'research'), task('t4', 'Check it', 'web', ['t1', 't2'])])
    expect(foundationFirst(p, (role) => role !== 'research')?.key).toBe('t2')
    expect(p.tasks.map((t) => t.dependsOnKeys)).toEqual([['t2'], [], [], ['t1', 't2']])
  })

  it('leaves a plan with one coding start alone', () => {
    const p = plan([task('t1', 'Foundation', 'web'), task('t2', 'API', 'api', ['t1'])])
    expect(foundationFirst(p, () => true)).toBeNull()
  })
})
