import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import { allowanceSpent, failureScope } from '../src/shared/routing'
import type { Agent, AppSettings, ModelOption, ProviderConfig, Task } from '../src/shared/types'

/** One free model and one on the owner's plan ('cli-custom' counts as a plan), both answered by `reply`. */
function studio(settings: Partial<AppSettings>, reply: (model: string, body: string) => string, moreFree: string[] = []) {
  const work: string[] = [], reviews: string[] = []
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    const sent = JSON.parse(String(init?.body ?? '{}'))
    const body = (sent.messages ?? []).map((m: { content: string }) => m.content).join('\n')
    ;(body.includes('Review the delivered work') ? reviews : work).push(sent.model)
    const content = reply(sent.model, body)
    if (content === 'SPENT') return new Response('Free usage limit reached.', { status: 400 })
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } })
  })
  const dir = mkdtempSync(join(tmpdir(), 'ventriee-plan-'))
  const store = new Store(join(dir, 'v.db'))
  store.saveSettings({ leadEngine: 'off', routingMode: 'automatic', allowPaidModels: false, selfRepair: false, promptImprove: false, codeGraph: false, autoExtractLessons: false, isolateCodeTasks: false, ...settings })
  const project = store.createProject({ name: 'Shop', path: mkdtempSync(join(tmpdir(), 'ventriee-planw-')), description: '' })
  const baseUrl = 'http://127.0.0.1:9/v1'
  const config = (id: string, model: string): ProviderConfig => ({ id, label: id, kind: 'openai', engine: 'api-custom', baseUrl, models: [model], createdAt: 1 })
  const option = (provider: string, model: string, free: boolean | null): ModelOption => ({ provider, providerLabel: provider, model, free, configured: true })
  store.insertAgent({
    id: 'al', projectId: project.id, role: 'assistant', name: 'Al', title: 'Assistant', engine: 'api-custom', model: '', endpoint: baseUrl, instructions: 'work', autonomy: 'scoped', reasoning: 'none',
    skills: [], mcpServers: [], concurrency: 1, budgetUsd: 0, color: '#fff', desk: 0, enabled: true, status: 'idle', currentTaskId: null, lastError: null, createdAt: 1
  } as Agent)
  store.insertTask({
    id: 'menu', projectId: project.id, parentId: null, title: 'Menu', description: 'Do menu', acceptance: 'a file', role: 'assistant', agentId: 'al', status: 'ready', dependsOn: [], output: '', review: '', attempts: 0,
    phase: 'build', engine: null, model: null, endpoint: null, routedBy: null, verify: true, createdAt: 1, updatedAt: 1
  } as Task)
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, dir), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {},
    models: () => [option('free1', 'free-model', true), ...moreFree.map((m) => option('free1', m, true)), option('cli-custom', 'plan-model', null)],
    providerConfigs: () => [config('free1', 'free-model'), config('cli-custom', 'plan-model')]
  })
  const ended = () => vi.waitFor(() => { if (store.runningJob(project.id)) throw new Error('still running') }, { timeout: 15_000, interval: 50 })
  return { store, project, orchestrator, work, reviews, ended }
}
const FILE = '=== FILE: menu.js ===\nok\n=== END FILE ===\n'
const PASS = '{"verdict":"pass","reasoning":"fine","blockers":[],"confidence":0.9}'

describe('free models run out', { timeout: 25_000 }, () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('waits and leaves the plan alone until the owner says go on, then goes on at once', async () => {
    const s = studio({ workerEngines: ['free1' as never] }, (model, body) => model === 'free-model' ? 'SPENT' : body.includes('Review the delivered') ? PASS : FILE)
    s.orchestrator.resumeRun(s.project.id)
    await vi.waitFor(() => expect(s.store.messages(s.project.id).some((m) => m.content.startsWith('Waiting for free models'))).toBe(true), 8000)
    await new Promise((r) => setTimeout(r, 1200))
    expect(s.work).toEqual(['free-model'])
    expect(s.store.task('menu')).toMatchObject({ status: 'ready', attempts: 0 })

    s.store.saveSettings({ planWhenFreeOut: true })
    s.orchestrator.wakeResting()
    await s.ended()
    expect(s.work).toEqual(['free-model', 'plan-model'])
    expect(s.store.task('menu')).toMatchObject({ status: 'done', model: 'plan-model' })
  })

  it('keeps going through the free models until one works, more of them than one try holds', async () => {
    const more = ['f2', 'f3', 'f4', 'f5', 'f6', 'f7']
    let asked = 0
    const s = studio({ workerEngines: ['free1' as never] }, (_model, body) => body.includes('Review the delivered') ? PASS : ++asked <= 6 ? 'SPENT' : FILE, more)
    s.orchestrator.resumeRun(s.project.id)
    await s.ended()
    expect([...s.work].sort()).toEqual([...more, 'free-model'].sort())
    expect(s.store.task('menu')).toMatchObject({ status: 'done' })
    expect(s.store.messages(s.project.id).some((m) => m.content.startsWith('Waiting for free models'))).toBe(false)
  })

  it('does not wait at all once the owner has agreed', async () => {
    const s = studio({ workerEngines: ['free1' as never], planWhenFreeOut: true }, (model, body) => model === 'free-model' ? 'SPENT' : body.includes('Review the delivered') ? PASS : FILE)
    s.orchestrator.resumeRun(s.project.id)
    await s.ended()
    expect(s.work).toEqual(['free-model', 'plan-model'])
    expect(s.store.messages(s.project.id).some((m) => m.content.startsWith('Waiting for free models'))).toBe(false)
  })

  it('asks another model when the reviewer cannot answer, and never calls that a review', async () => {
    const s = studio({ workerEngines: ['free1' as never] }, (model, body) => !body.includes('Review the delivered') ? FILE : model === 'plan-model' ? PASS : 'SPENT')
    s.orchestrator.resumeRun(s.project.id)
    await s.ended()
    expect(s.reviews).toEqual(['free-model', 'plan-model'])
    expect(s.store.task('menu')!.review).toMatch(/^Reviewer .*pass/)

    const none = studio({ workerEngines: ['free1' as never] }, (_model, body) => body.includes('Review the delivered') ? 'SPENT' : FILE)
    none.orchestrator.resumeRun(none.project.id)
    await none.ended()
    expect(none.store.messages(none.project.id).some((m) => m.content.includes('Not reviewed by a second model, because the review could not run: Menu'))).toBe(true)
  })

  it('knows Codex\'s own words for a spent plan', () => {
    const text = "You've hit your usage limit. Visit https://chatgpt.com/ or try again later."
    expect(allowanceSpent(text)).toBe(true)
    expect(failureScope(text)).toBe('model')
  })
})
