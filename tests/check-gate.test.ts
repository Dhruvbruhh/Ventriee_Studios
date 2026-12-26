import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkFailure, detectChecks, runChecks } from '../src/main/checks/checkGate'

const dir = () => mkdtempSync(join(tmpdir(), 'ventriee-gate-'))
const pkg = (root: string, scripts: Record<string, string>) => writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'x', scripts }))

/** A fake runner: records the calls and answers by command label. */
const fake = (results: Record<string, { ok: boolean; out: string }>) => {
  const calls: string[] = []
  const exec = async (command: string, args: string[], _cwd: string, _timeout: number) => {
    const label = `${command} ${args.join(' ')}`
    calls.push(label)
    return results[label] ?? { ok: true, out: '' }
  }
  return { calls, exec }
}

describe('project checks before merge', () => {
  it('reads only the scripts the project actually declares', () => {
    const root = dir()
    pkg(root, { typecheck: 'tsc --noEmit', test: 'vitest run', dev: 'vite' })
    expect(detectChecks(root).map((c) => c.label)).toEqual(['npm run typecheck'])
    pkg(root, { build: 'tsc' })
    expect(detectChecks(root).map((c) => c.label)).toEqual(['npm run build'])
    expect(detectChecks(dir())).toEqual([])
  })

  it('ignores an empty script and a manifest that is not JSON', () => {
    const root = dir()
    pkg(root, { typecheck: '   ', build: 'tsc' })
    expect(detectChecks(root).map((c) => c.label)).toEqual(['npm run build'])
    writeFileSync(join(root, 'package.json'), '{ nope')
    expect(detectChecks(root)).toEqual([])
  })

  it('detects cargo and go from their own manifests', () => {
    const root = dir()
    writeFileSync(join(root, 'Cargo.toml'), '[package]\n')
    mkdirSync(join(root, 'sub'))
    writeFileSync(join(root, 'go.mod'), 'module x\n')
    expect(detectChecks(root).map((c) => c.label)).toEqual(['cargo check', 'go build'])
  })

  it('runs a check again when the internet failed it, and only then', async () => {
    const root = dir()
    pkg(root, { build: 'next build' })
    const answering = (outs: string[]) => {
      let n = 0
      return { count: () => n, exec: async () => { const out = outs[Math.min(n++, outs.length - 1)]; return { ok: !out, out } } }
    }
    const font = "TypeError: Cannot read properties of null (reading '1')\n    at C:\\site\\node_modules\\next\\dist\\compiled\\@next\\font\\dist\\google\\loader.js:122:78"
    const blip = answering([font, ''])
    expect((await runChecks(root, blip.exec)).ok).toBe(true)
    const down = answering([font])
    expect((await runChecks(root, down.exec)).ok).toBe(false)
    expect(down.count()).toBe(3)
    const broken = answering(['Type error: x is not a string'])
    expect((await runChecks(root, broken.exec)).ok).toBe(false)
    expect(broken.count()).toBe(1)
  })

  it('runs each check in the given workspace and reports a pass', async () => {
    const root = dir()
    pkg(root, { typecheck: 'tsc --noEmit', build: 'vite build' })
    const f = fake({ 'npm run typecheck': { ok: true, out: 'ok' }, 'npm run build': { ok: true, out: 'built' } })
    const outcome = await runChecks(root, f.exec)
    expect(outcome).toMatchObject({ ran: true, ok: true })
    expect(outcome.reason).toBe('npm run typecheck and npm run build passed')
    expect(f.calls).toEqual(['npm run typecheck', 'npm run build'])
  })

  it('stops at the first failure and keeps its output for the rework', async () => {
    const root = dir()
    pkg(root, { typecheck: 'tsc --noEmit', build: 'vite build' })
    const f = fake({ 'npm run typecheck': { ok: false, out: "src/a.ts(3,7): error TS2322: Type 'x' is not assignable" } })
    const outcome = await runChecks(root, f.exec)
    expect(outcome.ok).toBe(false)
    expect(outcome.reason).toBe('npm run typecheck failed')
    expect(f.calls).toEqual(['npm run typecheck'])
    expect(checkFailure(outcome)).toContain('TS2322')
  })

  it('treats a check that throws as a failure, not a pass', async () => {
    const root = dir()
    pkg(root, { build: 'vite build' })
    const outcome = await runChecks(root, async () => { throw new Error('npm not found') })
    expect(outcome.ok).toBe(false)
    expect(checkFailure(outcome)).toContain('npm not found')
  })

  it('says so instead of claiming a pass when there is nothing to run', async () => {
    const outcome = await runChecks(dir())
    expect(outcome).toMatchObject({ ran: false, ok: true, runs: [] })
    expect(outcome.reason).toContain('no typecheck or build')
  })
})
