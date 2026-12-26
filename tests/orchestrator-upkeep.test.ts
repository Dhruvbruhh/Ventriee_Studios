import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { git } from './fixtures/git'

let steps = ''
const answers: string[] = []
const asked: string[] = []
const seen: Array<{ engine: string; maxSteps?: number; prompt: string }> = []
vi.mock('../src/main/engines/engines', () => ({
  isCliEngine: () => true,
  modelFor: () => 'test-model',
  connectorEnv: () => ({}),
  detectProviders: async () => [],
  runEngine: async (opts: { cwd: string; engine: string; maxSteps?: number; prompt: string; writes?: boolean }) => {
    if (answers.length) { asked.push(opts.prompt); return { ok: true, text: answers.shift(), inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake' } }
    if (opts.writes) { seen.push(opts); writeFileSync(join(opts.cwd, 'page.html'), '<h1>Bed board</h1>\n')
      if (steps) { mkdirSync(join(opts.cwd, '.ventriee/scratch'), { recursive: true }); writeFileSync(join(opts.cwd, '.ventriee/scratch/browser.txt'), steps) } }
    return { ok: true, text: 'Wrote page.html and verified it by reading it back.', inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake' }
  }
}))
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import { WorktreeService } from '../src/main/orchestration/worktrees'
import { SECTIONS } from '../src/main/orchestration/brief'
import type { Agent, Job, ModelOption, Task } from '../src/shared/types'
import { withSquad } from './fixtures/squad'

async function runOne(attempts: number, opened: string | null) {
  const data = mkdtempSync(join(tmpdir(), 'ventriee-orchup-')), root = mkdtempSync(join(tmpdir(), 'ventriee-orchuproot-'))
  writeFileSync(join(root, 'readme.txt'), 'hi\n')
  git(root, 'init', '--quiet'); git(root, 'config', 'core.autocrlf', 'false'); git(root, 'add', '-A'); git(root, 'commit', '--quiet', '-m', 'init')
  const store = withSquad(new Store(join(data, 'ventriee.db')))
  const looked: string[] = [], folders: string[] = [], close = vi.fn(async () => undefined)
  const codex: ModelOption = { provider: 'cli-codex', providerLabel: 'Codex', model: '', free: null, configured: true }
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, data), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {},
    models: () => [codex], providerConfigs: () => [], worktrees: new WorktreeService(data),
    openForReview: async (folder) => { folders.push(folder); return opened === 'crash' ? { crash: '"npm run start" stopped by itself: no such table' } : opened ? { url: opened, close } : '"npm run start" stopped by itself' },
    browser: {
      run: async (script) => { looked.push(script); return { ok: true, results: [{ ok: true, output: 'Bed board with every ward and bed' }] } },
      logs: () => ({ console: [], url: '' })
    }
  })
  const project = store.createProject({ name: 'P', path: root, description: '' })
  const o = orchestrator as unknown as { hire: (p: unknown, role: string, roster: Agent[]) => Agent; runQueue: (job: Job, p: unknown) => Promise<string> }
  const agent = o.hire(project, 'frontend', [])
  store.insertTask({ id: 'tsk_1', projectId: project.id, parentId: null, title: 'Bed board', description: 'd', acceptance: 'a', role: 'frontend', agentId: agent.id, status: 'ready', dependsOn: [], output: '', review: '',
    attempts, phase: 'build', engine: null, model: null, endpoint: null, routedBy: null, createdAt: Date.now(), updatedAt: Date.now() } as Task)
  const job: Job = { id: 'job_1', projectId: project.id, instruction: 'x', status: 'running', planSource: 'heuristic', createdAt: Date.now(), updatedAt: Date.now(), error: null }
  store.insertJob(job)
  seen.length = 0
  const review = vi.spyOn(orchestrator as unknown as { reviewTask: (...a: unknown[]) => Promise<void> }, 'reviewTask')
  await o.runQueue(job, project)
  return { evidence: (review.mock.calls[0]?.[3] as { summary: string } | undefined)?.summary, store, project, root, data, looked, folders, close, log: store.events(project.id, 300).map((e) => e.message).join('\n') }
}

describe('planning', () => {
  const plan = (...covers: number[][]) => JSON.stringify({ analysis: { requirements: Array.from({ length: 12 }, (_, i) => `r${i}`) }, tasks: covers.map((c, i) => ({ title: `Task ${i + 1}`, role: 'frontend', covers: c })) })
  const all = Array.from({ length: 12 }, (_, i) => i + 1)
  async function planned(...given: string[]) {
    answers.splice(0, answers.length, ...given); asked.length = 0
    const data = mkdtempSync(join(tmpdir(), 'ventriee-plan-'))
    const store = withSquad(new Store(join(data, 'ventriee.db')))
    const orchestrator = new Orchestrator({ store, memory: new MemoryService(store, data), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {}, models: () => [], providerConfigs: () => [] })
    const project = store.createProject({ name: 'P', path: data, description: '' })
    const o = orchestrator as unknown as { planners: unknown; hire: (p: unknown, role: string, roster: Agent[]) => Agent; makePlan: (p: unknown, brief: string, roster: Agent[]) => Promise<{ source: string; tasks: unknown[] }> }
    o.planners = async () => [{ engine: 'cli-codex', model: '', endpoint: '' }]
    const result = await o.makePlan(project, 'Build a hospital system', [o.hire(project, 'orchestrator', [])])
    answers.length = 0
    return { result, notes: store.messages(project.id).map((m) => m.content).join('\n') }
  }

  it('asks once more when the answer cannot be read or one task gets everything', async () => {
    const broken = await planned('{"tasks":[{"title":"x"', plan([1], [2]))
    expect(broken.result).toMatchObject({ source: 'model', tasks: [{}, {}] })
    expect(asked[1]).toContain('could not be read as JSON')
    const split = await planned(plan(all), plan([1, 2], [3], [4]))
    expect(split.result.tasks).toHaveLength(3)
    expect(asked[1]).toContain('"Task 1" covers most of the brief')
  })

  it('keeps the first plan when the second is worse, and says so when only a generic plan is left', async () => {
    expect((await planned(plan(all, [1]), 'sorry')).result).toMatchObject({ source: 'model', tasks: [{}, {}] })
    const none = await planned('sorry', 'sorry')
    expect(asked).toHaveLength(2)
    expect(none.result.source).toBe('heuristic')
    expect(none.notes).toContain('generic plan')
  })
})

describe('project docs before a big build', { timeout: 60_000 }, () => {
  const spec = SECTIONS.map((s) => `## ${s}\n\n${s} settled here.`).join('\n\n')
  async function documented(tasks: number, brief: string, ...given: string[]) {
    const data = mkdtempSync(join(tmpdir(), 'ventriee-docs-')), root = mkdtempSync(join(tmpdir(), 'ventriee-docsroot-'))
    writeFileSync(join(root, 'readme.txt'), 'hi\n')
    git(root, 'init', '--quiet'); git(root, 'add', '-A'); git(root, 'commit', '--quiet', '-m', 'init')
    const store = withSquad(new Store(join(data, 'ventriee.db'))), worktrees = new WorktreeService(data)
    const orchestrator = new Orchestrator({ store, memory: new MemoryService(store, data), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {}, models: () => [], providerConfigs: () => [], worktrees })
    const project = store.createProject({ name: 'Hospital', path: root, description: '' })
    const o = orchestrator as unknown as { planners: unknown; hire: (p: unknown, role: string, roster: Agent[]) => Agent; documentBuild: (p: unknown, brief: string, plan: unknown, roster: Agent[]) => Promise<void> }
    o.planners = async () => [{ engine: 'cli-codex', model: '', endpoint: '' }, { engine: 'cli-claude', model: '', endpoint: '' }]
    answers.splice(0, answers.length, ...given); asked.length = 0
    const plan = { source: 'model', summary: 'One platform', skipped: [], tasks: Array.from({ length: tasks }, (_, i) => ({ key: `t${i + 1}`, title: `Part ${i + 1}`, description: `builds /api/part${i + 1}`, acceptance: 'a', role: 'frontend', phase: 'build', dependsOnKeys: i ? ['t1'] : [] })) }
    await o.documentBuild(project, brief, plan, [o.hire(project, 'orchestrator', [])])
    const left = answers.splice(0).length
    return { root, data, worktrees, left, calls: [...asked], log: store.events(project.id, 50).map((e) => e.message).join('\n') }
  }

  const plain = 'A plain sales brief for a hospital'

  it('turns a plain brief into committed docs that each task copy has', async () => {
    const run = await documented(4, plain, spec)
    expect(run.calls[0]).toContain('builds /api/part2')
    expect(run.log).toContain('Wrote 14 project docs')
    expect(git(run.root, 'status', '--porcelain')).toBe('')
    // Uncommitted docs used to switch separate copies off for the whole run.
    expect(await run.worktrees.unavailable(run.root)).toBeNull()
    const copy = await run.worktrees.create('p', run.root, 'tsk_1')
    expect(readFileSync(join(copy.path, 'docs/07-Database-ERD.md'), 'utf8')).toContain('Database Requirements settled here')
    expect(existsSync(join(copy.path, 'AGENTS.md'))).toBe(true)
  })

  it('asks the next planner when the first answer is no use, and goes on without docs when none is', async () => {
    expect((await documented(4, plain, 'sorry', spec)).log).toContain('Wrote 14 project docs')
    const none = await documented(4, plain, 'sorry', 'sorry')
    expect(none.log).toContain('No project docs from cli-claude: too few sections were answered')
    expect(existsSync(join(none.root, 'docs'))).toBe(false)
  })

  it('costs a small build nothing', async () => {
    const run = await documented(3, plain, spec)
    expect(run.calls).toEqual([])
    expect(run.left).toBe(1)
  })

  it('needs no model for a brief already written in sections', async () => {
    const run = await documented(4, spec, 'not asked')
    expect(run.calls).toEqual([])
    expect(run.log).toContain('Wrote 14 project docs')
  })
})

describe('a build run', { timeout: 60_000 }, () => {
  it("looks at the task's own copy of the app and closes it afterwards", async () => {
    const run = await runOne(0, 'http://127.0.0.1:45999')
    expect(run.folders[0]!.startsWith(run.data)).toBe(true)
    expect(run.looked.join('\n')).toContain('goto http://127.0.0.1:45999')
    expect(run.log).toContain('Visual QA: Rendered at desktop')
    // A reviewer in a read-only sandbox cannot build the project, so it must be told the result.
    expect(run.evidence).toContain('Project checks: ')
    expect(run.close).toHaveBeenCalledTimes(1)
    expect(run.store.task('tsk_1')?.status).toBe('done')
    expect(seen[0]?.maxSteps).toBeUndefined()
  })

  it('runs the sign-in steps a terminal agent left, on its own copy and before the look', async () => {
    steps = 'goto /\ntype #email => nurse@hospital.test\nclick button\nabsent Asha Rao'
    const run = await runOne(0, 'http://127.0.0.1:45999')
    steps = ''
    expect(seen[0]!.prompt).toContain('.ventriee/scratch/browser.txt')
    expect(run.looked[0]).toBe('goto http://127.0.0.1:45999/\ntype #email => nurse@hospital.test\nclick button\nabsent Asha Rao')
    expect(run.folders).toHaveLength(1)
    expect(run.close).toHaveBeenCalledTimes(1)
    expect(git(run.root, 'ls-files')).not.toContain('.ventriee')
  })

  it('says why the look was not checked, and does not fail the task for it', async () => {
    const run = await runOne(0, null)
    expect(run.log).toContain('Visual QA skipped: "npm run start" stopped by itself')
    expect(run.store.task('tsk_1')?.status).toBe('done')
  })

  it('sends an app that crashes on start back once, then tells the reviewer it never ran', async () => {
    const run = await runOne(0, 'crash')
    expect(seen).toHaveLength(2)
    expect(run.store.messages(run.project.id).map((m) => m.content).join()).toContain('no such table')
    expect(run.evidence).toContain('The app was not seen running: "npm run start" stopped by itself: no such table')
    expect(run.store.task('tsk_1')?.status).toBe('done')
  })

  it("limits the last try on the owner's plan and tells the agent", async () => {
    await runOne(2, null)
    expect(seen[0]).toMatchObject({ engine: 'cli-codex', maxSteps: 30 })
    expect(seen[0]!.prompt).toContain('You have 30 tool steps')
    expect(seen[0]!.prompt).toContain('not in this folder')
  })
})
