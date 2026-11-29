import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'

/** Every prompt the fake worker was sent. */
const sent: string[] = []

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (v: string) => Buffer.from(v),
    decryptString: (v: Buffer) => v.toString()
  }
}))

vi.mock('../src/main/engines', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/engines')>()
  return {
    ...real,
    isCliEngine: () => true,
    modelFor: () => 'test-model',
    connectorEnv: () => ({}),
    detectProviders: async () => [],
    runEngine: async (opts: { cwd: string; prompt: string; maxTokens: number }) => {
      if (opts.maxTokens <= 1000) {
        return { ok: true, text: 'Load the model.', inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake' }
      }
      sent.push(opts.prompt)
      writeFileSync(join(opts.cwd, 'scene.ts'), 'export const scene = true\n')
      return { ok: true, text: 'Wrote scene.ts. Verified by reading it back.', inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake' }
    }
  }
})

import { Store } from '../src/main/store'
import { MemoryService } from '../src/main/memory'
import { Credentials } from '../src/main/credentials'
import { Orchestrator } from '../src/main/orchestrator'
import type { Agent, Job, Task } from '../src/shared/types'
import { withSquad } from './fixtures/squad'

/** Dispatch one frontend task against a project that may hold a GLB. */
async function dispatch(title: string, description: string, acceptance: string, withModel: boolean) {
  sent.length = 0
  const data = mkdtempSync(join(tmpdir(), 'ventriee-3d-orch-'))
  const root = mkdtempSync(join(tmpdir(), 'ventriee-3d-orch-root-'))
  writeFileSync(join(root, 'index.html'), '<h1>Hotel</h1>\n')
  if (withModel) {
    mkdirSync(join(root, 'public', 'models'), { recursive: true })
    writeFileSync(join(root, 'public', 'models', 'urn.glb'), Buffer.alloc(3 * 1024 * 1024))
  }
  const store = withSquad(new Store(join(data, 'ventriee.db')))
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, data), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {},
    isProjectOpen: () => true, models: () => [], providerConfigs: () => []
  })
  const project = store.createProject({ name: 'Hotel', path: root, description: '' })
  const o = orchestrator as unknown as { hire: (p: unknown, role: string, roster: Agent[]) => Agent; runQueue: (job: Job, p: unknown) => Promise<string> }
  const agent = o.hire(project, 'frontend', [])
  store.insertTask({
    id: 'tsk_3d', projectId: project.id, parentId: null, title, description, acceptance, role: 'frontend', agentId: agent.id,
    status: 'ready', dependsOn: [], output: '', review: '', attempts: 0, phase: 'build', engine: null,
    model: null, endpoint: null, routedBy: null, createdAt: Date.now(), updatedAt: Date.now()
  } as Task)
  const job: Job = { id: 'job_3d', projectId: project.id, instruction: 'x', status: 'running', planSource: 'heuristic', createdAt: Date.now(), updatedAt: Date.now(), error: null }
  store.insertJob(job)
  await o.runQueue(job, project)
  return { store, project }
}

describe('R24 a 3D task is dispatched with the models that exist', () => {
  it('gives the worker the real GLB path and its measured size', async () => {
    const { store, project } = await dispatch(
      'Render the lobby urn in 3D',
      'Load the urn model into a three.js canvas on the landing page.',
      'The model renders in a sized canvas and loads lazily.',
      true
    )
    expect(sent).toHaveLength(1)
    const prompt = sent[0]
    expect(prompt).toContain('## 3D assets')
    expect(prompt).toContain('public/models/urn.glb (3.0 MB)')
    expect(prompt).toContain('Every model is inside it')
    const log = store.events(project.id).map((e) => e.message)
    expect(log.some((m) => /3D guidance attached: 1 model/.test(m))).toBe(true)
  })

  it('says there is no model yet rather than inventing a path', async () => {
    const { store, project } = await dispatch(
      'Add a 3D product viewer',
      'Build a react-three-fiber canvas for the product page.',
      'The canvas fills its container and renders without errors.',
      false
    )
    const prompt = sent[0]
    expect(prompt).toContain('No GLB model exists')
    expect(prompt).toContain('MESHY_API_KEY')
    expect(prompt).not.toContain('Models in the project')
    const log = store.events(project.id).map((e) => e.message)
    expect(log.some((m) => /no GLB model in the project yet/.test(m))).toBe(true)
  })

  it('leaves a flat page alone, so a plain task pays no 3D token cost', async () => {
    await dispatch(
      'Style the contact form',
      'Make the contact form match the design tokens.',
      'The form uses the project spacing scale.',
      true
    )
    const prompt = sent[0]
    expect(prompt).not.toContain('## 3D assets')
  })
})
