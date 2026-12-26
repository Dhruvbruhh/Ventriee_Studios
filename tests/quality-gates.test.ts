import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { accessibilityCheck, readiness, type Check } from '../src/main/checks/verify'
import { designIssues, designSystemGaps } from '../src/main/checks/designGate'
import { gateProblems, isPublicSite, newProblems, SECURITY_GATE } from '../src/main/checks/qualityGates'
import { repairRole, withGates } from '../src/main/orchestration/repair'
import { outcomeReport } from '../src/main/orchestration/outcome'
import { mostNeededFirst, verifiedOutput } from '../src/main/orchestration/queue'
import type { Task } from '../src/shared/types'

const DOC = `# Design system
Colours: ink #101820, paper #faf7f0, ember #e4572e, moss #3a5a40
Typography: Archivo for headings, Karla for text
Spacing scale 4 8 16. Buttons: hover, focus, disabled. Phone breakpoint 640. Reduced motion: no movement.`

describe('accessibility reading of component code', () => {
  const issues = (text: string) => accessibilityCheck([{ path: 'Form.tsx', text }]).issues
  it('does not report what is labelled', () => {
    expect(issues('<label>Name <input onChange={(e) => set(e.target.value)} /></label>')).toEqual([])
    expect(issues('<input onChange={(e) => set(e)} aria-label="Phone" />')).toEqual([])
    expect(issues('<label htmlFor={id}>Mail</label><input id={id} />')).toEqual([])
    expect(issues('<Input id="x" /><input {...props} /><img {...props} />')).toEqual([])
  })
  it('still reports what is not', () => {
    expect(issues('<label>Name</label><input onChange={(e) => set(e)} />')).toHaveLength(1)
    expect(issues('<img src={a > b ? x : y} />')).toHaveLength(1)
  })
})

describe('design system gate', () => {
  it('names what a design system leaves open', () => {
    expect(designSystemGaps(null)).toHaveLength(1)
    expect(designSystemGaps(DOC)).toEqual([])
    expect(designSystemGaps('Colours: red. Nice fonts.').join()).toMatch(/colour values.*spacing.*button states.*reduced-motion/)
  })
  it('passes a site that follows it and reports one that does not', () => {
    const good = { path: 'src/app.css', text: 'body{color:#101820;background:#faf8f1;font-family:"Karla",sans-serif;border-color:#dddddd}' }
    expect(designIssues(DOC, [good])).toEqual([])
    const bad = [
      { path: 'src/app.css', text: `h1{font-family:'Poppins'} ${['#ff00aa', '#00ffaa', '#aa00ff', '#0011ff', '#ffee00', '#00aaee', '#88ff00'].map((c, i) => `.c${i}{color:${c}}`).join('')}` },
      { path: 'src/Hero.tsx', text: '<div className="bg-gradient-to-r from-purple-600 to-blue-500" />' }
    ]
    const found = designIssues(DOC, bad).join('\n')
    expect(found).toMatch(/7 colours are not in/)
    expect(found).toContain('the font Poppins')
    expect(found).toContain('purple gradient in src/Hero.tsx')
    expect(designIssues(null, bad)).toEqual([])
  })
})

describe('gates and repair', () => {
  it('finds a key left in the code, and launch basics only for a public site', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gates-'))
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'src', 'pay.js'), `const key = "${'sk_li' + 've_'}${'a1B2c3D4e5F6g7H8i9J0k1L2'}"\n`)
    writeFileSync(join(root, 'index.html'), '<html lang="en"><head><title>Gym</title></head><body><h1>Gym</h1></body></html>')
    const site = await gateProblems(root, true)
    expect(site.security.join()).toContain('src/pay.js')
    expect(site.site.join()).toContain('launch: No meta description')
    expect((await gateProblems(root, false)).site).toEqual([])
    // Next.js keeps these under src/app, and Ventriee's own code map is not part of the site.
    mkdirSync(join(root, 'src', 'app')); mkdirSync(join(root, 'graphify-out'))
    for (const f of ['icon.svg', 'robots.ts', 'sitemap.ts']) writeFileSync(join(root, 'src', 'app', f), '')
    writeFileSync(join(root, 'graphify-out', 'graph.html'), '<html><body><input id="q"></body></html>')
    expect((await gateProblems(root, true)).site.join()).not.toMatch(/favicon|robots|sitemap|graphify/)
    expect(isPublicSite('website for my gym')).toBe(true)
    expect(isPublicSite('a dashboard site for staff')).toBe(false)
  })
  it('leaves out faults that were there before, also when their line moved', () => {
    const now = { security: ['high: eval (a.js:14). Remove it', 'critical: key (b.js:2). Move it'], site: [] }
    expect(newProblems(now, ['high: eval (a.js:9). Remove it']).security).toEqual(['critical: key (b.js:2). Move it'])
  })
  it('makes one task per gate and sends security to who can fix it', () => {
    const clean = { ran: false, ok: true, runs: [], reason: 'nothing to run' }
    expect(withGates(clean, { security: [], site: [] })).toBe(clean)
    const out = withGates(clean, { security: ['a', 'b'], site: ['c'] })
    expect([out.ran, out.ok, out.runs.length]).toEqual([true, false, 2])
    expect(repairRole(SECURITY_GATE, ['frontend', 'security'])).toBe('security')
    expect(repairRole(SECURITY_GATE, ['frontend', 'backend'])).toBe('backend')
  })
})

describe('the final verdict', () => {
  const check = (area: Check['area'], status: Check['status']): Check => ({ area, status, summary: status, issues: status === 'fail' ? ['why'] : [] })
  it('blocks on a failure and names what never ran', () => {
    expect(readiness([check('security', 'fail'), check('functional', 'pass')])).toEqual({ ready: false, line: 'Not ready to go online: security (why).' })
    expect(readiness([check('security', 'pass'), check('functional', 'warn')]).line).toContain('Not checked: functional')
  })
  it('never says complete while a check still fails', () => {
    const base = { ended: 'done' as const, failed: [], done: [], skipped: [], where: '' }
    expect(outcomeReport({ ...base, stillFailing: ['npm run test: 2 failed'] })).not.toContain('Run complete')
    expect(outcomeReport({ ...base, ready: false })).not.toContain('Run complete')
    expect(outcomeReport({ ...base, stillFailing: [], ready: true })).toContain('Run complete')
  })
})

describe('task graph order and hand-over', () => {
  const task = (id: string, dependsOn: string[] = [], more: Partial<Task> = {}) => ({ id, title: id, status: 'ready', dependsOn, output: '', changedFiles: [], ...more }) as unknown as Task
  it('starts the task most others wait for, and keeps the order of equals', () => {
    const all = [task('about'), task('contact'), task('db'), task('api', ['db']), task('ui', ['api'])]
    expect(mostNeededFirst(all.slice(0, 3), all).map((t) => t.id)).toEqual(['db', 'about', 'contact'])
    const loop = [task('a', ['b']), task('b', ['a'])]
    expect(mostNeededFirst(loop, loop)).toHaveLength(2)
  })
  it('hands on the files and the end of the report', () => {
    const text = verifiedOutput(task('API', [], { status: 'done', output: `Let me think. ${'x '.repeat(600)}Routes are in api.ts.`, changedFiles: [{ path: 'api.ts', removed: false }, { path: 'old.ts', removed: true }] } as Partial<Task>))
    expect(text).toContain('Files: api.ts')
    expect(text).toContain('Routes are in api.ts.')
    expect(text).not.toMatch(/Let me think|old\.ts/)
  })
})
