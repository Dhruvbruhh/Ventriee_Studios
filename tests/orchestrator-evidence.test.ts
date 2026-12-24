import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import type { Task } from '../src/shared/types'
import { withSquad } from './fixtures/squad'

/**
 * The evidence check must attribute only files inside the worker's claimed scope,
 * so a concurrent writer's changes cannot pass a task that wrote nothing.
 */
function makeTask(role: string): Task {
  return {
    id: 'tsk_1',
    projectId: 'prj_1',
    parentId: null,
    title: 't',
    description: '',
    acceptance: '',
    role,
    agentId: 'agt_1',
    status: 'running',
    dependsOn: [],
    output: '',
    review: '',
    attempts: 0,
    phase: 'build',
    engine: null,
    model: null,
    endpoint: null,
    routedBy: null,
    createdAt: Date.now(),
    updatedAt: Date.now()
  }
}

function orchestrator(): Orchestrator {
  const userData = mkdtempSync(join(tmpdir(), 'ventriee-evidence-'))
  const store = withSquad(new Store(join(userData, 'ventriee.db')))
  return new Orchestrator({
    store,
    memory: new MemoryService(store, userData),
    creds: new Credentials(store.db),
    emit: new EventEmitter(),
    notify: () => {},
    models: () => [],
    providerConfigs: () => []
  })
}

const check = (o: Orchestrator, task: Task, beforeFiles: Record<string, number>, afterFiles: Record<string, number>, output: string, written: string[] = [], alone = false) =>
  (o as unknown as {
    checkEvidence: (
      task: Task,
      before: { files: Map<string, number>; git: string },
      after: { files: Map<string, number>; git: string },
      output: string,
      written?: string[],
      alone?: boolean
    ) => { passed: boolean; changed: string[]; removed: string[] }
  }).checkEvidence(
    task,
    { files: new Map(Object.entries(beforeFiles)), git: '' },
    { files: new Map(Object.entries(afterFiles)), git: '' },
    output,
    written,
    alone
  )

describe('evidence scoping', () => {
  it('counts only files inside the frontend scope', () => {
    const o = orchestrator()
    const r = check(o, makeTask('frontend'), {}, { 'src/app.ts': 1, 'server/api.ts': 1 }, 'built the app and verified it. summary summary summary summary summary')
    expect(r.passed).toBe(true)
    expect(r.changed).toEqual(['src/app.ts'])
  })

  it('fails a frontend task whose only change is in another scope', () => {
    const o = orchestrator()
    const r = check(o, makeTask('frontend'), {}, { 'server/api.ts': 1 }, 'typed for an hour with nothing to show. summary summary summary summary')
    expect(r.passed).toBe(false)
    expect(r.changed).toEqual([])
  })

  it('counts a file the studio wrote from the task answer even outside its scope (a QA report in docs/)', () => {
    const o = orchestrator()
    const r = check(o, makeTask('frontend'), {}, { 'docs/qa-report.md': 3, 'server/other.ts': 3 }, 'wrote the report with every finding listed. summary summary summary summary', ['docs/qa-report.md'])
    expect(r.passed).toBe(true)
    expect(r.changed).toEqual(['docs/qa-report.md'])
  })

  it('counts page folders no role owns, and everything when nobody else was writing', () => {
    const files = { 'rooms/index.html': 1, 'assets/booking.js': 1 }
    const said = 'built the rooms page and the booking script, checked both. summary summary'
    expect(check(orchestrator(), makeTask('frontend'), {}, files, said).changed).toEqual(['rooms/index.html'])
    expect(check(orchestrator(), makeTask('frontend'), {}, files, said, [], true).changed).toEqual(['rooms/index.html', 'assets/booking.js'])
  })

  it('accepts a retry that changes nothing only when its work is already merged', () => {
    const o = orchestrator(), report = 'Checked the sign-in flow and found nothing left to fix here.'
    expect(check(o, makeTask('frontend'), {}, {}, report).passed).toBe(false)
    ;(o as unknown as { landed: Set<string> }).landed.add('tsk_1')
    expect(check(o, makeTask('frontend'), {}, {}, report).passed).toBe(true)
  })

  it('counts root-level shared files for any writer', () => {
    const o = orchestrator()
    const r = check(o, makeTask('frontend'), {}, { 'package.json': 2 }, 'added deps to the manifest and resolved them. summary summary summary summary')
    expect(r.passed).toBe(true)
    expect(r.changed).toEqual(['package.json'])
  })

  it('fixer with star scope counts every change', () => {
    const o = orchestrator()
    const r = check(o, makeTask('fixer'), {}, { 'server/api.ts': 1, 'src/app.ts': 2 }, 'fixed both files and reran the suite. summary summary summary summary summary')
    expect(r.passed).toBe(true)
    expect(r.changed.sort()).toEqual(['server/api.ts', 'src/app.ts'])
  })

  it('does not scope analysis roles', () => {
    const o = orchestrator()
    const r = check(o, makeTask('researcher'), {}, { 'docs/notes.md': 1, 'server/api.ts': 2 }, 'findings compiled and delivered. summary summary summary summary summary')
    expect(r.passed).toBe(true)
    expect(r.changed.length).toBe(2)
  })
})

describe('evidence in a git workspace', () => {
  const run = (o: Orchestrator, task: Task, before: Record<string, number>, after: Record<string, number>, git: string) =>
    (o as unknown as { checkEvidence: (t: Task, b: { files: Map<string, number>; git: string }, a: { files: Map<string, number>; git: string; repo?: boolean }, out: string, w: string[], alone: boolean) => { passed: boolean; changed: string[] } })
      .checkEvidence(task, { files: new Map(Object.entries(before)), git: '' }, { files: new Map(Object.entries(after)), git, repo: true }, 'did the work and checked it with the build. summary summary', [], true)

  it('leaves out files git ignores, such as a build cache', () => {
    const r = run(orchestrator(), makeTask('frontend'), { 'a.ts': 1 }, { 'a.ts': 1, '.wrangler/cache.json': 2 }, '')
    expect(r.passed).toBe(false)
    expect(r.changed).toEqual([])
  })

  it('counts what an earlier attempt of the task changed when the retry has nothing left to edit', () => {
    const o = orchestrator()
    ;(o as unknown as { dirtyAtStart: Map<string, string[]> }).dirtyAtStart.set('tsk_1', ['docs/'])
    const r = run(o, makeTask('frontend'), { 'a.ts': 5, [join('src', 'phones.ts')]: 5 }, { 'a.ts': 5, [join('src', 'phones.ts')]: 5, '.wrangler/c.json': 9 }, ' M a.ts\n?? docs/\n?? src/phones.ts')
    expect(r.passed).toBe(true)
    expect(r.changed.sort()).toEqual(['a.ts', 'src/phones.ts'])
  })
})

it('remembers what was already changed before a task started across a studio restart', () => {
  const userData = mkdtempSync(join(tmpdir(), 'ventriee-evidence-'))
  const store = withSquad(new Store(join(userData, 'ventriee.db')))
  const make = () => new Orchestrator({ store, memory: new MemoryService(store, userData), creds: new Credentials(store.db), emit: new EventEmitter(), notify: () => {}, models: () => [], providerConfigs: () => [] })
  type B = { startBaseline: (id: string, git?: string) => string[] }
  expect((make() as unknown as B).startBaseline('tsk_9', '?? docs/\n M a.ts')).toEqual(['docs/', 'a.ts'])
  expect((make() as unknown as B).startBaseline('tsk_9', ' M a.ts\n M b.ts')).toEqual(['docs/', 'a.ts'])
})
