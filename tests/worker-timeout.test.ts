import { mkdtempSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import type { Agent } from '../src/shared/types'

/**
 * Found in a live run: a coding agent built the whole site, kept polishing, hit the session
 * limit, and the next model started over. Work left on disk is now checked instead.
 */
describe('a coding agent that runs out of time', { timeout: 60_000 }, () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  const setup = (writes: boolean) => {
    // Reviews and the Conductor answer through the scripted endpoint; the worker is a real process.
    vi.stubGlobal('fetch', async () => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: '{"verdict":"pass","reasoning":"page is there","blockers":[],"confidence":0.9}' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } }))
    const dir = mkdtempSync(join(tmpdir(), 'ventriee-to-'))
    const work = mkdtempSync(join(tmpdir(), 'ventriee-tow-'))
    const script = join(dir, 'slow-agent.cjs')
    writeFileSync(script, `${writes ? "require('fs').writeFileSync('index.html', '<h1>Gym</h1>')\n" : ''}setInterval(() => process.stdout.write('polishing\\n'), 200)\n`)
    const store = new Store(join(dir, 'v.db'))
    const endpoint = 'http://127.0.0.1:9/v1'
    store.saveSettings({ leadEngine: 'off', routingMode: 'manual', orchestratorEngine: 'api-custom', orchestratorModel: 'm', plannerEngine: 'api-custom', plannerModel: 'm', plannerEndpoint: endpoint, selfRepair: false, promptImprove: false, projectDocs: false, codeGraph: false, autoExtractLessons: false })
    const project = store.createProject({ name: 'Gym', path: work, description: '' })
    const base = { projectId: project.id, instructions: 'work', autonomy: 'scoped', reasoning: 'none', skills: [], enabled: true, status: 'idle', currentTaskId: null, lastError: null, mcpServers: [] }
    store.insertAgent({ ...base, id: 'planner', role: 'orchestrator', name: 'planner', title: 'orchestrator', engine: 'api-custom', model: 'm', endpoint } as unknown as Agent)
    store.insertAgent({ ...base, id: 'fe', role: 'frontend', name: 'fe', title: 'frontend', engine: 'cli-custom', model: '', endpoint: `node ${script}`,
      charter: { origin: 'plan', objective: 'page', writes: true, maxTries: 1, maxMinutes: 0.05 } } as unknown as Agent)
    store.insertTask({ id: 't1', projectId: project.id, parentId: null, title: 'Build the page', description: 'Make index.html', acceptance: 'index.html exists', role: 'frontend', agentId: 'fe', status: 'ready', dependsOn: [], output: '', review: '', attempts: 0, phase: 'build', engine: null, model: null, endpoint: null, routedBy: null, difficulty: null, skills: [], verify: false, createdAt: Date.now(), updatedAt: Date.now() } as never)
    const orchestrator = new Orchestrator({ store, memory: new MemoryService(store, dir), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {}, models: () => [], providerConfigs: () => [] })
    return { store, project, work, orchestrator }
  }

  it('checks the files it wrote instead of starting over', async () => {
    const { store, project, work, orchestrator } = setup(true)
    orchestrator.resumeRun(project.id)
    await vi.waitFor(() => { if (store.runningJob(project.id)) throw new Error('running') }, { timeout: 45_000, interval: 100 })
    expect(existsSync(join(work, 'index.html'))).toBe(true)
    const notes = store.events(project.id).map((e) => e.message)
    expect(notes.some((m) => /hit the time limit after changing 1 file/.test(m))).toBe(true)
    expect(store.tasks(project.id)[0]!.review).not.toMatch(/Worker reported failure/)
  })

  it('still fails a run that timed out without changing anything', async () => {
    const { store, project, orchestrator } = setup(false)
    orchestrator.resumeRun(project.id)
    await vi.waitFor(() => { if (store.runningJob(project.id)) throw new Error('running') }, { timeout: 45_000, interval: 100 })
    expect(store.events(project.id).some((e) => /hit the time limit after changing/.test(e.message))).toBe(false)
    expect(store.tasks(project.id)[0]!.review).toMatch(/minute limit/)
  })
})
