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

/**
 * R19 in the real dispatch path: a retry after two failed verifications, or after
 * a review that was unsure, must run one tier up. The scripted endpoint records
 * which model each request names, so the escalation is observed, not assumed.
 */
const complete = (body: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: body }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`

let close: (() => Promise<void>) | null = null
afterEach(async () => {
  if (close) await close()
  close = null
})

async function dispatch(attempts: number, reviewConfidence: number | null, taskModel: string) {
  const seen: string[] = []
  const server: Server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      seen.push(JSON.parse(raw).model as string)
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(complete('=== FILE: styles.css ===\nbody { margin: 0 }\n=== END FILE ===\n'))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0

  const userData = mkdtempSync(join(tmpdir(), 'ventriee-esc-'))
  const workspace = mkdtempSync(join(tmpdir(), 'ventriee-escw-'))
  const store = new Store(join(userData, 'ventriee.db'))
  const project = store.createProject({ name: 'p', path: workspace, description: '' })
  // One model per tier, so the ladder has a rung above the one that failed.
  store.saveSettings({
    allowPaidModels: true,
    modelProfiles: {
      'prov1::tiny-3b': { costTier: 'free', codingScore: 20, reasoningScore: 20 },
      'prov1::mid-8b': { costTier: 'low', codingScore: 60 },
      'prov1::big-pro': { costTier: 'medium', codingScore: 85 }
    }
  })

  const provider: ProviderConfig = {
    id: 'prov1', label: 'Test', kind: 'openai', engine: 'api-openai',
    baseUrl: `http://127.0.0.1:${port}/v1`, models: ['tiny-3b', 'mid-8b', 'big-pro'], createdAt: Date.now()
  }
  const opts = (model: string): ModelOption => ({ provider: 'prov1', providerLabel: 'Test', model, free: null, configured: true })

  const agent: Agent = {
    id: 'agt_1', projectId: project.id, role: 'frontend', name: 'Kai', title: 'Frontend',
    engine: 'api-openai', model: 'tiny-3b', endpoint: `http://127.0.0.1:${port}/v1`,
    instructions: 'build', autonomy: 'scoped', reasoning: 'none', skills: [], concurrency: 1,
    budgetUsd: 0, color: '#fff', desk: 0, enabled: true, status: 'idle', currentTaskId: null,
    lastError: null, createdAt: Date.now()
  }
  store.insertAgent(agent)
  const task: Task = {
    id: 'tsk_1', projectId: project.id, parentId: null, title: 'Style the page',
    description: 'Write styles.css', acceptance: 'styles.css exists', role: 'frontend',
    agentId: agent.id, status: 'running', dependsOn: [], output: '', review: '', attempts,
    phase: 'build', engine: null, model: taskModel, endpoint: null, routedBy: null,
    reviewConfidence, createdAt: Date.now(), updatedAt: Date.now()
  }
  store.insertTask(task)

  const orchestrator = new Orchestrator({
    store,
    memory: new MemoryService(store, userData),
    creds: new Credentials(store.db),
    emit: new EventEmitter(),
    notify: () => {},
    models: () => [opts('tiny-3b'), opts('mid-8b'), opts('big-pro')],
    providerConfigs: () => [provider]
  })
  await (orchestrator as unknown as {
    runTask: (p: Project, t: Task, a: Agent, context: string) => Promise<void>
  }).runTask(project, task, agent, '')
  close = () => new Promise<void>((resolve) => server.close(() => resolve()))
  return { seen, store, project, task }
}

describe('model escalation in the dispatch path', { timeout: 30_000 }, () => {
  it('retries one tier up after two failed verifications, and records it', async () => {
    const { seen, store, project, task } = await dispatch(2, null, 'tiny-3b')
    // small-3b was the model that failed twice; the retry went up one tier, not to the strongest.
    expect(seen).toEqual(['mid-8b'])
    expect(store.task(task.id)?.model).toBe('mid-8b')
    const log = store.events(project.id).filter((e) => e.type === 'escalation')
    expect(log).toHaveLength(1)
    expect(log[0]!.message).toContain('Escalated from tiny-3b (free tier) to mid-8b (low tier)')
    expect(log[0]!.message).toContain('failed verification twice')
  })

  it('opens the last try to every allowed model, not only the free workers', async () => {
    const { store, project } = await dispatch(2, null, 'tiny-3b')
    expect(store.events(project.id).some((e) => e.message.startsWith('Last try after 2 failed attempts'))).toBe(true)
  })

  it('keeps an earlier retry on the worker pool', async () => {
    const { store, project } = await dispatch(1, 0.2, 'tiny-3b')
    expect(store.events(project.id).some((e) => e.message.startsWith('Last try'))).toBe(false)
  })

  it('escalates on a low-confidence review even on the first failure', async () => {
    const { seen, store, project } = await dispatch(1, 0.2, 'tiny-3b')
    expect(seen).toEqual(['mid-8b'])
    const log = store.events(project.id).filter((e) => e.type === 'escalation')
    expect(log).toHaveLength(1)
    expect(log[0]!.message).toContain('the last review was unsure')
  })

  it('does not escalate a confident first attempt', async () => {
    const { seen, store, project } = await dispatch(1, 0.9, 'tiny-3b')
    // Ordinary routing stands: the first attempt is a normal routing decision, not an escalation.
    expect(seen).not.toHaveLength(0)
    expect(store.events(project.id).filter((e) => e.type === 'escalation')).toHaveLength(0)
  })
})
