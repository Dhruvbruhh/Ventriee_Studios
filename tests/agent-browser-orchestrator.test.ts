import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import type { Agent, ModelOption, Project, ProviderConfig, Task } from '../src/shared/types'

/** A worker's BROWSER block runs against the preview; a failed step sends the task back. */
const complete = (body: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: body }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`

let close: (() => Promise<void>) | null = null
afterEach(async () => {
  if (close) await close()
  close = null
})

describe('agent browser check in the orchestrator', { timeout: 20_000 }, () => {
  it('sends the task back when the worker\'s browser check fails', async () => {
    const seen: string[] = []
    let prompt = ''
    const scripts: string[] = []
    const server: Server = createServer((req, res) => {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        const parsed = JSON.parse(raw) as { model: string; messages: unknown }
        seen.push(parsed.model)
        prompt = JSON.stringify(parsed.messages)
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.end(complete('=== FILE: styles.css ===\nbody { margin: 0 }\n=== END FILE ===\n=== BROWSER ===\ngoto /\nclick .signup\n=== END BROWSER ===\n'))
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    close = () => new Promise<void>((resolve) => server.close(() => resolve()))

    const userData = mkdtempSync(join(tmpdir(), 'ventriee-fb-'))
    const workspace = mkdtempSync(join(tmpdir(), 'ventriee-fbw-'))
    const store = new Store(join(userData, 'ventriee.db'))
    store.saveSettings({ allowPaidModels: true })
    const project = store.createProject({ name: 'p', path: workspace, description: '' })

    const provider: ProviderConfig = {
      id: 'prov1', label: 'Test', kind: 'openai', engine: 'api-openai',
      baseUrl: `http://127.0.0.1:${port}/v1`, models: ['alpha'], createdAt: Date.now()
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
      isProjectOpen: () => false,
      models: () => [opts('alpha')],
      providerConfigs: () => [provider],
      previewUrl: () => 'http://localhost:5173/',
      browser: {
        logs: () => ({ console: [], url: '' }),
        run: async (script: string) => {
          scripts.push(script)
          return { ok: false, results: [{ ok: true, output: 'Opened' }, { ok: false, output: 'No element matches .signup' }], error: 'Line 2 failed' }
        }
      }
    })

    await (orchestrator as unknown as {
      runTask: (p: Project, t: Task, a: Agent, context: string) => Promise<void>
    }).runTask(project, task, agent, '')

    expect(prompt).toContain('=== BROWSER ===')
    expect(prompt).toContain('http://localhost:5173/')
    expect(scripts).toEqual(['goto http://localhost:5173/\nclick .signup'])
    const after = store.task(task.id)
    expect(after?.status).toBe('rework')
    expect(after?.review).toMatch(/Browser check failed[\s\S]*FAILED click \.signup: No element matches/)
    expect(store.messages(project.id).some((m) => m.recipient === agent.id && /browser check failed/.test(m.content))).toBe(true)
  })
})
