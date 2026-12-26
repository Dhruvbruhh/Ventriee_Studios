import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectChecks, runChecks } from '../src/main/checks/checkGate'
import {
  findingsFromChecks,
  gateOf,
  repairRole,
  repairSummary,
  selfRepair,
  tasksFromFindings,
  withVisual,
  type RepairPorts,
  type RepairTask
} from '../src/main/orchestration/repair'

const dir = () => mkdtempSync(join(tmpdir(), 'ventriee-repair-'))
const pkg = (root: string, scripts: Record<string, string>) =>
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'x', scripts }))

/** A check outcome, shaped the way runChecks returns it. */
const outcome = (runs: Array<[string, boolean, string]>) => ({
  ran: true,
  ok: !runs.some(([, ok]) => !ok),
  runs: runs.map(([label, ok, detail]) => ({ label, ok, detail })),
  reason: runs.filter(([, ok]) => !ok).map(([label]) => `${label} failed`).join(', ') || 'passed'
})

describe('repair scope for the project checks', () => {
  it('includes the project test script after delivery but not before merge', () => {
    const root = dir()
    pkg(root, { typecheck: 'tsc --noEmit', build: 'vite build', test: 'vitest run', dev: 'vite' })
    expect(detectChecks(root, 'merge').map((c) => c.label)).toEqual(['npm run typecheck', 'npm run build'])
    expect(detectChecks(root, 'repair').map((c) => c.label)).toEqual(['npm run typecheck', 'npm run build', 'npm run test'])
  })

  it('says so when a repair run has nothing to run', async () => {
    const result = await runChecks(dir(), async () => ({ ok: true, out: '' }), 1000, 'repair')
    expect(result).toMatchObject({ ran: false, ok: true, runs: [] })
    expect(result.reason).toContain('typecheck, build or test')
  })

  it('runs the test command in a repair pass', async () => {
    const root = dir()
    pkg(root, { test: 'vitest run' })
    const calls: string[] = []
    const result = await runChecks(root, async (command, args) => {
      calls.push(`${command} ${args.join(' ')}`)
      return { ok: false, out: '1 test failed' }
    }, 1000, 'repair')
    expect(calls).toEqual(['npm run test'])
    expect(result.ok).toBe(false)
  })
})

describe('turning failing checks into fix tasks', () => {
  it('names the gate a check belongs to', () => {
    expect(gateOf('npm run typecheck')).toBe('typecheck')
    expect(gateOf('npm run test')).toBe('tests')
    expect(gateOf('npm run build')).toBe('build')
    expect(gateOf('cargo check')).toBe('typecheck')
    expect(gateOf('go build ./...')).toBe('build')
    expect(gateOf('something else')).toBe('check')
  })

  it('carries each failure’s own output as evidence and ignores passes', () => {
    const findings = findingsFromChecks(outcome([
      ['npm run typecheck', false, "src/a.ts(3,7): error TS2322: Type 'x' is not assignable\nmore"],
      ['npm run build', true, 'ok']
    ]))
    expect(findings).toHaveLength(1)
    expect(findings[0].label).toBe('npm run typecheck')
    expect(findings[0].title).toContain('TS2322')
    expect(findings[0].evidence).toContain('more')
  })

  it('does not claim an empty output is a pass, and caps a huge one', () => {
    const [empty] = findingsFromChecks(outcome([['npm run test', false, '   ']]))
    expect(empty.evidence).toContain('produced no output')
    const [huge] = findingsFromChecks(outcome([['npm run test', false, 'x'.repeat(50_000)]]))
    expect(huge.evidence.length).toBe(2000)
  })

  it('leaves the check alone: the brief forbids weakening a test', () => {
    const [task] = tasksFromFindings(findingsFromChecks(outcome([['npm run test', false, 'boom']])), 2, ['backend'])
    expect(task.description).toContain('Do not delete, skip or weaken a test')
    expect(task.description).toContain('Do not delete, skip or weaken a test, and do not change the command')
    expect(task.acceptance).toContain('npm run test')
    expect(task.phase).toBe('fix')
    expect(task.role).toBe('backend')
  })

  it('states how many attempts are left so the worker does not redesign the project', () => {
    const findings = findingsFromChecks(outcome([['npm run build', false, 'boom']]))
    expect(tasksFromFindings(findings, 1, ['backend'])[0].description).toContain('is 1 attempt')
    expect(tasksFromFindings(findings, 3, ['backend'])[0].description).toContain('are 3 attempts')
  })

  it('picks a worker the project actually has', () => {
    expect(repairRole('npm run typecheck', ['design', 'backend'])).toBe('backend')
    expect(repairRole('npm run typecheck', ['design', 'assistant'])).toBe('assistant')
    expect(repairRole('npm run typecheck', ['design'])).toBe('design')
    expect(repairRole('npm run typecheck', [])).toBe('assistant')
  })

  it('routes a render problem to the frontend worker, not the backend', () => {
    expect(gateOf('visual QA')).toBe('visual')
    expect(repairRole('visual QA', ['backend', 'frontend'])).toBe('frontend')
    expect(repairRole('visual QA', ['backend'])).toBe('backend')
    const [task] = tasksFromFindings(findingsFromChecks(withVisual(outcome([['npm run test', true, '']]), ['Desktop screenshot failed: timeout'])), 2, ['frontend'])
    expect(task.title).toBe('Fix: visual QA fails')
    expect(task.description).toContain('renders with problems')
    expect(task.role).toBe('frontend')
  })

  it('folds visual problems into the check result without pretending a pass', () => {
    const clean = withVisual(outcome([['npm run test', true, 'ok']]), [])
    expect(clean.ok).toBe(true)
    const dirty = withVisual(outcome([['npm run test', true, 'ok']]), ['Console error: boom'])
    expect(dirty.ok).toBe(false)
    expect(dirty.reason).toBe('visual QA failed')
    expect(findingsFromChecks(dirty)).toHaveLength(1)
  })

  it('treats a broken page as a real failure even when the project has no command checks', () => {
    const none = { ran: false, ok: true, runs: [], reason: 'the project declares no checks' }
    const dirty = withVisual(none, ['Page body is nearly empty'])
    expect(dirty.ran).toBe(true)
    expect(dirty.ok).toBe(false)
  })
})

describe('the self-repair loop', () => {
  /** A fake project whose checks fail until the fake worker has run. */
  const ports = (script: Array<'fail' | 'pass'>): RepairPorts & { queues: RepairTask[][]; checks: number } => {
    let n = 0
    const state = {
      queues: [] as RepairTask[][],
      checks: 0,
      roles: () => ['backend'],
      stopped: () => false,
      check: async () => { state.checks++; return outcome([['npm run typecheck', script[Math.min(n, script.length - 1)] === 'pass', `error TS2322 in ${'abcdef'[n]}.ts`]]) },
      fix: async (tasks: RepairTask[]) => { state.queues.push(tasks); n++; return tasks.length }
    }
    return state
  }

  it('runs the checks, fixes what failed, and proves the fix by running them again', async () => {
    const p = ports(['fail', 'pass'])
    const report = await selfRepair(p)
    expect(report).toMatchObject({ ran: true, ok: true, rounds: 1, fixed: ['npm run typecheck'] })
    expect(p.queues[0][0].title).toContain('typecheck')
    expect(report.summary).toContain('now pass')
  })

  it('dispatches nothing when the delivered project already passes', async () => {
    const p = ports(['pass'])
    const report = await selfRepair(p)
    expect(report).toMatchObject({ ok: true, rounds: 0, fixed: [] })
    expect(p.queues).toHaveLength(0)
    expect(report.summary).toContain('all passed')
  })

  it('stops at the round limit and reports exactly what still fails', async () => {
    const p = ports(['fail'])
    const report = await selfRepair(p, 2)
    expect(report.ok).toBe(false)
    expect(report.rounds).toBe(2)
    expect(report.stillFailing[0]).toContain('npm run typecheck')
    expect(report.summary).toContain('Still failing')
    expect(report.summary).toContain('(2 of 2)')
  })

  it('keeps a check that passed out of the still-failing list', async () => {
    let n = 0
    const p = ports(['pass'])
    p.check = async () => outcome([['npm run typecheck', true, ''], ['npm run test', n++ === 0 ? false : true, 'boom']])
    const report = await selfRepair(p, 2)
    expect(report.ok).toBe(true)
    expect(report.fixed).toEqual(['npm run test'])
    expect(report.stillFailing).toEqual([])
  })

  it('says there was nothing to run rather than claiming a pass', async () => {
    const report = await selfRepair({ check: async () => ({ ran: false, ok: true, runs: [], reason: 'the project declares no checks' }), fix: async () => 0, roles: () => [], stopped: () => false })
    expect(report).toMatchObject({ ran: false, ok: true, rounds: 0 })
    expect(report.summary).toContain('No automatic repair')
    expect(report.summary).toContain('no checks')
  })

  it('stops when the owner stops the run instead of queueing more work', async () => {
    const p = ports(['fail'])
    p.stopped = () => true
    const report = await selfRepair(p)
    expect(p.queues).toHaveLength(0)
    expect(report.ok).toBe(false)
    expect(report.why).toContain('stopped')
  })

  it('never throws: a check that throws and a queue that throws both end in a report', async () => {
    const thrown = await selfRepair({ check: async () => { throw new Error('npm missing') }, fix: async () => 0, roles: () => [], stopped: () => false })
    expect(thrown.ran).toBe(false)
    expect(thrown.summary).toContain('npm missing')

    const bad = ports(['fail'])
    bad.fix = async () => { throw new Error('database is locked') }
    const report = await selfRepair(bad)
    expect(report.ok).toBe(false)
    expect(report.why).toContain('database is locked')
    expect(report.summary).toContain('database is locked')
  })

  it('stops early when a repair leaves the failure exactly as it was', async () => {
    const p = ports(['fail'])
    p.check = async () => outcome([['npm run build', false, `'vite' is not recognized (took ${12 + p.queues.length}ms)`]])
    const report = await selfRepair(p, 3)
    expect(p.queues).toHaveLength(1)
    expect(report.why).toContain('changed nothing')
  })

  it('keeps going while fewer tests fail each round', async () => {
    const p = ports(['fail'])
    p.check = async () => outcome([['npm run test', p.queues.length >= 2, `${5 - p.queues.length} tests failed`]])
    expect(await selfRepair(p, 3)).toMatchObject({ ok: true, rounds: 2 })
  })

  it('treats a nonsense round count as the default instead of running forever', async () => {
    const p = ports(['fail'])
    const report = await selfRepair(p, Number.NaN)
    expect(report.rounds).toBe(3)
  })

  it('reports a fix that did not fix anything without claiming progress', async () => {
    const p = ports(['fail'])
    const report = await selfRepair(p, 1)
    expect(report.fixed).toEqual([])
    expect(report.summary).not.toContain('Fixed:')
    expect(report.summary).toContain('every round was used')
  })
})

describe('the summary a run log keeps', () => {
  const base = { ran: true, ok: true, rounds: 1, fixed: ['npm run test'], stillFailing: [], why: '' }
  it('counts fixed checks in words', () => {
    expect(repairSummary({ ...base, fixed: ['npm run test', 'npm run build'] })).toContain('npm run test and npm run build')
    expect(repairSummary(base)).toContain('was fixed in 1 round')
  })
})
