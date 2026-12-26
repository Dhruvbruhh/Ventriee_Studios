import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { git } from './fixtures/git'

/** A fake CLI worker that writes a file containing a copied block, as a bloated deliverable would. */
const BLOATED = [
  'const total = items.reduce((sum, item) => sum + item.price, 0)',
  'const tax = total * taxRate',
  'const shipping = total > freeShippingAt ? 0 : flatRate',
  'const grand = total + tax + shipping',
  'if (grand < 0) throw new Error("negative total")',
  'return formatMoney(grand, currency)'
].join('\n')

/** How many times the fake worker ran, so the mock can answer differently on the retry. */
let calls = 0
/** What the first attempt writes, when a test needs a specific deliverable. */
let firstDeliver: string | null = null

vi.mock('../src/main/engines/engines', () => ({
  isCliEngine: () => true,
  modelFor: () => 'test-model',
  connectorEnv: () => ({}),
  detectProviders: async () => [],
  runEngine: async (opts: { cwd: string }) => {
    // First attempt copies a block; the retry delivers the clean version, so the test
    // proves the gate blocks once and then lets repaired work through.
    calls++
    const delivered = join(opts.cwd, 'delivered.ts')
    if (calls === 1 && firstDeliver) writeFileSync(delivered, firstDeliver)
    // The retry finds its own first attempt in the folder and repairs it there.
    else if (existsSync(delivered)) writeFileSync(delivered, readFileSync(delivered, 'utf8').replace(/^function orphanHelper.*\n/, ''))
    else writeFileSync(join(opts.cwd, 'totals.ts'), calls === 1
      ? `${BLOATED}\nmid()\n${BLOATED}\n`
      : 'export const total = (items: number[]) => items.reduce((sum, p) => sum + p, 0)\n')
    return { ok: true, text: 'Wrote totals.ts. Verified by reading it back.', inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake' }
  },
  plannerFollowUp: async () => null
}))
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import { WorktreeService } from '../src/main/orchestration/worktrees'
import type { Agent, Job, Task } from '../src/shared/types'
import { withSquad } from './fixtures/squad'

async function runOne(task: Partial<Task> = {}) {
  const data = mkdtempSync(join(tmpdir(), 'ventriee-leanorch-'))
  const root = mkdtempSync(join(tmpdir(), 'ventriee-leanroot-'))
  writeFileSync(join(root, 'readme.txt'), 'hi\n')
  git(root, 'init', '--quiet'); git(root, 'config', 'core.autocrlf', 'false'); git(root, 'add', '-A'); git(root, 'commit', '--quiet', '-m', 'init')
  const store = withSquad(new Store(join(data, 'ventriee.db')))
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, data), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {},
    models: () => [], providerConfigs: () => [], worktrees: new WorktreeService(data)
  })
  const project = store.createProject({ name: 'P', path: root, description: '' })
  const o = orchestrator as unknown as { hire: (p: unknown, role: string, roster: Agent[]) => Agent; runQueue: (job: Job, p: unknown) => Promise<string> }
  const agent = o.hire(project, 'backend', [])
  store.insertTask({ id: 'tsk_1', projectId: project.id, parentId: null, title: 'task 1', description: 'd', acceptance: 'a', role: 'backend', agentId: agent.id,
    status: 'ready', dependsOn: [], output: '', review: '', attempts: 0, phase: 'build', engine: null, model: null, endpoint: null, routedBy: null, createdAt: Date.now(), updatedAt: Date.now(), ...task } as Task)
  store.insertJob({ id: 'job_1', projectId: project.id, instruction: 'x', status: 'running', planSource: 'heuristic', createdAt: Date.now(), updatedAt: Date.now(), error: null })
  await o.runQueue(store.jobs()[0], project)
  return { root, tasks: store.tasks(project.id), log: store.events(project.id, 200).map((e) => e.message), messages: store.messages(project.id) }
}

describe('lean-code gate in the orchestrator', { timeout: 90_000 }, () => {
  it('blocks a duplicated deliverable, then lets the repaired retry through', async () => {
    const { root, tasks, log, messages } = await runOne()
    expect(log.some((m) => m.includes('lean check: 1 blocking'))).toBe(true)
    const request = messages.find((m) => m.type === 'request')
    expect(request?.content).toContain('avoidable bloat')
    expect(request?.content).toContain('6 lines repeat totals.ts:1')
    // The retry delivered a clean file, which merged into the project.
    expect(readFileSync(join(root, 'totals.ts'), 'utf8')).toContain('export const total')
    expect(tasks[0].status).not.toBe('rework')
    expect(git(root, 'status', '--porcelain')).toBe('')
  })

  it('blocks a dead helper the whole project never calls, using the real project tree', async () => {
    calls = 0
    firstDeliver = 'function orphanHelper(value: number) { return value * 3 }\nexport const keep = 1\n'
    const { root, tasks, log, messages } = await runOne({ difficulty: 'low' })
    firstDeliver = null
    expect(log.some((m) => m.includes('nothing in the project uses it'))).toBe(true)
    expect(messages.find((m) => m.type === 'request')?.content).toContain('nothing in the project uses it')
    // The retry continued from the first attempt's file, so only the helper is gone.
    expect(log.some((m) => m.includes('continues from its last attempt'))).toBe(true)
    expect(readFileSync(join(root, 'delivered.ts'), 'utf8')).toBe('export const keep = 1\n')
    expect(tasks[0].status).toBe('done')
  })
})
