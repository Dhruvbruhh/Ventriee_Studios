import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'

/** A fake CLI worker: writes its file and a failing typecheck script, as a broken deliverable would. */
vi.mock('../src/main/engines', () => ({
  isCliEngine: () => true,
  modelFor: () => 'test-model',
  connectorEnv: () => ({}),
  detectProviders: async () => [],
  runEngine: async (opts: { cwd: string }) => {
    writeFileSync(join(opts.cwd, 'a.txt'), 'broken\n')
    return { ok: true, text: 'Wrote a.txt, and added a typecheck script that fails. Verified by reading it back.', inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake' }
  },
  plannerFollowUp: async () => null
}))
import { Store } from '../src/main/store'
import { MemoryService } from '../src/main/memory'
import { Credentials } from '../src/main/credentials'
import { Orchestrator } from '../src/main/orchestrator'
import { WorktreeService } from '../src/main/worktrees'
import type { Agent, Job, Task } from '../src/shared/types'
import { withSquad } from './fixtures/squad'

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })

async function runOne(checkFails: boolean) {
  const data = mkdtempSync(join(tmpdir(), 'ventriee-gateorch-'))
  const root = mkdtempSync(join(tmpdir(), 'ventriee-gateroot-'))
  writeFileSync(join(root, 'readme.txt'), 'hi\n')
  // A project that declares its own check; the script exits 1 when the fake worker's file is present.
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    name: 'p', version: '1.0.0', private: true,
    scripts: { typecheck: checkFails ? 'node -e "process.exit(1)"' : 'node -e "process.exit(0)"' }
  }))
  git(root, 'init', '--quiet'); git(root, 'config', 'core.autocrlf', 'false'); git(root, 'add', '-A'); git(root, 'commit', '--quiet', '-m', 'init')
  const store = withSquad(new Store(join(data, 'ventriee.db')))
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, data), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {},
    isProjectOpen: () => true, models: () => [], providerConfigs: () => [], worktrees: new WorktreeService(data)
  })
  const project = store.createProject({ name: 'P', path: root, description: '' })
  const o = orchestrator as unknown as { hire: (p: unknown, role: string, roster: Agent[]) => Agent; runQueue: (job: Job, p: unknown) => Promise<string> }
  const agent = o.hire(project, 'backend', [])
  store.insertTask({ id: 'tsk_1', projectId: project.id, parentId: null, title: 'task 1', description: 'd', acceptance: 'a', role: 'backend', agentId: agent.id,
    status: 'ready', dependsOn: [], output: '', review: '', attempts: 0, phase: 'build', engine: null, model: null, endpoint: null, routedBy: null, createdAt: Date.now(), updatedAt: Date.now() } as Task)
  store.insertJob({ id: 'job_1', projectId: project.id, instruction: 'x', status: 'running', planSource: 'heuristic', createdAt: Date.now(), updatedAt: Date.now(), error: null })
  await o.runQueue(store.jobs()[0], project)
  return { root, tasks: store.tasks(project.id), log: store.events(project.id, 200).map((e) => e.message) }
}

describe('integration check before merge', { timeout: 90_000 }, () => {
  it('keeps work out of the project when its own typecheck fails, and sends it back', async () => {
    const { root, tasks, log } = await runOne(true)
    expect(existsSync(join(root, 'a.txt'))).toBe(false)
    expect(tasks[0].status).not.toBe('done')
    expect(tasks[0].review).toContain('Integration check failed')
    expect(log.some((m) => m.includes('Integration check: npm run typecheck failed'))).toBe(true)
    expect(git(root, 'status', '--porcelain')).toBe('')
  })

  it('merges when the project check passes', async () => {
    const { root, tasks } = await runOne(false)
    expect(readFileSync(join(root, 'a.txt'), 'utf8')).toBe('broken\n')
    expect(tasks[0].status).toBe('done')
  })
})
