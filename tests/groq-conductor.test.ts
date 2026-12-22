import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { GROQ_CONDUCTOR_MODEL, Orchestrator } from '../src/main/orchestration/orchestrator'
import { normalizeRole, type Plan } from '../src/main/orchestration/planner'
import type { Agent, AppSettings, Project } from '../src/shared/types'

const PLAN = JSON.stringify({
  summary: 'Bakery site',
  team: [{ role: 'payments', name: 'Pia', title: 'Payments Engineer', instructions: 'Build and test the checkout against the chosen provider.', tier: 'medium', writesCode: true, skills: [] }],
  tasks: [
    { key: 't1', title: 'Homepage', description: 'Build it', acceptance: 'It renders', role: 'frontend', phase: 'build', dependsOn: [] },
    { key: 't2', title: 'Checkout', description: 'Take payments', acceptance: 'A test card works', role: 'payments', phase: 'build', dependsOn: ['t1'] },
    { key: 't3', title: 'Harden', description: 'Check access', acceptance: 'Findings fixed', role: 'security', phase: 'review', dependsOn: ['t2'] }
  ]
})

function setup(patch: Partial<AppSettings> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ventriee-groq-'))
  const store = new Store(join(dir, 'ventriee.db'))
  store.saveSettings({ ...store.settings(), orchestratorEngine: 'api-mistral', orchestratorModel: 'own-model', plannerFallback: false, researchUrls: false, codeGraph: false, leadEngine: 'off', groqConductor: true, ...patch })
  const creds = new Credentials(store.db)
  vi.spyOn(creds, 'configured').mockImplementation((e) => e === 'api-groq' || e === 'api-mistral')
  vi.spyOn(creds, 'get').mockImplementation((e) => (e === 'api-groq' || e === 'api-mistral' ? 'test-key' : null))
  const project = store.createProject({ name: 'Bakery', path: dir, description: '' })
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, dir), creds, emit: new EventEmitter(), notify: () => {}, models: () => [], providerConfigs: () => []
  })
  const roster = orchestrator.ensureRoster(project)
  const make = () => (orchestrator as unknown as { makePlan: (p: Project, i: string, r: Agent[]) => Promise<Plan> }).makePlan(project, 'A bakery site with checkout', roster)
  return { store, project, orchestrator, roster, make }
}

/** Answers per host; records which model each call asked for and the prompt it sent. */
function serve(answer: (url: string) => Response) {
  const calls: Array<{ url: string; model: string; body: string }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
    calls.push({ url: String(url), model: JSON.parse(init.body).model, body: init.body })
    return answer(String(url))
  }))
  return calls
}
const ok = () => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: PLAN }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { status: 200 })

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Groq conductor', () => {
  it('plans with Groq when its key is saved, and hires the specialists the plan asks for', async () => {
    const calls = serve(ok)
    const { store, project, orchestrator, roster, make } = setup()
    const plan = await make()
    expect(calls.map((c) => c.model)).toEqual([GROQ_CONDUCTOR_MODEL])
    expect(calls[0].url).toContain('api.groq.com')
    ;(orchestrator as unknown as { persistPlan: (p: Project, plan: Plan, r: Agent[]) => number }).persistPlan(project, plan, roster)
    expect(store.agents(project.id).map((a) => a.role).sort()).toEqual(['frontend', 'orchestrator', 'payments', 'security'])
  })

  it("falls back to the planner's own engine when Groq refuses", async () => {
    const calls = serve((url) => (url.includes('groq.com') ? new Response('{"error":{"message":"invalid request"}}', { status: 400 }) : ok()))
    const { make, store, project } = setup({ allowPaidModels: true })
    expect((await make()).tasks).toHaveLength(3)
    expect(calls.at(-1)!.model).toBe('own-model')
    expect(store.messages(project.id).map((m) => m.content).join()).toContain('Groq was not used')
  })

  it('does not fall back to a paid planner unless the owner allowed paid models', async () => {
    const calls = serve((url) => (url.includes('groq.com') ? new Response('{"error":{"message":"invalid request"}}', { status: 400 }) : ok()))
    const { make, store, project } = setup({ plannerFallback: true })
    expect((await make()).source).toBe('heuristic')
    expect(calls.every((c) => c.url.includes('groq.com'))).toBe(true)
    expect(store.messages(project.id).map((m) => m.content).join()).toContain('Groq was not used')
  })

  it('stays on the chosen engine when the Groq conductor is switched off', async () => {
    const calls = serve(ok)
    await setup({ groqConductor: false }).make()
    expect(calls.map((c) => c.model)).toEqual(['own-model'])
  })

  it('never sends a brief to Groq when the owner plans on a local model', async () => {
    const calls = serve(ok)
    await setup({ orchestratorEngine: 'api-ollama' }).make()
    expect(calls.every((c) => !c.url.includes('groq.com'))).toBe(true)
    expect(calls).toHaveLength(1)
  })

  it('tells the planner which hosting accounts are connected, and nothing when there are none', async () => {
    const calls = serve(ok)
    const s = setup()
    await s.make()
    expect(calls[0].body).not.toContain('Accounts the owner has connected')
    s.store.db.kvSet('hostingConnected', '["vercel","convex"]')
    await s.make()
    expect(calls[1].body).toContain('connected on this computer: vercel, convex')
  })

  it('tells the owner why Groq was not used on a 401 when the fallback plans', async () => {
    serve((url) => (url.includes('groq.com') ? new Response('{"error":{"message":"invalid api key"}}', { status: 401 }) : new Response('{"error":{"message":"boom"}}', { status: 500 })))
    const { store, project, make } = setup({ plannerFallback: true })
    const plan = await make()
    expect(plan.source).toBe('heuristic')
    expect(store.messages(project.id).some((m) => m.content.includes('Groq was not used') && m.content.includes('401'))).toBe(true)
  })

  it('tells the owner why Groq was not used on a 429', async () => {
    serve((url) => (url.includes('groq.com') ? new Response('{"error":{"message":"rate limited"}}', { status: 429 }) : new Response('{"error":{"message":"boom"}}', { status: 500 })))
    const { store, project, make } = setup({ plannerFallback: true })
    await make()
    expect(store.messages(project.id).some((m) => m.content.includes('Groq was not used') && m.content.includes('429'))).toBe(true)
  })

  it('never shows the key or the raw response in the Groq warning', async () => {
    serve((url) => (url.includes('groq.com') ? new Response('{"error":{"message":"secret-body gsk_abc"}}', { status: 401 }) : new Response('{"error":{"message":"boom"}}', { status: 500 })))
    const { store, project, make } = setup({ plannerFallback: true })
    await make()
    const contents = store.messages(project.id).map((m) => m.content).join(' ')
    expect(contents).not.toContain('gsk_abc')
  })

  it('asks again with a shorter answer when the request is over the per-minute limit', async () => {
    let n = 0
    const calls = serve(() => (n++ ? ok() : new Response('{"error":{"message":"Request too large (TPM): Limit 8000, Requested 9500, please reduce"}}', { status: 413 })))
    expect((await setup().make()).tasks).toHaveLength(3)
    expect(calls.map((c) => c.model)).toEqual([GROQ_CONDUCTOR_MODEL, GROQ_CONDUCTOR_MODEL])
    expect(calls.map((c) => JSON.parse(c.body).max_tokens)).toEqual([6000, 4400])
    expect(JSON.parse(calls[0].body).reasoning_effort).toBe('low')
  })

  it('says so when the plan was cut off', async () => {
    serve((url) => (url.includes('groq.com') ? new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: PLAN.slice(0, 200) }, finish_reason: 'length' }] })}\n\ndata: [DONE]\n\n`, { status: 200 }) : ok()))
    const { store, project, make } = setup({ plannerFallback: true })
    await make()
    expect(store.messages(project.id).map((m) => m.content).join()).toContain('cut off')
  })
})

it('work without a matching specialist goes to the general agent, not the frontend one', () => {
  const plain = ['orchestrator', 'assistant', 'frontend', 'security', 'seo']
  expect(normalizeRole('backend', plain)).toBe('assistant')
  expect(normalizeRole('security engineer', plain)).toBe('security')
})
