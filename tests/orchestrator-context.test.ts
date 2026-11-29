import { mkdtempSync, writeFileSync } from 'node:fs'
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
      // The improvement hop is the only short call; the worker call is the big one.
      if (opts.maxTokens <= 1000) {
        return { ok: true, text: 'Validate the date range on the server.', inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake' }
      }
      sent.push(opts.prompt)
      writeFileSync(join(opts.cwd, 'booking.ts'), 'export const booking = true\n')
      return { ok: true, text: 'Wrote booking.ts. Verified by reading it back.', inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake' }
    }
  }
})

import { Store } from '../src/main/store'
import { MemoryService } from '../src/main/memory'
import { Credentials } from '../src/main/credentials'
import { Orchestrator } from '../src/main/orchestrator'
import type { Agent, Job, Task } from '../src/shared/types'
import { withSquad } from './fixtures/squad'

const DESCRIPTION = 'Build the booking page that saves bookings to the database.'

async function dispatch(settings: Record<string, unknown> = {}, seed: (store: Store, projectId: string) => void = () => {}) {
  sent.length = 0
  const data = mkdtempSync(join(tmpdir(), 'ventriee-context-'))
  const root = mkdtempSync(join(tmpdir(), 'ventriee-context-root-'))
  writeFileSync(join(root, 'db.ts'), 'export function saveBooking(row: unknown) { return row }\n')
  const store = withSquad(new Store(join(data, 'ventriee.db')))
  store.saveSettings(settings)
  const creds = new Credentials(store.db)
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, data), creds, emit: new EventEmitter(), notify: () => {},
    isProjectOpen: () => true, models: () => [], providerConfigs: () => []
  })
  const project = store.createProject({ name: 'Booking', path: root, description: '' })
  seed(store, project.id)
  const o = orchestrator as unknown as { hire: (p: unknown, role: string, roster: Agent[]) => Agent; runQueue: (job: Job, p: unknown) => Promise<string> }
  const agent = o.hire(project, 'frontend', [])
  store.insertTask({
    id: 'tsk_ctx', projectId: project.id, parentId: null, title: 'Booking form', description: DESCRIPTION,
    acceptance: 'The form saves a booking.', role: 'frontend', agentId: agent.id, status: 'ready', dependsOn: [],
    output: '', review: '', attempts: 0, phase: 'build', engine: null, model: null, endpoint: null, routedBy: null,
    createdAt: Date.now(), updatedAt: Date.now()
  } as Task)
  const job: Job = { id: 'job_ctx', projectId: project.id, instruction: 'x', status: 'running', planSource: 'heuristic', createdAt: Date.now(), updatedAt: Date.now(), error: null }
  store.insertJob(job)
  await o.runQueue(job, project)
  return { store, project, root }
}

describe('the dispatch path compiles one context package', () => {
  it('sends memory, the decision log and relevant code in one labelled package', async () => {
    const { store, project } = await dispatch({}, (s, projectId) => {
      s.saveMemory({ path: `projects/${projectId}/decisions.md`, title: 'Decisions', body: '# Decisions\n\n- Use Postgres, not Mongo.', scope: 'project', projectId, tags: ['decisions'] })
      s.saveMemory({ path: `projects/${projectId}/overview.md`, title: 'Overview', body: 'A boutique hotel booking site.', scope: 'project', projectId, tags: ['overview'] })
    })
    expect(sent).toHaveLength(1)
    const prompt = sent[0]
    expect(prompt).toContain('## Context for this task')
    expect(prompt).toContain('### Decisions already made')
    expect(prompt).toContain('Use Postgres, not Mongo.')
    expect(prompt).toContain('### Project memory')
    expect(prompt).toContain('A boutique hotel booking site.')
    expect(prompt).toContain('### Relevant code in the workspace')
    expect(prompt).toContain('db.ts')

    const log = store.events(project.id).map((e) => e.message)
    expect(log.some((m) => /^Context: \d+ of 6000 tokens/.test(m))).toBe(true)
  })

  it('honours the owner budget and records what it left out', async () => {
    const { store, project } = await dispatch({ contextBudget: 120 }, (s, projectId) => {
      s.saveMemory({ path: `projects/${projectId}/overview.md`, title: 'Overview', body: 'A hotel site. '.repeat(400), scope: 'project', projectId, tags: ['overview'] })
    })
    const prompt = sent[0]
    // The task itself is always present; the oversized memory is not.
    expect(prompt).toContain(DESCRIPTION)
    expect(prompt).not.toContain('A hotel site. '.repeat(50))
    const log = store.events(project.id).map((e) => e.message)
    expect(log.some((m) => /Context: .* of 120 tokens/.test(m))).toBe(true)
  })

  it('keeps the package reusable on a model switch: same task gets the same shape', async () => {
    const first = await dispatch()
    const firstPrompt = sent[0]
    const second = await dispatch()
    const secondPrompt = sent[0]
    // Both runs carry the same sections, so a routed fallback model is not handed a different brief.
    for (const marker of ['## Context for this task', '## Unread messages addressed to you', '## Rules']) {
      expect(firstPrompt).toContain(marker)
      expect(secondPrompt).toContain(marker)
    }
    expect(first.store.settings().contextBudget).toBe(second.store.settings().contextBudget)
  })
})
