import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { launchCheck, browserCheck, accessibilityCheck, performanceCheck, verifyProject, VERIFICATION_PATH } from '../src/main/checks/verify'

describe('verification', () => {
  it('flags basic accessibility gaps and passes clean markup', () => {
    const bad = accessibilityCheck([{ path: 'index.html', text: '<html><head></head><body><img src="a.png"><input id="e"></body></html>' }])
    expect(bad.issues.join('\n')).toMatch(/without alt[\s\S]*without a label[\s\S]*without lang[\s\S]*missing <title>/)
    const good = accessibilityCheck([{ path: 'index.html', text: '<html lang="en"><head><title>Gym</title></head><body><img src="a.png" alt="Gym floor"><label for="e">Email</label><input id="e"></body></html>' }])
    expect(good.status).toBe('pass')
  })
  it('flags heavy images and render-blocking scripts', () => {
    const c = performanceCheck([{ path: 'index.html', text: '<head><script src="app.js"></script><script src="b.js" defer></script></head><img src="a.png">' }], [{ path: 'a.png', bytes: 900_000 }])
    expect(c.issues).toHaveLength(3)
  })
  it('writes a report for a plain site', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'verify-'))
    writeFileSync(join(dir, 'index.html'), '<html lang="en"><head><title>x</title></head><body></body></html>')
    const checks = await verifyProject(dir)
    expect(checks.map((c) => c.area)).toEqual(['security', 'accessibility', 'performance', 'launch', 'quality', 'functional'])
    expect(checks.find((c) => c.area === 'accessibility')?.status).toBe('pass')
    expect(readFileSync(join(dir, VERIFICATION_PATH), 'utf8')).toContain('| accessibility | pass |')
  })
  it('adds a browser check only when the app is running', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'verify-'))
    const fake = { run: async () => ({ ok: true, results: [{ ok: true, output: 'No sideways scroll' }] }), logs: () => ({ console: [], url: '' }) }
    expect((await verifyProject(dir)).some((c) => c.area === 'browser')).toBe(false)
    const checks = await verifyProject(dir, { browser: fake, previewUrl: 'http://localhost:5173' })
    expect(checks.at(-1)?.area).toBe('browser')
    expect((await browserCheck(fake, 'http://localhost:5173')).status).not.toBe('skipped')
  })
  it('lists missing launch basics and passes a finished site', () => {
    const bare = launchCheck([{ path: 'index.html', text: '<html><head><title>Vite + React</title></head><body><p>Lorem ipsum</p></body></html>' }], () => false, ['dist/assets/index.js.map'])
    expect(bare.status).toBe('warn')
    expect(bare.issues.join('\n')).toMatch(/meta description[\s\S]*Open Graph[\s\S]*favicon[\s\S]*framework default[\s\S]*404[\s\S]*lorem ipsum[\s\S]*0 <h1>[\s\S]*robots[\s\S]*sitemap[\s\S]*Source maps/)
    const done = launchCheck([
      { path: 'index.html', text: '<html><head><title>Iron Gym</title><meta name="description" content="x"><meta property="og:title" content="x"><link rel="icon" href="/f.svg"></head><body><h1>Iron Gym</h1></body></html>' },
      { path: '404.html', text: '<html><body><h1>Not found</h1></body></html>' }
    ], (rel) => rel === 'robots.txt' || rel === 'sitemap.xml', [])
    expect(done.issues).toEqual([])
  })
})
