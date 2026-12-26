import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { git } from './fixtures/git'
import { addedDependencies, DIFFICULTY_LINES, leanCheck, leanFailure, leanGate, parseDiff, porcelainPaths, OVERSIZE_LINES, type LeanFile } from '../src/main/checks/leanGate'

const file = (path: string, lines: string[], from = 1): LeanFile => ({
  path,
  added: lines.map((text, i) => ({ n: from + i, text }))
})

const pkgFile = (before: string | null, after: string): LeanFile => {
  const added = after.split(/\r?\n/)
  return { path: 'package.json', added: added.map((text, i) => ({ n: i + 1, text })), before, after }
}

/** Six distinct significant lines: one full duplication window. */
const BLOCK = [
  'const total = items.reduce((sum, item) => sum + item.price, 0)',
  'const tax = total * taxRate',
  'const shipping = total > freeShippingAt ? 0 : flatRate',
  'const grand = total + tax + shipping',
  'if (grand < 0) throw new Error("negative total")',
  'return formatMoney(grand, currency)'
]

describe('lean-code gate: duplication', () => {
  it('blocks the same six-line block added twice in one file', () => {
    const report = leanCheck([file('src/a.ts', [...BLOCK, 'done()', ...BLOCK])])
    expect(report.ok).toBe(false)
    expect(report.findings.filter((f) => f.rule === 'duplicate')).toHaveLength(1)
    expect(leanFailure(report)).toContain('repeat src/a.ts:1')
  })

  it('catches a helper copied into a second file', () => {
    const report = leanCheck([file('src/a.ts', BLOCK), file('src/b.ts', BLOCK)])
    expect(report.ok).toBe(false)
    expect(report.findings[0]).toMatchObject({ rule: 'duplicate', path: 'src/b.ts' })
  })

  it('mentions repeated lines in a test file without blocking the step', () => {
    const same = leanCheck([file('src/lib/validation.test.ts', [...BLOCK, 'done()', ...BLOCK])])
    expect(same.findings).toMatchObject([{ rule: 'duplicate', severity: 'advisory' }])
    expect(same.ok).toBe(true)
    expect(leanCheck([file('src/a.test.ts', BLOCK), file('src/a.ts', BLOCK)]).ok).toBe(true)
    expect(leanCheck([file('src/latest.ts', [...BLOCK, 'done()', ...BLOCK])]).ok).toBe(false)
  })

  it('mentions repeated markup, and still blocks logic copied inside a component', () => {
    const card = ['<div className="card">', '<h3 className="title">{item.name}</h3>', '<p className="text">{item.text}</p>', '<Link href="/contact" className="btn">', 'Book a free trial', '</Link>']
    expect(leanCheck([file('src/a.tsx', card), file('src/b.tsx', card)])).toMatchObject({ ok: true, findings: [{ rule: 'duplicate', severity: 'advisory' }] })
    expect(leanCheck([file('src/a.tsx', BLOCK), file('src/b.tsx', BLOCK)]).ok).toBe(false)
  })

  it('does not flag a five-line run, braces, or a coincidental keyword', () => {
    const short = BLOCK.slice(0, 5)
    expect(leanCheck([file('a.ts', [...short, '}', 'return', ...short])]).findings.filter((f) => f.rule === 'duplicate')).toEqual([])
  })

  it('normalises indentation, so a re-indented copy still counts as the same block', () => {
    const spaced = BLOCK.map((l) => `    ${l}  `)
    const report = leanCheck([file('a.ts', [...BLOCK, 'x()', ...spaced])])
    expect(report.findings.filter((f) => f.rule === 'duplicate')).toHaveLength(1)
  })
})

describe('lean-code gate: dead code, dependencies, size', () => {
  it('reports a private declaration nothing else in the change uses, as advisory', () => {
    const report = leanCheck([file('src/a.ts', ['function neverCalled(colour: string) {', '  return colour.toUpperCase()', '}'])])
    const dead = report.findings.find((f) => f.rule === 'dead-code')
    expect(dead).toMatchObject({ severity: 'advisory', line: 1 })
    expect(dead!.message).toContain('neverCalled')
    expect(report.ok).toBe(true)
  })

  it('stays quiet when the declaration is referenced later in the change, and for an export', () => {
    const report = leanCheck([file('src/a.ts', ['function helper(x: number) {', '  return x * 2', '}', 'export const out = helper(21)'])])
    expect(report.findings.filter((f) => f.rule === 'dead-code')).toEqual([])
  })

  it('names a new dependency the change never mentions, as advisory', () => {
    const report = leanCheck([pkgFile('{"dependencies":{"react":"^18.0.0"}}', '{"dependencies":{"react":"^18.0.0","lodash":"^4.17.21"}}')])
    const dep = report.findings.find((f) => f.rule === 'new-dependency')
    expect(dep).toMatchObject({ severity: 'advisory' })
    expect(dep!.message).toContain('lodash')
  })

  it('accepts a new dependency the change imports, and one the manifest already had', () => {
    const used = leanCheck([
      pkgFile('{}', '{"dependencies":{"zod":"^3.0.0"}}'),
      file('src/schema.ts', ["import { z } from 'zod'", 'export const schema = z.object({ name: z.string() })'])
    ])
    expect(used.findings.filter((f) => f.rule === 'new-dependency')).toEqual([])
    const existing = leanCheck([pkgFile('{"dependencies":{"react":"^18.0.0"}}', '{"dependencies":{"react":"^18.2.0"}}')])
    expect(existing.findings.filter((f) => f.rule === 'new-dependency')).toEqual([])
  })

  it('does not guess when either manifest is unreadable', () => {
    expect(addedDependencies('{ not json', '{"dependencies":{"x":"1.0.0"}}')).toEqual([])
    expect(addedDependencies('{}', 'not json')).toEqual([])
    expect(addedDependencies(null, '{"dependencies":{"x":"1.0.0"}}')).toEqual(['x'])
    expect(addedDependencies('{}', '{"version":"1.0.0"}')).toEqual([])
  })

  it('advises splitting an oversized change instead of failing it', () => {
    const lines = Array.from({ length: OVERSIZE_LINES + 1 }, (_, i) => `private const v${i} = compute(${i})`)
    const report = leanCheck([file('src/big.ts', lines)])
    const over = report.findings.find((f) => f.rule === 'oversized')
    expect(over).toMatchObject({ severity: 'advisory' })
    expect(over!.message).toContain(`${OVERSIZE_LINES + 1} lines`)
    expect(report.ok).toBe(true)
  })

  it('passes a small clean change with a summary that says so', () => {
    const report = leanCheck([file('src/a.ts', ['export const add = (a: number, b: number) => a + b'])])
    expect(report).toMatchObject({ ran: true, ok: true, findings: [] })
    expect(report.summary).toContain('no bloat found in 1 added line')
  })
})

describe('unified diff parsing', () => {
  const raw = [
    'diff --git a/src/a.ts b/src/a.ts',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1,2 +1,3 @@',
    ' keep',
    '+added one',
    '+added two',
    ' keep two',
    'diff --git a/gone.ts b/gone.ts',
    '--- a/gone.ts',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '-removed',
    'diff --git a/node_modules/x.js b/node_modules/x.js',
    '--- /dev/null',
    '+++ b/node_modules/x.js',
    '@@ -0,0 +1 @@',
    '+bundled'
  ].join('\n')

  it('keeps added lines with their new-file numbers', () => {
    expect(parseDiff(raw)).toEqual([{ path: 'src/a.ts', added: [{ n: 2, text: 'added one' }, { n: 3, text: 'added two' }] }])
  })

  it('drops deletions and node_modules', () => {
    const paths = parseDiff(raw).map((f) => f.path)
    expect(paths).not.toContain('gone.ts')
    expect(paths.some((p) => p.includes('node_modules'))).toBe(false)
  })
})

const repo = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'ventriee-lean-'))
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), body)
  }
  git(root, 'init', '--quiet'); git(root, 'config', 'core.autocrlf', 'false'); git(root, 'add', '-A'); git(root, 'commit', '--quiet', '-m', 'init')
  return root
}

describe('lean gate on a real workspace', () => {
  it('screens untracked files the studio wrote and blocks a duplicated block', async () => {
    const root = repo({ 'readme.txt': 'hi\n' })
    writeFileSync(join(root, 'page.ts'), `${BLOCK.join('\n')}\nmid()\n${BLOCK.join('\n')}\n`)
    const report = await leanGate(root)
    expect(report.ran).toBe(true)
    expect(report.ok).toBe(false)
    expect(report.findings[0]).toMatchObject({ rule: 'duplicate', path: 'page.ts' })
  })

  it('leaves out what was already changed or untracked before the task started', async () => {
    const root = repo({ 'readme.txt': 'hi\n' })
    mkdirSync(join(root, 'docs/research'), { recursive: true })
    writeFileSync(join(root, 'docs/research/notes.ts'), `${BLOCK.join('\n')}\nmid()\n${BLOCK.join('\n')}\n`)
    const start = porcelainPaths(git(root, "status", "--porcelain"))
    expect(start).toEqual(['docs/'])
    writeFileSync(join(root, 'page.ts'), 'export const page = 1\n')
    const report = await leanGate(root, { preexisting: start })
    expect(report.ok).toBe(true)
    expect(report.summary).not.toContain('2 file')
  })

  it('screens the working-tree diff of a tracked file', async () => {
    const root = repo({ 'a.ts': 'export const a = 1\n' })
    writeFileSync(join(root, 'a.ts'), 'export const a = 1\nfunction orphanHelper() { return 2 }\n')
    const report = await leanGate(root)
    expect(report.ran).toBe(true)
    expect(report.findings.find((f) => f.rule === 'dead-code')?.message).toContain('orphanHelper')
    expect(report.summary).toContain('lean check')
  })

  it('reports a pass with a reason instead of pretending when nothing changed', async () => {
    const report = await leanGate(repo({ 'a.ts': 'export const a = 1\n' }))
    expect(report).toMatchObject({ ran: true, ok: true, findings: [] })
    expect(report.summary).toContain('nothing to screen')
  })

  it('says it did not run outside a git repository', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ventriee-lean-plain-'))
    writeFileSync(join(root, 'a.ts'), 'x\n')
    const report = await leanGate(root)
    expect(report).toMatchObject({ ran: false, ok: true, findings: [] })
    expect(report.reason).toContain('not a Git repository')
  })

  it('says it did not run when the workspace is missing', async () => {
    const report = await leanGate(join(tmpdir(), 'ventriee-lean-absent-does-not-exist'))
    expect(report.ran).toBe(false)
    expect(report.reason).toContain('does not exist')
  })

  it('reads an added dependency from the previous manifest, not from the diff text', async () => {
    const root = repo({ 'package.json': JSON.stringify({ name: 'p', dependencies: { react: '^18.0.0' } }, null, 2) + '\n', 'a.ts': 'export const a = 1\n' })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'p', dependencies: { react: '^18.0.0', lodash: '^4.17.0' } }, null, 2) + '\n')
    const report = await leanGate(root)
    expect(report.findings.find((f) => f.rule === 'new-dependency')?.message).toContain('lodash')
  })

  it('ignores lockfiles, images and generated folders', async () => {
    const root = repo({ 'readme.txt': 'hi\n' })
    writeFileSync(join(root, 'package-lock.json'), `{"x":1}`)
    writeFileSync(join(root, 'logo.png'), 'binary-ish')
    const report = await leanGate(root)
    expect(report.findings).toEqual([])
  })
})

describe('lean-code gate: bloat is proven, not guessed (R25)', () => {
  it('blocks a private declaration nothing in the whole project uses', () => {
    const report = leanCheck([file('src/a.ts', ['function unusedHelper(colour: string) {', '  return colour.toUpperCase()', '}'])], {
      project: 'function unusedHelper(colour: string) { return colour.toUpperCase() }'
    })
    const dead = report.findings.find((f) => f.rule === 'dead-code')
    expect(dead).toMatchObject({ severity: 'blocking', line: 1 })
    expect(report.ok).toBe(false)
  })

  it('stays advisory when only the diff was read and the declaration may be used elsewhere', () => {
    const report = leanCheck([file('src/a.ts', ['function maybeUsed() { return 2 }'])])
    expect(report.findings.find((f) => f.rule === 'dead-code')).toMatchObject({ severity: 'advisory' })
    expect(report.ok).toBe(true)
  })

  it('never blocks an export, a declaration a file outside the diff calls, or one this change uses', () => {
    const exported = leanCheck([file('src/a.ts', ['export function api() { return 1 }'])], { project: 'export function api() { return 1 }' })
    expect(exported.findings.filter((f) => f.rule === 'dead-code')).toEqual([])

    const calledElsewhere = leanCheck([file('src/a.ts', ['function shared() { return 1 }'])], {
      project: 'function shared() { return 1 }\nconst x = shared()'
    })
    expect(calledElsewhere.findings.filter((f) => f.rule === 'dead-code')).toEqual([])

    const usedHere = leanCheck([file('src/a.ts', ['function twice(x: number) { return x * 2 }', 'export const out = twice(21)'])], {
      project: 'function twice(x: number) { return x * 2 }\nexport const out = twice(21)'
    })
    expect(usedHere.findings.filter((f) => f.rule === 'dead-code')).toEqual([])
  })

  it('counts a mention inside a longer identifier as unrelated, so a neighbour is not a use', () => {
    const report = leanCheck([file('src/a.ts', ['function total() { return 1 }'])], {
      project: 'function total() { return 1 }\nconst subtotal = 5\nconst grandTotal = subtotal'
    })
    expect(report.findings.find((f) => f.rule === 'dead-code')).toMatchObject({ severity: 'blocking' })
  })

  it('blocks a new dependency the whole project never imports and the task never asked for', () => {
    const report = leanCheck(
      [pkgFile('{}', '{"dependencies":{"left-pad":"^1.0.0"}}')],
      { project: 'export const pad = (s: string) => s', task: 'add a date formatter' }
    )
    expect(report.findings.find((f) => f.rule === 'new-dependency')).toMatchObject({ severity: 'blocking' })
  })

  it('never orders out a package the framework, a build tool or another package needs', () => {
    const manifest = JSON.stringify({ dependencies: { next: '15', 'react-dom': '19', 'peer-lib': '1', lodash: '4' }, devDependencies: { postcss: '8', eslint: '9' } })
    const report = leanCheck([pkgFile('{}', manifest)], { project: "import Link from 'next/link'", peers: ['peer-lib'] })
    expect(report.findings.filter((f) => f.severity === 'blocking').map((f) => f.message.split('"')[1])).toEqual(['lodash'])
  })

  it('does not call the same icon attributes in two files copied logic', () => {
    const icon = ['width="18"', 'height={18}', 'viewBox="0 0 24 24"', 'fill="none"', 'stroke="currentColor"', 'strokeWidth="1.8"', 'strokeLinecap="round"', 'aria-hidden="true"']
    expect(leanCheck([file('src/A.tsx', icon), file('src/B.tsx', icon)]).findings).toEqual([])
  })

  it('does not block a dependency a file in the project imports, or one the task names', () => {
    const imported = leanCheck(
      [pkgFile('{}', '{"dependencies":{"zod":"^3.0.0"}}'), file('src/schema.ts', ["import { z } from 'zod'"])],
      { project: '{"dependencies":{"zod":"^3.0.0"}}\nimport { z } from \'zod\'\nexport const s = z.string()', task: '' }
    )
    expect(imported.findings.filter((f) => f.rule === 'new-dependency')).toEqual([])

    const asked = leanCheck([pkgFile('{}', '{"dependencies":{"gsap":"^3.0.0"}}')], { project: '{"dependencies":{"gsap":"^3.0.0"}}', task: 'animate the hero with gsap' })
    expect(asked.findings.filter((f) => f.rule === 'new-dependency')).toEqual([])
  })

  it('lets a large foundation and its generated schema through', () => {
    const table = ['"id": {', '"name": "id",', '"type": "text",', '"primaryKey": true,', '"notNull": true,', '"default": "none",', '"autoincrement": false', '},']
    const code = Array.from({ length: DIFFICULTY_LINES.high * 2 + 1 }, (_, i) => `export const v${i} = compute(${i})`)
    const report = leanCheck([file('migrations/meta/0000_snapshot.json', [...table, ...table, ...table]), file('src/app.ts', code)], { difficulty: 'high', project: code.join('\n') })
    expect(report.ok).toBe(true)
    expect(report.findings.map((f) => f.rule)).toEqual(['oversized'])
  })

  it('blocks a change far larger than the difficulty the planner stated', () => {
    const lines = Array.from({ length: DIFFICULTY_LINES.low * 2 + 1 }, (_, i) => `const v${i} = compute(${i})`)
    const report = leanCheck([file('src/big.ts', lines)], { difficulty: 'low', project: lines.join('\n') })
    const over = report.findings.find((f) => f.rule === 'oversized')
    expect(over).toMatchObject({ severity: 'blocking' })
    expect(over!.message).toContain(`twice the ${DIFFICULTY_LINES.low} expected of a low task`)
    expect(report.ok).toBe(false)
  })

  it('keeps an unestimated large change advisory rather than failing work nobody sized', () => {
    const lines = Array.from({ length: OVERSIZE_LINES + 1 }, (_, i) => `private const v${i} = compute(${i})`)
    const report = leanCheck([file('src/big.ts', lines)], { project: lines.join('\n') })
    expect(report.findings.find((f) => f.rule === 'oversized')).toMatchObject({ severity: 'advisory' })
  })

  it('blocks a duplicated block and a dead helper in one report, naming both', () => {
    const report = leanCheck([
      file('src/a.ts', [...BLOCK, 'mid()', ...BLOCK]),
      file('src/b.ts', ['function orphan() { return 1 }'])
    ], { project: [...BLOCK, 'mid()', ...BLOCK].join('\n') + '\nfunction orphan() { return 1 }' })
    expect(report.findings.map((f) => f.rule).sort()).toEqual(['dead-code', 'duplicate'])
    expect(leanFailure(report)).toContain('nothing in the project uses it')
    expect(leanFailure(report)).toContain('6 lines repeat')
  })
})

describe('lean gate proves bloat against the real project tree', () => {
  it('blocks an unused helper when the project was read whole, and lets a used one through', async () => {
    const root = repo({ 'readme.txt': 'hi\n', 'src/used.ts': 'export const used = 1\n' })
    writeFileSync(join(root, 'src/orphan.ts'), 'function orphanHelper() { return 2 }\nexport const keeps = 1\n')
    const report = await leanGate(root)
    expect(report.findings.find((f) => f.rule === 'dead-code')).toMatchObject({ severity: 'blocking', path: 'src/orphan.ts' })
    expect(report.ok).toBe(false)
  })

  it('does not block a helper another file in the project calls', async () => {
    const root = repo({ 'keep.txt': 'hi\n', 'src/other.ts': 'export const usesIt = 1\n' })
    writeFileSync(join(root, 'src/shared.ts'), 'function sharedHelper() { return 2 }\nexport const keeps = 1\n')
    writeFileSync(join(root, 'src/other.ts'), "import { keeps } from './shared'\nexport const usesIt = keeps + sharedHelper()\n")
    const report = await leanGate(root)
    expect(report.findings.filter((f) => f.rule === 'dead-code')).toEqual([])
    expect(report.ok).toBe(true)
  })
})

describe('porcelainPaths', () => {
  it('keeps the first path whole when the status output was trimmed', () => {
    // Seen in a real run: " M src/components/landing/barbell.ts" trimmed to "M src/..." was stored as "rc/...",
    // so the owner's edit to barbell.ts was blamed on the next task.
    expect(porcelainPaths('M src/components/landing/barbell.ts\n M src/pages/Landing.tsx\n?? docs/\nR  old.ts -> new.ts\nMM "a b.ts"')).toEqual([
      'src/components/landing/barbell.ts', 'src/pages/Landing.tsx', 'docs/', 'new.ts', 'a b.ts'
    ])
  })
})
