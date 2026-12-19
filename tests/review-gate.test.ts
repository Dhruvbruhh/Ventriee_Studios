import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { git } from './fixtures/git'

type Call = { engine: string; model: string; prompt: string; cwd: string; writes?: boolean }
const fake = vi.hoisted(() => ({ run: (_: unknown): unknown => null, calls: [] as unknown[], key: '' }))
vi.mock('../src/main/engines', () => ({
  isCliEngine: (e: string) => e.startsWith('cli-'),
  modelFor: () => 'm', connectorEnv: () => ({}), resolveKey: () => fake.key, defaultEndpoint: () => '',
  detectProviders: async () => [{ engine: 'cli-opencode', available: true }],
  runEngine: async (o: Call) => { fake.calls.push(o); return { text: '', inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake', ok: true, ...(fake.run(o) as object) } }
}))
import { Credentials } from '../src/main/credentials'
import { MemoryService } from '../src/main/memory'
import { Orchestrator } from '../src/main/orchestrator'
import { Store } from '../src/main/store'
import { brokenTests, hideDependencies, missingPackages, runTests, taskDiff, testCommand } from '../src/main/testGate'
import { WorktreeService } from '../src/main/worktrees'
import { failureScope } from '../src/shared/routing'
import type { Agent, Job, ModelOption, Task } from '../src/shared/types'
import { withSquad } from './fixtures/squad'

const isReview = (c: Call) => c.prompt.startsWith('Review the delivered work')
const PASS = { text: '{"verdict":"pass","reasoning":"Looks right","blockers":[],"confidence":0.9}' }
const DEAD = { ok: false, error: 'Exit code 1: Token is invalid or expired' }
const free = (model: string): ModelOption => ({ provider: 'api-groq', providerLabel: 'Groq', model, free: true, configured: true, paramsB: 70 })

function repo(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'ventriee-rg-'))
  for (const [f, text] of Object.entries(files)) { mkdirSync(join(root, f, '..'), { recursive: true }); writeFileSync(join(root, f), text) }
  git(root, 'init', '--quiet'); git(root, 'config', 'core.autocrlf', 'false'); git(root, 'add', '-A'); git(root, 'commit', '--quiet', '-m', 'init')
  return root
}

/** Run one or two code tasks to a standstill and stop the run if a task is waiting for the owner. */
async function play(root: string, models: ModelOption[], taskCount = 1, routingMode: 'manual' | 'automatic' = 'manual', roles: string[] = []) {
  const data = mkdtempSync(join(tmpdir(), 'ventriee-rgd-'))
  const store = withSquad(new Store(join(data, 'ventriee.db')))
  store.saveSettings({ codeGraph: false, conductorEnabled: false, routingMode })
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, data), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {},
    models: () => models, providerConfigs: () => [], worktrees: new WorktreeService(data)
  })
  const project = store.createProject({ name: 'P', path: root, description: '' })
  const o = orchestrator as unknown as { hire: (p: unknown, role: string, roster: Agent[]) => Agent; runQueue: (job: Job, p: unknown) => Promise<string> }
  const agent = o.hire(project, 'backend', [])
  store.updateAgent(agent.id, { engine: 'cli-opencode', model: '' })
  const team = [agent, o.hire(project, 'reviewer', [agent])]
  store.updateAgent(team[1].id, { engine: 'cli-opencode', model: '' })
  const member = (role: string) => team.find((a) => a.role === role) ?? (team.push(o.hire(project, role, team)), store.updateAgent(team.at(-1)!.id, { engine: 'cli-opencode', model: '' }), team.at(-1)!)
  for (let i = 1; i <= taskCount; i++) {
    const role = roles[i - 1] ?? 'backend'
    store.insertTask({ id: `tsk_${i}`, projectId: project.id, parentId: null, title: `task ${i}`, description: 'd', acceptance: 'a', role, agentId: member(role).id,
      status: i === 1 ? 'ready' : 'blocked', dependsOn: i === 1 ? [] : [`tsk_${i - 1}`], output: '', review: '', attempts: 0, phase: 'build', engine: null, model: null, endpoint: null, routedBy: null, createdAt: Date.now(), updatedAt: Date.now() } as Task)
  }
  store.insertJob({ id: 'job_1', projectId: project.id, instruction: 'x', status: 'running', planSource: 'heuristic', createdAt: Date.now(), updatedAt: Date.now(), error: null })
  const watch = setInterval(() => { if (store.tasks(project.id).some((t) => t.status === 'approval')) orchestrator.stopRun(project.id) }, 100)
  await o.runQueue(store.jobs()[0], project)
  clearInterval(watch)
  return { store, orchestrator, project, tasks: store.tasks(project.id), log: store.events(project.id, 300).map((e) => e.message), reviews: (fake.calls as Call[]).filter(isReview) }
}

const writes = (file: string, text: string) => (c: Call) => { writeFileSync(join(c.cwd, file), text); return { text: `Wrote ${file} for this task and read it back to check it.` } }

beforeEach(() => { fake.calls = [] })

describe('review', { timeout: 90_000 }, () => {
  it('moves to another free model when the reviewer\'s engine is dead, and shows it the diff with removals', async () => {
    const root = repo({ 'app.txt': 'health route\nlogin route\n' })
    const work = writes('app.txt', 'login route\n')
    fake.run = (c) => !isReview(c as Call) ? work(c as Call) : (c as Call).engine === 'cli-opencode' ? DEAD : PASS
    const { tasks, reviews } = await play(root, [free('judge')])
    expect(reviews.map((r) => r.engine)).toEqual(['cli-opencode', 'api-groq'])
    expect(reviews[1].prompt).toContain('-health route')
    expect(tasks[0].status).toBe('done')
    expect(tasks[0].review).toContain('Looks right')
  })

  it('reviews isolated work in its worktree and merges it only once accepted', async () => {
    const root = repo({ 'app.txt': 'old\n' })
    const seen: Array<{ inRoot: boolean; project: string }> = []
    let reviews = 0
    fake.run = (c) => {
      const call = c as Call
      if (!isReview(call)) return writes('app.txt', 'new\n')(call)
      seen.push({ inRoot: call.cwd === root, project: readFileSync(join(root, 'app.txt'), 'utf8') })
      return reviews++ === 0 ? { text: '{"verdict":"fail","reasoning":"Missing a check","blockers":["app.txt"],"confidence":0.9}' } : PASS
    }
    const { tasks, log } = await play(root, [])
    expect(seen).toEqual([{ inRoot: false, project: 'old\n' }, { inRoot: false, project: 'old\n' }])
    expect(log.some((m) => m.includes('Continuing from the last attempt'))).toBe(true)
    expect(tasks[0].status).toBe('done')
    expect(readFileSync(join(root, 'app.txt'), 'utf8')).toBe('new\n')
    expect(git(root, 'log', '--merges', '--format=%s').trim().split('\n')).toHaveLength(1)
  })

  it('waits for the owner instead of calling unreviewed work done; approving finishes it', async () => {
    const work = writes('app.txt', 'new\n')
    fake.run = (c) => isReview(c as Call) ? DEAD : work(c as Call)
    const { tasks, store, orchestrator } = await play(repo({ 'app.txt': 'old\n' }), [])
    expect(tasks[0]).toMatchObject({ status: 'approval' })
    expect(tasks[0].review).toContain('Needs your review')
    orchestrator.approveTask('tsk_1')
    expect(store.task('tsk_1')?.status).toBe('done')
  })

  it('never asks a paid model unless the owner allowed it', async () => {
    const work = writes('app.txt', 'new\n')
    fake.run = (c) => isReview(c as Call) ? DEAD : work(c as Call)
    const { reviews, tasks } = await play(repo({ 'app.txt': 'old\n' }), [{ ...free('paid'), free: false }])
    expect(reviews.map((r) => r.engine)).toEqual(['cli-opencode'])
    expect(tasks[0].status).toBe('approval')
  })
})

describe('a rejected API key', () => {
  it('stays skipped after a restart, until the owner saves another key', () => {
    const data = mkdtempSync(join(tmpdir(), 'ventriee-rk-'))
    const store = withSquad(new Store(join(data, 'ventriee.db')))
    const start = () => new Orchestrator({ store, memory: new MemoryService(store, data), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {},
      models: () => [], providerConfigs: () => [] }) as unknown as { markUnusable: (p: string, prov: string, m: string, e: string) => void; isUnusable: (m: { provider: string; model: string }) => boolean }
    fake.key = 'gsk_old'
    start().markUnusable('prj_1', 'api-groq', 'm', 'The provider rejected the API key (HTTP 401): Token is invalid or expired.')
    expect(store.db.kvGet('rejectedKey:api-groq')).not.toContain('gsk_old')
    expect(start().isUnusable({ provider: 'api-groq', model: 'other' })).toBe(true)
    fake.key = 'gsk_new'
    expect(start().isUnusable({ provider: 'api-groq', model: 'other' })).toBe(false)
    // A refused connection is not a bad key: it is skipped for a while, not remembered.
    start().markUnusable('prj_1', 'api-ollama', 'm', 'connect ECONNREFUSED 127.0.0.1:11434')
    expect(store.db.kvGet('rejectedKey:api-ollama')).toBeNull()
  })
})

describe('a review task that finds problems', { timeout: 90_000 }, () => {
  it('hands them to the coder as a fix task, and the work after the review waits for the fix', async () => {
    const root = repo({ 'app.txt': 'old\n' })
    const order: string[] = []
    fake.run = (c) => {
      const call = c as Call
      if (isReview(call)) {
        return call.prompt.includes('Task: task 2')
          ? { text: '{"verdict":"pass","reasoning":"The report missed one problem","blockers":[],"fixes":["app.txt: remove the hard-coded secret"],"confidence":0.9}' }
          : PASS
      }
      if (call.prompt.includes('task 3')) { order.push('qa'); return writes('qa.txt', 'checked\n')(call) }
      if (call.prompt.includes('Fix what')) { order.push('fix'); return writes('app.txt', 'fixed\n')(call) }
      if (call.prompt.includes('task 2')) { order.push('review'); writeFileSync(join(call.cwd, 'review.txt'), 'app.txt: fine\n'); return { text: 'Reviewed app.txt; the code looks fine and has no open issues.' } }
      order.push('code'); return writes('app.txt', 'secret\n')(call)
    }
    const { tasks, reviews } = await play(root, [], 3, 'manual', ['backend', 'reviewer', 'qa'])
    // The order of the calls shows the QA task waited for the fix the review asked for.
    const fix = tasks.find((t) => t.parentId === 'tsk_2')
    expect(fix).toMatchObject({ role: 'backend', status: 'done' })
    expect(fix!.description).toContain('remove the hard-coded secret')
    expect(tasks.find((t) => t.id === 'tsk_3')!.dependsOn).toContain(fix!.id)
    expect(order).toEqual(['code', 'review', 'fix', 'qa'])
    expect(tasks.every((t) => t.status === 'done')).toBe(true)
    expect(reviews.find((r) => r.prompt.includes('Task: task 2'))!.prompt).toContain('"fixes"')
    expect(readFileSync(join(root, 'app.txt'), 'utf8')).toBe('fixed\n')
    // The report the review worker left in the project is committed, so it never blocks a merge.
    expect(git(root, 'status', '--porcelain', '--', 'review.txt').trim()).toBe('')
    expect(git(root, 'log', '--format=%s', '--', 'review.txt').trim()).toBe('Ventriee task: task 2')
  })
})

describe('moving a task between models', { timeout: 90_000 }, () => {
  it('gives a CLI its own instructions after an API model failed', async () => {
    const cli: ModelOption = { provider: 'cli-codex', providerLabel: 'Codex', model: '', free: null, configured: true }
    fake.run = (c) => isReview(c as Call) ? PASS : (c as Call).engine === 'api-groq' ? { ok: false, error: 'HTTP 503' } : writes('app.txt', 'new\n')(c as Call)
    const root = repo({ 'app.txt': 'old\n' })
    await play(root, [free('big-70b'), cli], 1, 'automatic')
    const work = (fake.calls as Call[]).filter((c) => !isReview(c) && c.cwd !== root)
    for (const c of work) expect(c.prompt.includes('=== FILE:')).toBe(c.engine === 'api-groq')
    expect(work.some((c) => c.engine === 'cli-codex' && c.writes)).toBe(true)
    // Only the coding task may write; reviews and planning never ask for it.
    expect((fake.calls as Call[]).filter((c) => isReview(c) || c.cwd === root).some((c) => c.writes)).toBe(false)
  })

  it('retries a too-large prompt on the same model with less background', async () => {
    const root = repo({ 'app.txt': 'old\n' })
    writeFileSync(join(root, 'notes.md'), 'task d a app context '.repeat(2000)); git(root, 'add', '-A'); git(root, 'commit', '--quiet', '-m', 'notes')
    const sizes: number[] = []
    fake.run = (c) => {
      const call = c as Call
      if (isReview(call)) return PASS
      if (call.cwd === root) return { text: 'ok' }
      sizes.push(call.prompt.length)
      const n = sizes.length
      return n === 1 ? { ok: false, error: 'HTTP 413: Request too large for model on tokens per minute (TPM): Limit 8000, Requested 9080' }
        : { text: `Done.\n=== FILE: app${n}.txt ===\nnew\n=== END FILE ===\nThat is the whole change.` }
    }
    const { log, tasks } = await play(root, [free('big-70b')], 2, 'automatic')
    expect(log.filter((m) => m.includes('shorter background'))).toHaveLength(1)
    expect(sizes[1]).toBeLessThan(sizes[0] * 0.8)
    // The next task's first try already fits: no second refusal.
    expect(sizes).toHaveLength(3)
    expect(sizes[2]).toBeLessThan(sizes[0] * 0.8)
    expect(tasks.map((t) => t.status)).toEqual(['done', 'done'])
  })
})

describe('the project\'s tests decide', { timeout: 120_000 }, () => {
  const pkg = JSON.stringify({ name: 'p', version: '1.0.0', private: true, scripts: { test: 'node check.cjs' } })
  const check = "process.exit(require('fs').readFileSync('app.txt','utf8').includes('good') ? 0 : 1)"

  it('does not merge code that breaks them', async () => {
    const root = repo({ 'package.json': pkg, 'check.cjs': check, 'app.txt': 'good\n' })
    fake.run = (c) => (c as Call).cwd === root ? { text: 'Fix the code so the check passes.' } : writes('app.txt', 'bad\n')(c as Call)
    const { tasks, reviews } = await play(root, [])
    const inRoot = (fake.calls as Call[]).filter((c) => c.cwd === root)
    // Only the planner is asked anything in the project folder; every attempt at the work ran in a worktree.
    expect(inRoot.every((c) => /follow-up/i.test(c.prompt))).toBe(true)
    // Sent back until the retry limit, then left for the owner.
    expect(tasks[0].status).toBe('failed')
    expect(tasks[0].review).toContain("The project's tests fail")
    expect(readFileSync(join(root, 'app.txt'), 'utf8')).toBe('good\n')
    expect(reviews).toHaveLength(0)
  })

  it('lets tests written first fail while code is still to come, then needs them green', async () => {
    const root = repo({ 'app.txt': 'old\n' })
    let step = 0
    fake.run = (c) => {
      const call = c as Call
      if (isReview(call)) return PASS
      if (step++ === 0) { writeFileSync(join(call.cwd, 'package.json'), pkg); return writes('check.cjs', check)(call) }
      return writes('app.txt', 'good\n')(call)
    }
    const { tasks, log } = await play(root, [], 2)
    expect(tasks.map((t) => t.status)).toEqual(['done', 'done'])
    expect(log.some((m) => m.includes('not blocking: other tasks still have code to write'))).toBe(true)
    expect(log).toContain('Project tests: npm test passed')
  })

  it('continues a rejected attempt instead of starting over', async () => {
    const root = repo({ 'package.json': pkg, 'check.cjs': "const r=f=>require('fs').existsSync(f);process.exit(!r('one.txt')&&!r('two.txt') || r('one.txt')&&r('two.txt') ? 0 : 1)", 'app.txt': 'x\n' })
    let step = 0
    fake.run = (c) => {
      const call = c as Call
      if (isReview(call)) return PASS
      if (call.cwd === root) return { text: 'Add the other file.' }
      return writes(step++ ? 'two.txt' : 'one.txt', 'kept line\n')(call)
    }
    const { tasks, reviews } = await play(root, [])
    expect(step).toBe(2)
    expect(tasks[0].status).toBe('done')
    expect(existsSync(join(root, 'one.txt')) && existsSync(join(root, 'two.txt'))).toBe(true)
    expect((fake.calls as Call[]).filter((c) => !isReview(c) && c.cwd !== root)[1].prompt).toContain('+kept line')
    // The reviewer sees both attempts' work as one change.
    expect(reviews[0].prompt).toContain('one.txt')
    expect(git(root, 'for-each-ref', 'refs/ventriee')).toBe('')
  })

  it('does not blame a task for tests that failed before the run', async () => {
    const root = repo({ 'package.json': pkg, 'check.cjs': check, 'app.txt': 'old\n' })
    fake.run = (c) => isReview(c as Call) ? PASS : writes('other.txt', 'x\n')(c as Call)
    const { tasks, log } = await play(root, [])
    expect(tasks[0].status).toBe('done')
    expect(log.some((m) => m.includes('they already failed before this run'))).toBe(true)
  })
})

describe('test gate pieces', () => {
  const dir = (pkg: object) => { const d = mkdtempSync(join(tmpdir(), 'ventriee-tg-')); writeFileSync(join(d, 'package.json'), JSON.stringify(pkg)); return d }

  it('ignores the npm init placeholder', () => {
    expect(testCommand(dir({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }))).toBe(null)
  })

  it('installs missing packages with scripts off, without touching the linked real folder', async () => {
    const real = mkdtempSync(join(tmpdir(), 'ventriee-real-'))
    mkdirSync(join(real, 'kept')); writeFileSync(join(real, 'kept', 'x'), '1')
    const d = dir({ scripts: { test: 't' }, dependencies: { kept: '1', extra: '1' } })
    symlinkSync(real, join(d, 'node_modules'), 'junction')
    expect(missingPackages(d)).toEqual(['extra'])
    const seen: string[][] = []
    const out = await runTests(d, async (cmd, args) => { seen.push([cmd, ...args]); return { ok: true, out: '' } })
    expect(out.state).toBe('passed')
    expect(seen[0]).toEqual(expect.arrayContaining(['npm', 'install', '--ignore-scripts', '--include=dev']))
    expect(existsSync(join(d, 'node_modules'))).toBe(false)
    expect(existsSync(join(real, 'kept', 'x'))).toBe(true)
  })

  it('keeps installed packages out of git status without touching the project\'s files', () => {
    const root = repo({ 'app.txt': 'x\n' })
    mkdirSync(join(root, 'node_modules', 'dep'), { recursive: true }); writeFileSync(join(root, 'node_modules', 'dep', 'index.js'), '')
    expect(git(root, 'status', '--porcelain')).toContain('node_modules')
    hideDependencies(root); hideDependencies(root)
    expect(git(root, 'status', '--porcelain').trim()).toBe('')
    expect(readFileSync(join(root, '.git', 'info', 'exclude'), 'utf8').match(/node_modules/g)).toHaveLength(1)
    expect(existsSync(join(root, '.gitignore'))).toBe(false)
  })

  it('tells a test file that cannot start from one that is waiting for the feature', () => {
    expect(brokenTests("Error [ERR_UNSUPPORTED_ESM_URL_SCHEME]: Only URLs with a scheme")).toBe(true)
    expect(brokenTests("SyntaxError: The requested module 'node:test' does not provide an export named 'afterAll'")).toBe(true)
    expect(brokenTests('ReferenceError: describe is not defined')).toBe(true)
    expect(brokenTests("SyntaxError: The requested module '../src/app.js' does not provide an export named 'login'")).toBe(false)
    expect(brokenTests("Error: Cannot find module '../src/login.js'")).toBe(false)
    expect(brokenTests('AssertionError: expected 404 to equal 200')).toBe(false)
  })

  it('tells a made-up package from being offline', async () => {
    const d = dir({ scripts: { test: 't' }, dependencies: { nope: '1' } })
    expect((await runTests(d, async () => ({ ok: false, out: 'npm error code E404' }))).state).toBe('failed')
    expect((await runTests(d, async () => ({ ok: false, out: 'npm error code ENOTFOUND' }))).state).toBe('unrun')
  })

  it('diffs new files and leaves out .env, without staging anything', async () => {
    const root = repo({ 'a.txt': 'one\n' })
    writeFileSync(join(root, 'b.txt'), 'two\n'); writeFileSync(join(root, '.env'), 'KEY=secret\n')
    const diff = await taskDiff(root)
    expect(diff).toContain('+two')
    expect(diff).not.toContain('secret')
    expect(git(root, 'diff', '--cached', '--name-only')).toBe('')
    expect(git(root, 'status', '--porcelain')).toContain('?? b.txt')
  })

  it('treats a signed-out CLI as dead, so it is not retried on every task', () => {
    expect(failureScope('Exit code 1: Not logged in · Please run /login')).toBe('provider')
    expect(failureScope('Error: Token is invalid or expired')).toBe('provider')
  })
})
