import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectChecks, runChecks } from '../src/main/checks/checkGate'

const dir = () => mkdtempSync(join(tmpdir(), 'ventriee-derived-'))
/** Only these executables exist, as far as the derivation is concerned. */
const lookupWith = (...names: string[]) => (name: string) => (names.includes(name) ? `/bin/${name}` : null)
const none = lookupWith()

const labels = (root: string, scope: 'merge' | 'repair' = 'repair', lookup = lookupWith('node', 'python')) =>
  detectChecks(root, scope, lookup).map((c) => c.label)

describe('R27 derived checks for a project with no scripts', () => {
  it('runs tsc only when a tsconfig and the installed compiler are both there', () => {
    const root = dir()
    writeFileSync(join(root, 'tsconfig.json'), '{}')
    expect(labels(root)).toEqual([])
    mkdirSync(join(root, 'node_modules', 'typescript', 'bin'), { recursive: true })
    writeFileSync(join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '')
    expect(labels(root)).toEqual(['tsc --noEmit -p tsconfig.json'])
    expect(detectChecks(root, 'repair', none)).toEqual([])
    // A project with its own scripts is never second-guessed.
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { build: 'vite build' } }))
    expect(labels(root)).toEqual(['npm run build'])
  })

  it('syntax-checks plain CommonJS and module files', () => {
    const root = dir()
    writeFileSync(join(root, 'a.cjs'), 'module.exports = 1\n')
    writeFileSync(join(root, 'b.mjs'), 'export default 1\n')
    writeFileSync(join(root, 'c.js'), 'const x = require("x")\n')
    writeFileSync(join(root, 'd.js'), 'import fs from "node:fs"\n')
    expect(labels(root)).toEqual(['node --check a.cjs', 'node --check b.mjs', 'node --check c.js'])
  })

  it('treats .js as ES modules when the manifest says so', () => {
    const root = dir()
    writeFileSync(join(root, 'package.json'), JSON.stringify({ type: 'module' }))
    writeFileSync(join(root, 'e.js'), 'import fs from "node:fs"\n')
    expect(labels(root)).toEqual(['node --check e.js'])
  })

  it('checks python syntax without writing bytecode', () => {
    const root = dir()
    writeFileSync(join(root, 'main.py'), 'def f():\n    return 1\n')
    writeFileSync(join(root, 'other.py'), 'x = 1\n')
    const checks = detectChecks(root, 'repair', lookupWith('python3'))
    expect(checks).toHaveLength(1)
    expect(checks[0].command).toBe('/bin/python3')
    expect(checks[0].label).toBe('python syntax check (2 files)')
    expect(checks[0].args).toContain('main.py')
    expect(checks[0].args.join(' ')).not.toContain('py_compile')
  })

  it('derives nothing it cannot run', () => {
    const root = dir()
    writeFileSync(join(root, 'main.py'), 'x = 1\n')
    writeFileSync(join(root, 'a.cjs'), 'module.exports = 1\n')
    expect(detectChecks(root, 'repair', none)).toEqual([])
  })

  it('says plainly when nothing applies at all', async () => {
    const root = dir()
    writeFileSync(join(root, 'notes.md'), '# nothing to run\n')
    const outcome = await runChecks(root, undefined, 30_000, 'repair')
    expect(outcome).toMatchObject({ ran: false, ok: true, runs: [] })
    expect(outcome.reason).toContain('none could be derived')
  })

  it('keeps per-file checks to the post-delivery pass', () => {
    const root = dir()
    writeFileSync(join(root, 'a.cjs'), 'module.exports = 1\n')
    expect(labels(root, 'merge')).toEqual([])
    expect(labels(root, 'repair')).toEqual(['node --check a.cjs'])
  })

  it('really catches a syntax error with the real runners', async () => {
    const root = dir()
    writeFileSync(join(root, 'broken.cjs'), 'const = 1\n')
    const outcome = await runChecks(root, undefined, 60_000, 'repair')
    expect(outcome.ran).toBe(true)
    expect(outcome.ok).toBe(false)
    expect(outcome.runs[0].label).toBe('node --check broken.cjs')
    expect(outcome.runs[0].detail).not.toBe('')
  })
})
