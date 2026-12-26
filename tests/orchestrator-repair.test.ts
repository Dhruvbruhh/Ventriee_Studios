import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { git } from './fixtures/git'

/** A fake CLI worker that repairs the project's broken state when asked to. */
vi.mock('../src/main/engines/engines', () => ({
  isCliEngine: () => true,
  modelFor: () => 'test-model',
  connectorEnv: () => ({}),
  detectProviders: async () => [],
  runEngine: async (opts: { cwd: string }) => {
    const fs = await import('node:fs')
    // The only thing wrong with the project is a file its own test script rejects.
    const broken = `${opts.cwd}/broken.txt`
    if (fs.existsSync(broken)) fs.rmSync(broken)
    const page = `${opts.cwd}/index.html`
    if (fs.existsSync(page)) fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('<img src="a.png">', '<img src="a.png" alt="The gym floor" width="10" height="10">'))
    return { ok: true, text: 'Removed broken.txt and confirmed the project test script passes.', inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'fake' }
  },
  plannerFollowUp: async () => null
}))
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import { WorktreeService } from '../src/main/orchestration/worktrees'
import type { RepairReport } from '../src/main/orchestration/repair'
import type { Agent, Job } from '../src/shared/types'
import { withSquad } from './fixtures/squad'

/** A project whose own test script fails while broken.txt exists. */
function makeProject() {
  const data = mkdtempSync(join(tmpdir(), 'ventriee-repairorch-'))
  const root = mkdtempSync(join(tmpdir(), 'ventriee-repairroot-'))
  writeFileSync(join(root, 'readme.txt'), 'hi\n')
  writeFileSync(join(root, 'broken.txt'), 'this file should not exist\n')
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    name: 'p', version: '1.0.0', private: true,
    scripts: { test: "node -e \"process.exit(require('fs').existsSync('broken.txt') ? 1 : 0)\"" }
  }))
  git(root, 'init', '--quiet'); git(root, 'config', 'core.autocrlf', 'false'); git(root, 'add', '-A'); git(root, 'commit', '--quiet', '-m', 'init')
  const store = withSquad(new Store(join(data, 'ventriee.db')))
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, data), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {},
    models: () => [], providerConfigs: () => [], worktrees: new WorktreeService(data)
  })
  const project = store.createProject({ name: 'P', path: root, description: '' })
  const o = orchestrator as unknown as {
    hire: (p: unknown, role: string, roster: Agent[]) => Agent
    repairProject: (job: Job, p: unknown) => Promise<RepairReport | null>
  }
  o.hire(project, 'backend', [])
  store.insertJob({ id: 'job_1', projectId: project.id, instruction: 'x', status: 'running', planSource: 'heuristic', createdAt: Date.now(), updatedAt: Date.now(), error: null })
  return { root, store, orchestrator: o, project, job: store.jobs()[0] }
}

describe('self-repair on the delivered project', { timeout: 90_000 }, () => {
  it('turns a failing project test into a fix task and proves the fix by rerunning it', async () => {
    const { root, store, orchestrator, project, job } = makeProject()
    const report = await orchestrator.repairProject(job, project)
    expect(report).not.toBeNull()
    expect(report!.ran).toBe(true)
    expect(report!.ok).toBe(true)
    expect(report!.fixed).toEqual(['npm run test'])
    expect(existsSync(join(root, 'broken.txt'))).toBe(false)
    // The fix was a real task with the failing output as its evidence.
    const fix = store.tasks(project.id).find((t) => t.phase === 'fix')
    expect(fix?.title).toBe('Fix: npm run test fails')
    expect(store.events(project.id, 200).map((e) => e.message).join('\n')).toContain('now pass')
  })

  it('does nothing when the owner turned the repair pass off', async () => {
    const { store, orchestrator, project, job, root } = makeProject()
    store.saveSettings({ selfRepair: false })
    const report = await orchestrator.repairProject(job, project)
    expect(report).toBeNull()
    expect(existsSync(join(root, 'broken.txt'))).toBe(true)
    expect(store.tasks(project.id)).toHaveLength(0)
  })

  it('reports what still fails instead of claiming the project is finished', async () => {
    const { store, orchestrator, project, job, root } = makeProject()
    // A check the fake worker cannot fix by deleting one file.
    writeFileSync(join(root, 'package.json'), JSON.stringify({
      name: 'p', version: '1.0.0', private: true, scripts: { test: 'node -e "process.exit(1)"' }
    }))
    store.saveSettings({ selfRepairRounds: 1 })
    const report = await orchestrator.repairProject(job, project)
    expect(report!.ok).toBe(false)
    expect(report!.stillFailing.join('\n')).toContain('npm run test')
    expect(report!.summary).toContain('Still failing')
  })

  it('repairs a fault the build brought in and leaves an older one alone', async () => {
    const { store, orchestrator, project, job, root } = makeProject()
    rmSync(join(root, 'broken.txt'))
    writeFileSync(join(root, 'index.html'), '<html lang="en"><head><title>Gym</title></head><body><h1>Gym</h1><img src="a.png"></body></html>')
    writeFileSync(join(root, 'old.html'), '<html><head><title>Old</title></head><body><h1>Old</h1></body></html>')
    git(root, 'add', '-A'); git(root, 'commit', '--quiet', '-m', 'site')
    store.db.kvSet(`gatesBefore:${project.id}`, JSON.stringify(['accessibility: old.html: <html> without lang']))
    const report = await orchestrator.repairProject(job, project)
    expect(report!.fixed).toEqual(['site quality checks'])
    expect(report!.ok).toBe(true)
    const fix = store.tasks(project.id).find((t) => t.phase === 'fix')!
    expect(fix.description).toContain('index.html: <img> without alt')
    expect(fix.description).not.toContain('old.html')
    expect(readFileSync(join(root, 'index.html'), 'utf8')).toContain('The gym floor')
  })
})
