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
      if (opts.maxTokens <= 1000) {
        return { ok: true, text: 'Animate the hero.', inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake' }
      }
      sent.push(opts.prompt)
      writeFileSync(join(opts.cwd, 'hero.ts'), 'export const hero = true\n')
      return { ok: true, text: 'Wrote hero.ts. Verified by reading it back.', inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake' }
    }
  }
})

import { Store } from '../src/main/store'
import { MemoryService } from '../src/main/memory'
import { Credentials } from '../src/main/credentials'
import { Orchestrator } from '../src/main/orchestrator'
import type { Agent, Job, SkillRecord, Task } from '../src/shared/types'
import { withSquad } from './fixtures/squad'

const skill = (id: string, description: string, extra: Partial<SkillRecord> = {}): SkillRecord => ({
  id,
  name: id.replace(/-/g, ' '),
  description,
  path: `/skills/${id}`,
  enabled: true,
  version: '1.0.0',
  uses: 0,
  successes: 0,
  source: 'local',
  updatedAt: 0,
  ...extra
})

async function dispatch(seedSkills: SkillRecord[], settings: Record<string, unknown> = {}) {
  sent.length = 0
  const data = mkdtempSync(join(tmpdir(), 'ventriee-skills-'))
  const root = mkdtempSync(join(tmpdir(), 'ventriee-skills-root-'))
  writeFileSync(join(root, 'index.html'), '<h1>Hotel</h1>\n')
  const store = withSquad(new Store(join(data, 'ventriee.db')))
  store.saveSettings(settings)
  for (const s of seedSkills) store.upsertSkill(s)
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, data), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {},
    isProjectOpen: () => true, models: () => [], providerConfigs: () => []
  })
  const project = store.createProject({ name: 'Hotel', path: root, description: '' })
  const o = orchestrator as unknown as { hire: (p: unknown, role: string, roster: Agent[]) => Agent; runQueue: (job: Job, p: unknown) => Promise<string> }
  const agent = o.hire(project, 'frontend', [])
  store.insertTask({
    id: 'tsk_skills', projectId: project.id, parentId: null, title: 'Animate the hero section',
    description: 'Add a scroll-linked parallax animation to the hero using GSAP.',
    acceptance: 'The hero animates on scroll and respects reduced motion.', role: 'frontend', agentId: agent.id,
    status: 'ready', dependsOn: [], output: '', review: '', attempts: 0, phase: 'build', engine: null,
    model: null, endpoint: null, routedBy: null, createdAt: Date.now(), updatedAt: Date.now()
  } as Task)
  const job: Job = { id: 'job_skills', projectId: project.id, instruction: 'x', status: 'running', planSource: 'heuristic', createdAt: Date.now(), updatedAt: Date.now(), error: null }
  store.insertJob(job)
  await o.runQueue(job, project)
  return { store, project }
}

describe('R20 the dispatch path offers only matching skills', () => {
  it('gives the worker the matching playbook and withholds the rest', async () => {
    const { store, project } = await dispatch([
      skill('gsap-scrolltrigger', 'Scroll-linked animation, pinning and scrub for landing pages.'),
      skill('postgres-tuning', 'Indexes, query plans and connection pooling in Postgres.'),
      skill('excel-export', 'Write spreadsheets and pivot tables.')
    ])
    expect(sent).toHaveLength(1)
    const prompt = sent[0]
    expect(prompt).toContain('gsap scrolltrigger')
    expect(prompt).not.toContain('postgres tuning')
    expect(prompt).not.toContain('excel export')
    const log = store.events(project.id).map((e) => e.message)
    expect(log.some((m) => /did not match this task/.test(m) && m.includes('postgres tuning'))).toBe(true)
  })

  it('never offers a skill the owner switched off, and says so', async () => {
    const { store, project } = await dispatch([
      skill('gsap-core', 'Animation library guidance.', { enabled: false }),
      skill('scroll-craft', 'Scroll motion timing for heroes.')
    ])
    const prompt = sent[0]
    expect(prompt).not.toContain('gsap core')
    expect(prompt).toContain('scroll craft')
    const log = store.events(project.id).map((e) => e.message)
    expect(log.some((m) => /Skills refused/.test(m) && m.includes('gsap core'))).toBe(true)
  })

  it('still offers a mandatory skill that does not match, and still respects the token budget', async () => {
    await dispatch([
      skill('ponytail', 'Lazy senior developer mode.'),
      skill('gsap-timeline', 'Animation sequencing and timelines.')
    ], { contextBudget: 60 })
    const prompt = sent[0]
    // The mandatory skill is present; the task is too big for anything else.
    expect(prompt).toContain('ponytail')
    expect(prompt).not.toContain('gsap timeline')
  })
})
