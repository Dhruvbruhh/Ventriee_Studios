import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import { breakCycles, failureSignature } from '../src/main/orchestration/queue'
import { billing, failureScope, mayTrain, routeModels, NO_ALLOWED_MODEL_ERROR } from '../src/shared/routing'
import { freeHint } from '../src/main/orchestration/planning'
import type { Agent, ModelOption, Task } from '../src/shared/types'

const model = (provider: string, name: string, free: boolean | null = null): ModelOption => ({ provider, providerLabel: provider, model: name, free, configured: true })
const oc = (name: string) => model('cli-opencode', name, freeHint(name, undefined, 'cli-opencode'))

describe('who pays', () => {
  it('knows free, plan and metered models, and treats an unknown price as metered', () => {
    expect(billing(model('api-groq', 'openai/gpt-oss-120b', true))).toBe('free')
    expect(billing(model('cli-ollama', 'qwen2.5-coder:14b'))).toBe('free')
    expect(billing(model('cli-claude', 'opus'))).toBe('plan')
    expect(billing(model('api-openai', 'gpt-5'))).toBe('metered')
    expect(billing(oc('openai/gpt-5.5'))).toBe('metered')
    expect(billing(oc('opencode/big-pickle'))).toBe('free')
    expect(billing(model('my-gateway', 'glm-5'), { 'my-gateway::glm-5': { costTier: 'free' } })).toBe('free')
  })
  it('counts a free OpenCode model as learning from code unless it is known not to', () => {
    expect(['muse-ember-1.1-free', 'deepseek-v4.1-flash-free'].some((m) => mayTrain(oc(`opencode/${m}`)))).toBe(false)
    expect(['big-pickle', 'iceman-free', 'brand-new-free'].every((m) => mayTrain(oc(`opencode/${m}`)))).toBe(true)
  })
  it('never routes to a model the owner did not allow, and says why when none is left', () => {
    const models = [model('api-openai', 'gpt-5-pro'), oc('opencode/big-pickle'), oc('opencode/muse-ember-1.1-free')]
    const base = { role: 'frontend', models, costPreference: 'quality' as const, difficulty: 'high' as const }
    expect(routeModels({ ...base, freeOnly: true, privateOnly: true }).map((c) => c.option.model)).toEqual(['opencode/muse-ember-1.1-free'])
    expect(routeModels(base)).toHaveLength(3)
    const plan = model('cli-claude', 'opus')
    expect(routeModels({ ...base, models: [plan, ...models], freeOnly: true, privateOnly: true }).map((c) => c.option.model)).toEqual(['opencode/muse-ember-1.1-free', 'opus'])
    expect(failureScope('Exit code 1: Not logged in · Please run /login')).toBe('provider')
    expect(() => routeModels({ ...base, models: [models[0]], freeOnly: true })).toThrow(NO_ALLOWED_MODEL_ERROR)
  })
})

it('gives work that must deliver files to a model that can code, even when the task is easy', () => {
  const models = [model('api-groq', 'allam-2-7b', true), model('api-groq', 'openai/gpt-oss-20b', true), oc('opencode/muse-ember-1.1-free')]
  const base = { role: 'assistant', models, costPreference: 'balanced' as const, difficulty: 'low' as const }
  expect(routeModels({ ...base, writesCode: true }).map((c) => c.option.model)).toEqual(['opencode/muse-ember-1.1-free', 'openai/gpt-oss-20b', 'allam-2-7b'])
  const strong = model('api-groq', 'openai/gpt-oss-120b', true)
  expect(routeModels({ ...base, models: [strong, ...models, model('cli-codex', 'gpt-5')], writesCode: true, freeOnly: true }).map((c) => c.option.provider)).toEqual(['cli-opencode', 'api-groq', 'api-groq', 'api-groq', 'cli-codex'])
  expect(routeModels({ ...base, role: 'researcher' })[0].option.model).toBe('allam-2-7b')
})

describe('the task graph', () => {
  it('cuts only the dependency that closes a circle', () => {
    const tasks = [{ key: 'z', dependsOnKeys: ['a'] }, { key: 'a', dependsOnKeys: ['b'] }, { key: 'b', dependsOnKeys: ['a', 'c'] }, { key: 'c', dependsOnKeys: [] as string[] }]
    expect(breakCycles(tasks)).toEqual([['b', 'a']])
    expect(tasks.map((t) => t.dependsOnKeys)).toEqual([['a'], ['b'], ['c'], []])
  })
  it('recognises the same failure again, but not one worth repeating', () => {
    expect(failureSignature('Evidence check failed: no files changed (0 of 12)')).toBe(failureSignature('Planner follow-up: try harder\n\nEvidence check failed: no files changed (3 of 14)'))
    for (const passing of ['Worker reported failure: HTTP 429', 'Session timed out after 30 min', 'Merge conflict with work already integrated', '']) expect(failureSignature(passing)).toBeNull()
  })
})

/** Each worker call answers with a file, or with prose only when `lazy`. */
function studio(lazy = false) {
  const asked: string[] = []
  const load = { now: 0, peak: 0 }
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    const body = String(init?.body ?? '')
    asked.push(body)
    load.peak = Math.max(load.peak, ++load.now)
    await new Promise((r) => setTimeout(r, 150))
    load.now--
    init?.signal?.throwIfAborted()
    const verdict = /Review the delivered work/.test(body)
    const content = verdict ? 'VERDICT: PASS\nLooks right.' : lazy ? 'I would create the file next.' : `=== FILE: f${asked.length}.css ===\nbody { margin: ${asked.length}px }\n=== END FILE ===\n`
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } })
  })
  const dir = mkdtempSync(join(tmpdir(), 'ventriee-ce-'))
  const store = new Store(join(dir, 'v.db'))
  store.saveSettings({ routingMode: 'manual', plannerEngine: 'api-custom', plannerModel: 'm', plannerEndpoint: 'http://127.0.0.1:9/v1', selfRepair: false, promptImprove: false, codeGraph: false, autoExtractLessons: false, isolateCodeTasks: false })
  const project = store.createProject({ name: 'p', path: mkdtempSync(join(tmpdir(), 'ventriee-cew-')), description: '' })
  const agent = (id: string, role: string): Agent => ({ id, projectId: project.id, role, name: id, title: role, engine: 'api-custom', model: 'm', endpoint: 'http://127.0.0.1:9/v1', instructions: 'build', autonomy: 'scoped', reasoning: 'none', skills: [], concurrency: 1, budgetUsd: 0, color: '#fff', desk: 0, enabled: true, status: 'idle', currentTaskId: null, lastError: null, createdAt: Date.now() })
  store.insertAgent(agent('fe', 'frontend'))
  const task = (id: string, status: Task['status'], dependsOn: string[] = []) => store.insertTask({ id, projectId: project.id, parentId: null, title: id, description: `Write ${id}`, acceptance: 'a file', role: 'frontend', agentId: 'fe', status, dependsOn, output: '', review: '', attempts: status === 'done' ? 1 : 0, phase: 'build', engine: null, model: null, endpoint: null, routedBy: null, createdAt: Date.now(), updatedAt: Date.now() })
  const orchestrator = new Orchestrator({ store, memory: new MemoryService(store, dir), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {}, models: () => [], providerConfigs: () => [] })
  const finished = () => vi.waitFor(() => { if (store.runningJob(project.id)) throw new Error('still running') }, { timeout: 25_000, interval: 50 })
  return { store, project, task, orchestrator, finished, asked, load }
}

describe('a run that did not finish', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('resumes from the saved graph, keeps finished work and runs dependants in order', async () => {
    const { store, project, task, orchestrator, finished, asked } = studio()
    task('one', 'done'); task('two', 'rework', ['one']); task('three', 'blocked', ['two'])
    expect(orchestrator.resumeRun(project.id)).toBe(2)
    expect(() => orchestrator.resumeRun(project.id)).toThrow('already active')
    await finished()
    expect(store.tasks(project.id).map((t) => [t.id, t.status])).toEqual([['one', 'done'], ['two', 'done'], ['three', 'done']])
    const order = asked.filter((b) => /Write (one|two|three)/.test(b) && !/Review the delivered/.test(b)).map((b) => /Write (one|two|three)/.exec(b)![1])
    expect(order).toEqual(['two', 'three'])
    expect(() => orchestrator.resumeRun(project.id)).toThrow('already finished')
  }, 30_000)

  it('keeps what the review asked for through a stop, and tells the agent when the run goes on', async () => {
    const { store, project, task, orchestrator, finished, asked } = studio()
    task('one', 'rework')
    store.updateTask('one', { review: 'Reviewer: fail, number the beds' })
    orchestrator.resumeRun(project.id)
    await vi.waitFor(() => expect(asked).toHaveLength(1), 15_000)
    orchestrator.stopRun(project.id)
    await finished()
    expect(store.task('one')).toMatchObject({ status: 'rework', review: 'Reviewer: fail, number the beds' })
    orchestrator.resumeRun(project.id)
    await finished()
    expect(asked.find((b, i) => i > 0 && b.includes('Write one'))).toContain('number the beds')
    expect(store.task('one')?.status).toBe('done')
  }, 40_000)

  it('runs independent tasks of one role side by side, up to the session limit, only when they cannot collide', async () => {
    const names = ['a', 'b', 'c', 'd']
    const shared = studio()
    names.forEach((n) => shared.task(n, 'ready'))
    shared.orchestrator.resumeRun(shared.project.id)
    await shared.finished()
    expect(shared.load.peak).toBe(1)
    expect(shared.store.agents(shared.project.id).filter((a) => a.role === 'frontend')).toHaveLength(1)

    const { store, project, task, orchestrator, finished, load } = studio()
    store.saveSettings({ maxConcurrentSessions: 3 })
    ;(orchestrator as unknown as { writesCode: () => boolean }).writesCode = () => false
    names.forEach((n) => task(n, 'ready'))
    orchestrator.resumeRun(project.id)
    await finished()
    expect(load.peak).toBe(3)
    expect(store.agents(project.id).filter((a) => a.role === 'frontend').map((a) => a.name)).toEqual(['fe', 'fe 2', 'fe 3'])
    expect(store.tasks(project.id).every((t) => t.status === 'done')).toBe(true)
  }, 40_000)

  it('does not look finished when tasks wait for each other', async () => {
    const { store, project, task, orchestrator, finished } = studio()
    task('a', 'blocked', ['b']); task('b', 'blocked', ['a'])
    orchestrator.resumeRun(project.id)
    await finished()
    expect(store.tasks(project.id).map((t) => t.status)).toEqual(['failed', 'failed'])
    expect(store.jobs(project.id)[0].status).toBe('failed')
  }, 30_000)

  it('stops after two identical failures from one model instead of paying for a third', async () => {
    const { store, project, task, orchestrator, finished } = studio(true)
    task('a', 'ready')
    orchestrator.resumeRun(project.id)
    await finished()
    expect(store.task('a')).toMatchObject({ status: 'failed', attempts: 3 })
    expect(store.task('a')!.review).toContain('failed the same way twice')
    expect(store.sessions(project.id)).toHaveLength(2)
  }, 30_000)
})
