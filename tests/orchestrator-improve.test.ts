import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'

/** Every prompt the fake worker was sent, and what the optimizer was asked. */
const sent: string[] = []
const optimizeAsk: string[] = []
let optimizerAvailable = true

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
      // The improvement hop is the only short call; the worker call is the big one.
      if (opts.maxTokens <= 1000) {
        optimizeAsk.push(opts.prompt)
        return {
          ok: true,
          text: 'Validate the date range on the server before writing the row.',
          inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake'
        }
      }
      sent.push(opts.prompt)
      writeFileSync(join(opts.cwd, 'booking.ts'), 'export const booking = true\n')
      return {
        ok: true,
        text: 'Wrote booking.ts. Never send card data to the analytics service. Verified by reading it back.',
        inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake'
      }
    }
  }
})

import { Store } from '../src/main/store'
import { MemoryService } from '../src/main/memory'
import { Credentials } from '../src/main/credentials'
import { Orchestrator } from '../src/main/orchestrator'
import type { Agent, Job, Task } from '../src/shared/types'
import { withSquad } from './fixtures/squad'

const DESCRIPTION = 'Build the booking page. Never send card data to the analytics service. Use exactly three steps.'

async function dispatch(settings: Record<string, unknown> = {}) {
  sent.length = 0
  optimizeAsk.length = 0
  const data = mkdtempSync(join(tmpdir(), 'ventriee-improve-'))
  const root = mkdtempSync(join(tmpdir(), 'ventriee-improve-root-'))
  const store = withSquad(new Store(join(data, 'ventriee.db')))
  store.saveSettings(settings)
  const creds = new Credentials(store.db)
  if (optimizerAvailable) creds.set('api-ollama', 'local-no-key-needed')
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, data), creds, emit: new EventEmitter(), notify: () => {},
    isProjectOpen: () => true, models: () => [], providerConfigs: () => []
  })
  const project = store.createProject({ name: 'Booking', path: root, description: '' })
  const o = orchestrator as unknown as { hire: (p: unknown, role: string, roster: Agent[]) => Agent; runQueue: (job: Job, p: unknown) => Promise<string> }
  const agent = o.hire(project, 'frontend', [])
  store.insertTask({
    id: 'tsk_book', projectId: project.id, parentId: null, title: 'Booking form', description: DESCRIPTION,
    acceptance: 'The form saves a booking.', role: 'frontend', agentId: agent.id, status: 'ready', dependsOn: [],
    output: '', review: '', attempts: 0, phase: 'build', engine: null, model: null, endpoint: null, routedBy: null,
    createdAt: Date.now(), updatedAt: Date.now()
  } as Task)
  const job: Job = { id: 'job_improve', projectId: project.id, instruction: 'x', status: 'running', planSource: 'heuristic', createdAt: Date.now(), updatedAt: Date.now(), error: null }
  store.insertJob(job)
  await o.runQueue(job, project)
  return { store, project, root }
}

describe('the dispatch hop really improves the worker prompt', () => {
  it('sends the requirement verbatim plus a rewrite on first attempts', async () => {
    optimizerAvailable = true
    const { store, project } = await dispatch({ optimizerModel: 'llama3.2', optimizerEngine: 'api-ollama' })
    expect(sent).toHaveLength(1)
    expect(optimizeAsk).toHaveLength(1)
    expect(optimizeAsk[0]).toContain(DESCRIPTION)
    expect(sent[0]).toContain(DESCRIPTION)
    expect(sent[0]).toContain('The form saves a booking.')
    expect(sent[0]).toContain('Validate the date range on the server before writing the row.')
    // The rewrite dropped two obligations; both are carried back in.
    expect(sent[0]).toContain('Never send card data to the analytics service.')
    expect(sent[0]).toContain('Use exactly three steps')
    const log = store.events(project.id)
    expect(log.some((l) => /Improved prompt for "Booking form"/.test(l.message))).toBe(true)
  })

  it('improves without a model too, restating the constraints locally', async () => {
    optimizerAvailable = false
    const { store, project } = await dispatch()
    expect(optimizeAsk).toEqual([])
    expect(sent[0]).toContain(DESCRIPTION)
    expect(sent[0]).toContain('Never send card data to the analytics service.')
    const log = store.events(project.id)
    expect(log.some((l) => /local constraint pass/.test(l.message))).toBe(true)
    expect(log.some((l) => /no optimizer model set/.test(l.message))).toBe(true)
  })

  it('does nothing when the owner turns the hop off, and the old prompt shape is unchanged', async () => {
    optimizerAvailable = true
    const { store, project } = await dispatch({ optimizerModel: 'llama3.2', optimizerEngine: 'api-ollama', promptImprove: false })
    expect(optimizeAsk).toEqual([])
    expect(sent[0]).toContain('## Task\n' + DESCRIPTION)
    expect(sent[0]).not.toContain('Improved instructions')
    const log = store.events(project.id)
    expect(log.some((l) => /Improved prompt/.test(l.message))).toBe(false)
  })
})
