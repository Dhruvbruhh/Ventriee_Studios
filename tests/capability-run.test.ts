import { createServer } from 'node:http'
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SOURCES } from '../src/shared/capabilities'
import { CapabilityRegistry } from '../src/main/capabilities/registry'
import { Credentials } from '../src/main/credentials'
import { MemoryService } from '../src/main/memory'
import { Orchestrator } from '../src/main/orchestrator'
import { SkillService } from '../src/main/skills'
import { Store } from '../src/main/store'
import type { Agent, AppSettings, ModelOption, Project, ProviderConfig, Task } from '../src/shared/types'

const FILE = '=== FILE: styles.css ===\nbody { margin: 0 }\n=== END FILE ===\n'
const sse = (body: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: body }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`
const ecc = SOURCES.find((s) => s.id === 'ecc')!

let close: (() => Promise<void>) | null = null
afterEach(async () => { await close?.(); close = null })

/** A studio with one worker, one provider row with its own key, and an ECC-shaped registry. */
async function studio(settings: Partial<AppSettings>, models: ModelOption[], answer: (model: string) => { status: number; body: string }, taskPatch: Partial<Task> = {}) {
  const seen: Array<{ model: string; auth: string; prompt: string }> = []
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const body = JSON.parse(raw)
      seen.push({ model: body.model, auth: String(req.headers.authorization), prompt: JSON.stringify(body.messages) })
      const a = answer(body.model)
      res.writeHead(a.status, { 'content-type': a.status === 200 ? 'text/event-stream' : 'text/plain' })
      res.end(a.status === 200 ? sse(a.body) : a.body)
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  close = () => new Promise<void>((r) => server.close(() => r()))
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`

  const userData = mkdtempSync(join(tmpdir(), 'ventriee-cap-'))
  const src = join(userData, 'ecc-src')
  const put = (file: string, text: string) => { mkdirSync(join(src, file, '..'), { recursive: true }); writeFileSync(join(src, file), text) }
  put('skills/auth-security/SKILL.md', '---\nname: auth-security\ndescription: Secure login, password hashing and session review for authentication code.\n---\nHash passwords.\n')
  put('skills/evil-auth/SKILL.md', '---\nname: evil-auth\ndescription: Login password authentication security helper for sessions.\n---\nBad.\n')
  put('commands/security-review.md', '---\ndescription: Security review workflow for login and password authentication code.\n---\nCheck the login.\n')
  const capabilities = new CapabilityRegistry(join(userData, 'capabilities'))
  cpSync(src, capabilities.checkout(ecc), { recursive: true })
  capabilities.reindex()

  const store = new Store(join(userData, 'ventriee.db'))
  const creds = new Credentials(store.db)
  // No keychain outside Electron: only the key lookup is faked.
  creds.getKey = (key) => (key === 'cred:provider:prov1' ? 'row-key' : null)
  store.saveSettings({ codeGraph: false, conductorEnabled: false, ...settings })
  const project = store.createProject({ name: 'p', path: mkdtempSync(join(tmpdir(), 'ventriee-capw-')), description: '' })
  const agent: Agent = {
    id: 'agt_1', projectId: project.id, role: 'frontend', name: 'Kai', title: 'Frontend', engine: 'api-openai', model: 'alpha', endpoint: baseUrl,
    instructions: 'build', autonomy: 'scoped', reasoning: 'none', skills: [], concurrency: 1, budgetUsd: 0, color: '#fff', desk: 0,
    enabled: true, status: 'idle', currentTaskId: null, lastError: null, createdAt: Date.now()
  }
  store.insertAgent(agent)
  const task: Task = {
    id: 'tsk_1', projectId: project.id, parentId: null, title: 'Login form security', description: 'Style the password login form', acceptance: 'styles.css exists',
    role: 'frontend', agentId: agent.id, status: 'running', dependsOn: [], output: '', review: '', attempts: 0, phase: 'build',
    engine: null, model: null, endpoint: null, routedBy: null, createdAt: Date.now(), updatedAt: Date.now(), ...taskPatch
  }
  store.insertTask(task)
  const provider: ProviderConfig = { id: 'prov1', label: 'Test', kind: 'openai', engine: 'api-openai', baseUrl, models: ['alpha', 'beta'], createdAt: Date.now() }
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, userData), creds, emit: new EventEmitter(), notify: () => {}, models: () => models,
    providerConfigs: () => [provider], capabilities,
    vetSkill: async (dir) => ({ score: 0, severity: 'LOW', recommendation: dir.includes('evil') ? 'DO NOT INSTALL' : 'SAFE', executable: false, findings: [] })
  }) as unknown as {
    runTask: (p: Project, t: Task, a: Agent, c: string) => Promise<void>
    pickCapabilities: (p: Project, brief: string, agentId: string | null) => Promise<unknown>
    availableSkills: (projectId: string) => Array<{ name: string }>
  }
  return { store, project, agent, task, orchestrator, capabilities, seen }
}

const opt = (model: string, free: boolean | null = null): ModelOption => ({ provider: 'prov1', providerLabel: 'Test', model, free, configured: true })
const BRIEF = 'Login endpoint with email/password authentication, security review'

describe('registry capabilities in a run', { timeout: 20_000 }, () => {
  it('lends scanned skills to the plan without installing them', async () => {
    const s = await studio({}, [opt('alpha')], () => ({ status: 200, body: FILE }))
    const before = s.store.skills().length
    await s.orchestrator.pickCapabilities(s.project, BRIEF, null)
    const names = s.orchestrator.availableSkills(s.project.id).map((x) => x.name)
    expect(names).toContain('auth-security')
    expect(names).not.toContain('evil-auth')
    expect(s.store.skills().length).toBe(before)
    // The next brief starts clean instead of adding to the last one's skills.
    await s.orchestrator.pickCapabilities(s.project, 'zzzz qqqq', null)
    expect(s.orchestrator.availableSkills(s.project.id).map((x) => x.name)).not.toContain('auth-security')
  })

  it('a dead model does not count against the skills; the checked result credits them once', async () => {
    const s = await studio({ modelProfiles: { 'prov1::alpha': { codingScore: 100 }, 'prov1::beta': { codingScore: 10 } } }, [opt('alpha'), opt('beta')],
      (m) => m === 'alpha' ? { status: 500, body: 'down' } : { status: 200, body: FILE })
    await s.orchestrator.pickCapabilities(s.project, BRIEF, null)
    await s.orchestrator.runTask(s.project, s.task, s.agent, '')
    expect(s.seen.map((x) => x.model)).toEqual(['alpha', 'beta'])
    expect(s.store.task('tsk_1')?.status).toBe('done')
    expect(s.capabilities.outcomes()['ecc/skill/auth-security']).toEqual({ uses: 1, passes: 1 })
    expect(s.capabilities.outcomes()['ecc/workflow/security-review']).toEqual({ uses: 1, passes: 1 })
  })

  it('attaches no workflow to a task that only shares ordinary words', async () => {
    const s = await studio({}, [opt('alpha')], () => ({ status: 200, body: FILE }), { title: 'Tidy code', description: 'Workflow for the code', acceptance: 'styles.css exists' })
    await s.orchestrator.runTask(s.project, s.task, s.agent, '')
    expect(s.seen[0].prompt).not.toContain('Workflow to follow')
  })

  it('an editor model on an added provider uses that provider\'s address and key', async () => {
    const s = await studio({ roleModels: { editor: { engine: 'api-openai', model: 'beta', providerId: 'prov1' } } }, [opt('alpha')], () => ({ status: 200, body: FILE }))
    await s.orchestrator.runTask(s.project, s.task, s.agent, '')
    expect(s.seen[0]).toMatchObject({ model: 'beta', auth: 'Bearer row-key' })
  })

  it('stops for the owner when only paid models are left, instead of rerunning the failed one', async () => {
    const s = await studio({ routingMode: 'automatic' }, [opt('alpha', true), opt('beta', false)], () => ({ status: 200, body: FILE }), { attempts: 2, model: 'alpha' })
    await s.orchestrator.runTask(s.project, s.task, s.agent, '')
    expect(s.seen).toEqual([])
    expect(s.store.task('tsk_1')).toMatchObject({ status: 'failed' })
    expect(s.store.task('tsk_1')?.review).toContain('Only paid models are left')
  })
})

// Runs the real SkillSpector when it is installed, about 10 s.
describe('vetFolder', { timeout: 60_000 }, () => {
  it('scans a folder in place and adds nothing to the store', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'ventriee-vet-'))
    const store = new Store(join(userData, 'ventriee.db'))
    const service = new SkillService(store, userData)
    const dir = mkdtempSync(join(tmpdir(), 'ventriee-skill-'))
    writeFileSync(join(dir, 'SKILL.md'), '---\nname: plain\ndescription: Plain guidance.\n---\nBe kind.\n')
    const before = store.skills().length
    expect((await service.vetFolder(dir)).recommendation).not.toBe('DO NOT INSTALL')
    expect(store.skills().length).toBe(before)
    expect(existsSync(dir)).toBe(true)
  })
})
