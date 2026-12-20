import { createServer, type Server } from 'node:http'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import type { Agent, ModelOption, Project, ProviderConfig, Task } from '../src/shared/types'

/**
 * Model routing v2: when the top-ranked model hard-fails, the runner escalates to
 * the next candidate in the chain instead of failing the task. The scripted
 * endpoint returns HTTP 500 for the model routed first and a real deliverable for
 * the fallback, keyed off the request's model field.
 */
const complete = (body: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: body }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`

let close: (() => Promise<void>) | null = null
afterEach(async () => {
  if (close) await close()
  close = null
})

describe('fallback escalation', { timeout: 20_000 }, () => {
  it('escalates to the next routed model when the first one fails', async () => {
    const seen: string[] = []
    const server: Server = createServer((req, res) => {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        const model = JSON.parse(raw).model as string
        seen.push(model)
        if (model === 'alpha') {
          res.writeHead(500, { 'content-type': 'text/plain' })
          res.end('model overloaded')
          return
        }
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.end(complete('=== FILE: styles.css ===\nbody { margin: 0 }\n=== END FILE ===\n'))
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    close = () => new Promise<void>((resolve) => server.close(() => resolve()))

    const userData = mkdtempSync(join(tmpdir(), 'ventriee-fb-'))
    const workspace = mkdtempSync(join(tmpdir(), 'ventriee-fbw-'))
    const store = new Store(join(userData, 'ventriee.db'))
    const project = store.createProject({ name: 'p', path: workspace, description: '' })
    // alpha is derived-weak but forced to rank first; the fallback beta delivers.
    store.saveSettings({ allowPaidModels: true, modelProfiles: { [`prov1::alpha`]: { codingScore: 100 }, [`prov1::beta`]: { codingScore: 10 } } })

    const provider: ProviderConfig = {
      id: 'prov1', label: 'Test', kind: 'openai', engine: 'api-openai',
      baseUrl: `http://127.0.0.1:${port}/v1`, models: ['alpha', 'beta'], createdAt: Date.now()
    }
    const opts = (model: string): ModelOption => ({ provider: 'prov1', providerLabel: 'Test', model, free: null, configured: true })

    const agent: Agent = {
      id: 'agt_1', projectId: project.id, role: 'frontend', name: 'Kai', title: 'Frontend',
      engine: 'api-openai', model: 'alpha', endpoint: `http://127.0.0.1:${port}/v1`,
      instructions: 'build', autonomy: 'scoped', reasoning: 'none', skills: [], concurrency: 1,
      budgetUsd: 0, color: '#fff', desk: 0, enabled: true, status: 'idle', currentTaskId: null,
      lastError: null, createdAt: Date.now()
    }
    store.insertAgent(agent)
    const task: Task = {
      id: 'tsk_1', projectId: project.id, parentId: null, title: 'Style the page',
      description: 'Write styles.css', acceptance: 'styles.css exists', role: 'frontend',
      agentId: agent.id, status: 'running', dependsOn: [], output: '', review: '', attempts: 0,
      phase: 'build', engine: null, model: null, endpoint: null, routedBy: null,
      createdAt: Date.now(), updatedAt: Date.now()
    }
    store.insertTask(task)

    const orchestrator = new Orchestrator({
      store,
      memory: new MemoryService(store, userData),
      creds: new Credentials(store.db),
      emit: new EventEmitter(),
      notify: () => {},
      models: () => [opts('alpha'), opts('beta')],
      providerConfigs: () => [provider]
    })

    await (orchestrator as unknown as {
      runTask: (p: Project, t: Task, a: Agent, context: string) => Promise<void>
    }).runTask(project, task, agent, '')

    // Alpha routed first and failed; beta picked up and delivered.
    expect(seen).toEqual(['alpha', 'beta'])
    expect(store.task(task.id)?.status).toBe('done')
    expect(store.task(task.id)?.model).toBe('beta')
    expect(readFileSync(join(workspace, 'styles.css'), 'utf8')).toBe('body { margin: 0 }\n')
    // One session per attempt, so the failed try stays visible in history.
    expect(store.sessions(project.id).length).toBe(2)
  })

  it('waits for a spent free allowance instead of failing the task, then finishes it', async () => {
    const seen: string[] = []
    let spent = true
    const server: Server = createServer((req, res) => {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        seen.push(JSON.parse(raw).model as string)
        if (spent) { res.writeHead(400, { 'content-type': 'text/plain' }); res.end('Free usage limit reached.'); return }
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.end(complete('=== FILE: styles.css ===\nbody { margin: 0 }\n=== END FILE ===\n'))
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    close = () => new Promise<void>((resolve) => server.close(() => resolve()))

    const userData = mkdtempSync(join(tmpdir(), 'ventriee-fb-'))
    const workspace = mkdtempSync(join(tmpdir(), 'ventriee-fbw-'))
    const store = new Store(join(userData, 'ventriee.db'))
    const project = store.createProject({ name: 'p', path: workspace, description: '' })
    // alpha is derived-weak but forced to rank first; the fallback beta delivers.
    store.saveSettings({ allowPaidModels: true, modelProfiles: { [`prov1::alpha`]: { codingScore: 100 }, [`prov1::beta`]: { codingScore: 10 } } })

    const provider: ProviderConfig = {
      id: 'prov1', label: 'Test', kind: 'openai', engine: 'api-openai',
      baseUrl: `http://127.0.0.1:${port}/v1`, models: ['alpha', 'beta'], createdAt: Date.now()
    }
    const opts = (model: string): ModelOption => ({ provider: 'prov1', providerLabel: 'Test', model, free: null, configured: true })

    const agent: Agent = {
      id: 'agt_1', projectId: project.id, role: 'frontend', name: 'Kai', title: 'Frontend',
      engine: 'api-openai', model: 'alpha', endpoint: `http://127.0.0.1:${port}/v1`,
      instructions: 'build', autonomy: 'scoped', reasoning: 'none', skills: [], concurrency: 1,
      budgetUsd: 0, color: '#fff', desk: 0, enabled: true, status: 'idle', currentTaskId: null,
      lastError: null, createdAt: Date.now()
    }
    store.insertAgent(agent)
    const task: Task = {
      id: 'tsk_1', projectId: project.id, parentId: null, title: 'Style the page',
      description: 'Write styles.css', acceptance: 'styles.css exists', role: 'frontend',
      agentId: agent.id, status: 'rework', dependsOn: [], output: '', review: 'Evidence check failed: No files changed', attempts: 1,
      phase: 'build', engine: null, model: null, endpoint: null, routedBy: null,
      createdAt: Date.now(), updatedAt: Date.now()
    }
    store.insertTask(task)

    const orchestrator = new Orchestrator({
      store,
      memory: new MemoryService(store, userData),
      creds: new Credentials(store.db),
      emit: new EventEmitter(),
      notify: () => {},
      models: () => [opts('alpha'), opts('beta')],
      providerConfigs: () => [provider]
    })

    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() + 10_000)
      const run = (orchestrator as unknown as { runQueue: (j: object, p: Project) => Promise<string> }).runQueue({ id: 'job_1', instruction: 'x' }, project)
      await vi.waitFor(() => expect(store.messages(project.id).some((m) => m.content.startsWith('Waiting for free models'))).toBe(true), 8000)
      await new Promise((r) => setTimeout(r, 1200))
      // Both were tried once; the task kept its state and its tries, and nobody asks again meanwhile.
      expect([...seen].sort()).toEqual(['alpha', 'beta'])
      expect(store.task(task.id)).toMatchObject({ status: 'rework', attempts: 1, review: 'Evidence check failed: No files changed' })

      spent = false
      vi.setSystemTime(Date.now() + 31 * 60_000)
      await run
      expect(store.task(task.id)?.status).toBe('done')
      expect(store.messages(project.id).filter((m) => m.content.startsWith('Waiting for free models'))).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('failover handoff', { timeout: 20_000 }, () => {
  it('skips the out-of-quota provider and briefs the next model', async () => {
    const seen: string[] = []
    let lastPrompt = ''
    const server: Server = createServer((req, res) => {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        const body = JSON.parse(raw) as { model: string; messages: Array<{ content: unknown }> }
        seen.push(body.model)
        if (body.model !== 'gamma') {
          res.writeHead(402, { 'content-type': 'text/plain' })
          res.end('insufficient_quota: check your plan and billing')
          return
        }
        lastPrompt = JSON.stringify(body.messages)
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.end(complete('=== FILE: styles.css ===\nbody { margin: 0 }\n=== END FILE ===\n'))
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    close = () => new Promise<void>((resolve) => server.close(() => resolve()))

    const userData = mkdtempSync(join(tmpdir(), 'ventriee-fo-'))
    const workspace = mkdtempSync(join(tmpdir(), 'ventriee-fow-'))
    const store = new Store(join(userData, 'ventriee.db'))
    const project = store.createProject({ name: 'p', path: workspace, description: '' })
    store.saveSettings({
      allowPaidModels: true,
      modelProfiles: { 'prov1::alpha': { codingScore: 100 }, 'prov1::beta': { codingScore: 60 }, 'prov2::gamma': { codingScore: 10 } }
    })
    const base = `http://127.0.0.1:${port}/v1`
    const providers: ProviderConfig[] = [
      { id: 'prov1', label: 'One', kind: 'openai', engine: 'api-openai', baseUrl: base, models: ['alpha', 'beta'], createdAt: Date.now() },
      { id: 'prov2', label: 'Two', kind: 'openai', engine: 'api-openai', baseUrl: base, models: ['gamma'], createdAt: Date.now() }
    ]
    const opt = (provider: string, model: string): ModelOption => ({ provider, providerLabel: provider, model, free: null, configured: true })

    const agent: Agent = {
      id: 'agt_1', projectId: project.id, role: 'frontend', name: 'Kai', title: 'Frontend',
      engine: 'api-openai', model: 'alpha', endpoint: base,
      instructions: 'build', autonomy: 'scoped', reasoning: 'none', skills: [], concurrency: 1,
      budgetUsd: 0, color: '#fff', desk: 0, enabled: true, status: 'idle', currentTaskId: null,
      lastError: null, createdAt: Date.now()
    }
    store.insertAgent(agent)
    const task: Task = {
      id: 'tsk_1', projectId: project.id, parentId: null, title: 'Style the page',
      description: 'Write styles.css', acceptance: 'styles.css exists', role: 'frontend',
      agentId: agent.id, status: 'running', dependsOn: [], output: '', review: '', attempts: 0,
      phase: 'build', engine: null, model: null, endpoint: null, routedBy: null,
      createdAt: Date.now(), updatedAt: Date.now()
    }
    store.insertTask(task)

    const orchestrator = new Orchestrator({
      store,
      memory: new MemoryService(store, userData),
      creds: new Credentials(store.db),
      emit: new EventEmitter(),
      notify: () => {},
      isProjectOpen: () => false,
      models: () => [opt('prov1', 'alpha'), opt('prov1', 'beta'), opt('prov2', 'gamma')],
      providerConfigs: () => providers
    })

    await (orchestrator as unknown as {
      runTask: (p: Project, t: Task, a: Agent, context: string) => Promise<void>
    }).runTask(project, task, agent, '')

    // beta shares alpha's empty account, so it is never tried.
    expect(seen).toEqual(['alpha', 'gamma'])
    expect(lastPrompt).toContain('Handoff from another model')
    expect(lastPrompt).toContain('out of quota')
    expect(store.task(task.id)?.status).toBe('done')
    expect(readFileSync(join(workspace, 'styles.css'), 'utf8')).toBe('body { margin: 0 }\n')
  })
})
