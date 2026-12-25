import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import { buildCliInvocation } from '../src/main/engines/engines'
import { decisionPrompt, parseAgentRequests, parseDecision, REQUEST_HELP } from '../src/main/orchestration/lifecycle'
import { parsePlanAnswer, planningPromptText } from '../src/main/orchestration/planner'
import type { Agent, Task } from '../src/shared/types'

const ask = (title: string, why = 'The checkout needs a payment provider wired in and tested.') => `=== REQUEST AGENT: ${title} ===\n${why}\n=== END REQUEST ===`
const file = (name: string) => `=== FILE: ${name} ===\nok ${name}\n=== END FILE ===\n`
const PIA = { role: 'payments', name: 'Pia', title: 'Payments Engineer', objective: 'Card payments that cannot be taken twice', instructions: 'Wire the payment provider into checkout and test it with a test card.', tier: 'high', writesCode: true }

describe('reading what agents and the Conductor say', () => {
  it('finds real requests, not the example in the prompt', () => {
    expect(parseAgentRequests(`done\n${ask('Payments Engineer')}`)).toEqual([{ title: 'Payments Engineer', why: 'The checkout needs a payment provider wired in and tested.' }])
    expect(parseAgentRequests(REQUEST_HELP)).toEqual([])
    expect(parseAgentRequests(ask('Helper', 'short'))).toEqual([])
  })

  it('accepts a decision with new agents, a reassignment without tasks, a refusal, and nothing else', () => {
    const approve = parseDecision(JSON.stringify({ decision: 'approve', reason: 'Checkout needs it', team: [PIA], tasks: [{ key: 't1', title: 'Payments', role: 'payments', verify: true }] }), ['frontend'], [])!
    expect(approve).toMatchObject({ approve: true, reason: 'Checkout needs it', role: '' })
    expect(approve.plan!.tasks).toMatchObject([{ role: 'payments', verify: true }])
    expect(approve.team.map((m) => m.objective)).toEqual(['Card payments that cannot be taken twice'])
    const swap = parseDecision(JSON.stringify({ decision: 'approve', reason: 'r', role: 'payments', instruction: 'Use the test mode', team: [PIA] }), ['frontend'], [])!
    expect(swap).toMatchObject({ plan: null, role: 'payments', instruction: 'Use the test mode' })
    expect(parseDecision('{"decision":"decline","reason":"Already planned"}', [], [])).toMatchObject({ approve: false, reason: 'Already planned' })
    expect(parseDecision('{"decision":"maybe"}', [], [])).toBeNull()
    expect(parseDecision('no json', [], [])).toBeNull()
  })

  it('tells the Conductor how much room is left and what it may decide', () => {
    const text = decisionPrompt({ brief: 'Shop', team: '- frontend', tasks: '- [running] Checkout', task: { title: 'Checkout', description: 'd', acceptance: 'a', role: 'frontend' }, report: 'r', requests: [], room: 3 })
    expect(text).toContain('At most 3 new tasks')
    expect(text).toContain('"instruction"')
  })

  it('plans agents for the brief instead of a fixed team, and marks risky work for checking', () => {
    const prompt = planningPromptText({ name: 'p', path: '/p', instruction: 'shop', roles: 'assistant (General Agent)', specialists: '', memoryBlock: '', website: true })
    expect(prompt).toContain('There is no fixed team')
    expect(prompt).not.toMatch(/use this order: researcher/)
    const plan = parsePlanAnswer(JSON.stringify({ tasks: [{ title: 'Login', role: 'assistant', difficulty: 'high' }, { title: 'Copy', role: 'assistant', difficulty: 'high', verify: false }, { title: 'Docs', role: 'assistant' }] }), ['assistant'])!
    expect(plan.tasks.map((t) => Boolean(t.verify))).toEqual([true, false, false])
  })
})

it('lets a plan write its own version of a known role, unless someone already fills it', () => {
  const raw = JSON.stringify({ team: [{ ...PIA, role: 'security', title: 'Token Security Engineer' }], tasks: [{ title: 'Tokens', role: 'security' }] })
  expect(parsePlanAnswer(raw, ['assistant', 'security'], [], ['security'])!.team!.map((m) => m.title)).toEqual(['Token Security Engineer'])
  expect(parsePlanAnswer(raw, ['assistant', 'security'])!.team).toBeUndefined()
})

it('runs an agent that only reads with tools that cannot change files', () => {
  const base = { model: 'm', endpoint: '', system: '', prompt: 'p', cwd: '.' }
  expect(buildCliInvocation({ ...base, engine: 'cli-opencode', writes: false }).args).toContain('plan')
  expect(buildCliInvocation({ ...base, engine: 'cli-codex', writes: false }).args).toContain('read-only')
})

/**
 * A studio whose models are scripted: `decide` answers the Conductor, `work` answers each
 * worker from its prompt, reviews pass unless `review` says otherwise.
 */
function studio(script: { decide?: (body: string) => object; work: (body: string, n: number) => string; review?: (body: string) => string }) {
  const calls = { decide: [] as string[], work: [] as string[], review: [] as string[] }
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')).messages?.map((m: { content: string }) => m.content).join('\n') ?? ''
    let content: string
    if (body.includes('Decide what happens next')) { calls.decide.push(body); content = JSON.stringify(script.decide?.(body) ?? { decision: 'decline', reason: 'not needed' }) }
    else if (body.includes('Review the delivered work')) { calls.review.push(body); content = script.review?.(body) ?? '{"verdict":"pass","reasoning":"matches","blockers":[],"confidence":0.9}' }
    else { calls.work.push(body); content = script.work(body, calls.work.length) }
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } })
  })
  const dir = mkdtempSync(join(tmpdir(), 'ventriee-dyn-'))
  const store = new Store(join(dir, 'v.db'))
  const endpoint = 'http://127.0.0.1:9/v1'
  store.saveSettings({ leadEngine: 'off', routingMode: 'manual', orchestratorEngine: 'api-custom', orchestratorModel: 'm', plannerEngine: 'api-custom', plannerModel: 'm', plannerEndpoint: endpoint, selfRepair: false, promptImprove: false, codeGraph: false, autoExtractLessons: false, isolateCodeTasks: false, groqConductor: false })
  const project = store.createProject({ name: 'Shop', path: mkdtempSync(join(tmpdir(), 'ventriee-dynw-')), description: 'A small shop' })
  const agent = (id: string, role: string): Agent => ({ id, projectId: project.id, role, name: id, title: role, engine: 'api-custom', model: 'm', endpoint, instructions: 'work', autonomy: 'scoped', reasoning: 'none', skills: [], mcpServers: [], concurrency: 1, budgetUsd: 0, color: '#fff', desk: 0, enabled: true, status: 'idle', currentTaskId: null, lastError: null, createdAt: Date.now() })
  store.insertAgent(agent('planner', 'orchestrator'))
  store.insertAgent(agent('al', 'assistant'))
  const task = (id: string, extra: Partial<Task> = {}) => store.insertTask({ id, projectId: project.id, parentId: null, title: id, description: `Do ${id}`, acceptance: 'a file', role: 'assistant', agentId: 'al', status: 'ready', dependsOn: [], output: '', review: '', attempts: 0, phase: 'build', engine: null, model: null, endpoint: null, routedBy: null, createdAt: Date.now(), updatedAt: Date.now(), ...extra })
  const creds = new Credentials(store.db)
  const orchestrator = new Orchestrator({ store, memory: new MemoryService(store, dir), creds, emit: new EventEmitter(), notify: () => {}, models: () => [], providerConfigs: () => [] })
  // Agents the Conductor makes run on the planner's engine; point them at the scripted endpoint too.
  const insert = store.insertAgent.bind(store)
  vi.spyOn(store, 'insertAgent').mockImplementation((a) => insert({ ...a, endpoint: a.endpoint || endpoint }))
  const run = async () => {
    orchestrator.resumeRun(project.id)
    await vi.waitFor(() => { if (store.runningJob(project.id)) throw new Error('still running') }, { timeout: 25_000, interval: 50 })
  }
  const byRole = (role: string) => store.agents(project.id).filter((a) => a.role === role)
  return { store, project, task, run, calls, byRole }
}

describe('the Conductor changes the team while the work runs', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('makes an agent another agent asked for, runs its work before what depended on the asker, then lets it go', async () => {
    const { store, project, task, run, calls, byRole } = studio({
      decide: () => ({ decision: 'approve', reason: 'Checkout cannot work without it', team: [PIA], tasks: [{ key: 't1', title: 'Wire payments', description: 'Add the provider', acceptance: 'test card passes', role: 'payments' }] }),
      work: (body, n) => /Do cart/.test(body) ? `${file('cart.js')}${ask('Payments Engineer')}` : file(`f${n}.js`)
    })
    task('cart')
    task('launch', { status: 'blocked', dependsOn: ['cart'] })
    await run()
    const tasks = store.tasks(project.id)
    const added = tasks.find((t) => t.parentId === 'cart')!
    expect(added).toMatchObject({ title: 'Wire payments', role: 'payments', status: 'done', dependsOn: ['cart'] })
    expect(store.task('launch')).toMatchObject({ status: 'done' })
    expect(store.task('launch')!.dependsOn).toEqual(['cart', added.id])
    const order = calls.work.map((b) => /Do (cart|launch)|Add the provider/.exec(b)?.[0])
    expect(order).toEqual(['Do cart', 'Add the provider', 'Do launch'])
    const pia = byRole('payments')[0]
    expect(pia.charter).toMatchObject({ origin: 'request', requestedBy: 'cart', objective: 'Card payments that cannot be taken twice', writes: true, maxMinutes: 60 })
    expect(pia).toMatchObject({ enabled: false, budgetUsd: 5 })
    expect(pia.retiredAt).toBeGreaterThan(0)
    expect(byRole('assistant')[0].enabled).toBe(true) // the owner's own agent stays
    expect(store.messages(project.id).some((m) => /asked for Payments Engineer\. Added: Checkout cannot work without it/.test(m.content))).toBe(true)
  }, 30_000)

  it('says so when it declines, and asks only once per task', async () => {
    const { store, project, task, run, calls, byRole } = studio({ work: (_b, n) => `${file(`f${n}.js`)}${ask('Payments Engineer')}` })
    task('cart')
    await run()
    expect(store.task('cart')!.status).toBe('done')
    expect(calls.decide).toHaveLength(1)
    expect(byRole('payments')).toHaveLength(0)
    expect(store.messages(project.id).some((m) => /Not added: not needed/.test(m.content))).toBe(true)
  }, 30_000)

  it('lets a task that could not deliver wait for the help it asked for, then try again', async () => {
    const { store, task, run, calls } = studio({
      decide: () => ({ decision: 'approve', reason: 'needed', team: [PIA], tasks: [{ key: 't1', title: 'Payment keys', description: 'Write the test key setup', acceptance: 'config exists', role: 'payments' }] }),
      work: (body, n) => /Do cart/.test(body) && n === 1 ? `I cannot finish without payments.\n${ask('Payments Engineer')}` : file(`f${n}.js`)
    })
    task('cart')
    await run()
    const cart = store.task('cart')!
    expect(cart.status).toBe('done')
    expect(cart.dependsOn).toHaveLength(1)
    expect(calls.work.map((b) => /Do cart|Write the test key setup/.exec(b)?.[0])).toEqual(['Do cart', 'Write the test key setup', 'Do cart'])
  }, 30_000)

  it('gives a task that ran out of tries to a new specialist with a new approach, once', async () => {
    const { store, task, run, calls, byRole } = studio({
      decide: () => ({ decision: 'approve', reason: 'Needs someone who knows the payment API', role: 'payments', instruction: 'Use the provider test mode', team: [PIA] }),
      work: (body, n) => /payments/i.test(body.split('\n')[0] + body.slice(0, 400)) || /Use the provider test mode/.test(body) ? file(`f${n}.js`) : 'I could not do it.'
    })
    task('checkout')
    await run()
    expect(store.task('checkout')).toMatchObject({ status: 'done', role: 'payments' })
    expect(store.task('checkout')!.agentId).toBe(byRole('payments')[0].id)
    expect(calls.decide).toHaveLength(1)
    expect(calls.decide[0]).toContain('used all its tries and failed')
  }, 30_000)

  it('leaves a failed task to the owner when the Conductor says only they can fix it', async () => {
    const { store, project, task, run, calls } = studio({ decide: () => ({ decision: 'decline', reason: 'It needs the owner\'s Stripe account' }), work: () => 'no' })
    task('checkout')
    await run()
    expect(store.task('checkout')!.status).toBe('failed')
    expect(calls.decide).toHaveLength(1)
    expect(store.messages(project.id).some((m) => /not tried again: It needs the owner's Stripe account/.test(m.content))).toBe(true)
  }, 30_000)

  it('has risky work checked by a reviewer it makes for that, and nothing else', async () => {
    const { store, project, task, run, calls, byRole } = studio({ work: (_b, n) => file(`f${n}.js`) })
    task('login', { verify: true })
    task('copy')
    await run()
    expect(calls.review).toHaveLength(1)
    expect(calls.review[0]).toContain('Task: login')
    expect(calls.review[0]).toContain('ok f') // the reviewer's model cannot open files, so it is shown them
    const reviewer = byRole('reviewer')[0]
    expect(reviewer.charter).toMatchObject({ origin: 'review', writes: false })
    expect(reviewer.retiredAt).toBeGreaterThan(0)
    expect(store.task('copy')!.review).toContain('did not ask for one')
    expect(store.tasks(project.id).every((t) => t.status === 'done')).toBe(true)
  }, 30_000)

  it('shows every worker and the reviewer what the owner asked for, word for word', async () => {
    const { store, project, task, run, calls } = studio({ work: (_b, n) => file(`f${n}.js`) })
    const brief = 'POST /api/signup answers 201, or 409 when the email exists.'
    store.insertJob({ id: 'first', projectId: project.id, instruction: brief, status: 'stopped', planSource: 'model', createdAt: 1, updatedAt: 1, error: null })
    task('signup', { verify: true })
    await run()
    expect(calls.work[0]).toContain(brief)
    expect(calls.review[0]).toContain(brief)
  }, 30_000)

  it('calls an agent back for new work instead of making a second one', async () => {
    const { store, project, task, run, byRole } = studio({ work: (_b, n) => file(`f${n}.js`) })
    task('one', { verify: true })
    await run()
    expect(byRole('reviewer')[0].enabled).toBe(false)
    task('two', { verify: true })
    await run()
    expect(byRole('reviewer')).toHaveLength(1)
    expect(store.tasks(project.id).map((t) => t.status)).toEqual(['done', 'done'])
  }, 40_000)

  it('stops a chain of requests and keeps the run within its budget of added work', async () => {
    let n = 0
    const { store, project, task, run, calls } = studio({
      decide: () => ({ decision: 'approve', reason: 'ok', team: [{ ...PIA, role: `helper-${++n}` }], tasks: [{ key: 't1', title: `Help ${n}`, description: `Help number ${n}`, acceptance: 'a', role: `helper-${n}` }] }),
      work: (_b, i) => `${file(`f${i}.js`)}${ask(`Helper ${i}`)}`
    })
    task('root')
    await run()
    // root asks (depth 0), its helper asks (depth 1), the helper's helper may not ask again.
    expect(calls.decide).toHaveLength(2)
    expect(store.tasks(project.id)).toHaveLength(3)
    expect(store.messages(project.id).some((m) => /that chain stops here/.test(m.content))).toBe(true)
  }, 30_000)

  it('keeps an agent that only reads from writing files', async () => {
    const { store, project, task, run, calls } = studio({ work: () => `${file('notes.md')}Findings: the shop needs a cart.` })
    store.insertAgent({ ...store.agents(project.id)[1], id: 'rex', role: 'researcher', name: 'Rex', charter: { origin: 'plan', objective: 'facts', writes: false, maxTries: 3, maxMinutes: 15 } })
    ;(store as unknown as { db: { kvSet: (k: string, v: string) => void } }).db.kvSet(`hiredWrites:${project.id}`, '{"researcher":false}')
    task('facts', { role: 'researcher', agentId: 'rex' })
    await run()
    expect(store.task('facts')!.status).toBe('done')
    expect(calls.work[0]).toContain('You are read-only')
    const { existsSync } = await import('node:fs')
    expect(existsSync(join(project.path, 'notes.md'))).toBe(false)
  }, 30_000)
})
