import { describe, expect, it } from 'vitest'
import { visualQa } from '../src/main/checks/visualQa'
import type { BrowserRunResult } from '../src/shared/types'

/** Minimal fake of the sandboxed browser automation: screenshots for screenshot steps, text for text steps. */
function fakeBrowser(consoleErrors: string[] = []) {
  const run = async (script: string) =>
    script.startsWith('text')
      ? { ok: true, results: [{ line: 1, action: 'text', ok: true, output: 'Welcome to the app — everything renders.' }] }
      : okShot('shot')
  return { run, logs: () => ({ console: consoleErrors.map((text) => ({ at: Date.now(), level: 'error' as const, text })), network: [], url: '' }) }
}

const okShot = (name: string): BrowserRunResult => ({
  ok: true,
  results: [{ line: 3, action: 'screenshot', ok: true, output: `Saved ${name}.png`, image: `data:image/png;base64,${name}` }]
})

describe('visualQa', () => {
  it('passes when both viewports render with content and no console errors', async () => {
    const result = await visualQa(fakeBrowser() as never, 'http://localhost:5173', '')
    expect(result.ran).toBe(true)
    expect(result.ok).toBe(true)
    expect(result.shots.map((s) => s.name)).toEqual(['desktop', 'tablet', 'mobile'])
    expect(result.summary).toContain('no console errors')
  })

  it('reports console errors and empty bodies as problems', async () => {
    const browser = fakeBrowser(['Uncaught TypeError: x is not a function'])
    // The page renders but produces no body text.
    browser.run = async (script: string) =>
      script.startsWith('text')
        ? { ok: true, results: [{ line: 1, action: 'text', ok: true, output: '   ' }] }
        : okShot('shot')
    const result = await visualQa(browser as never, 'http://localhost:5173', 'app/index.html')
    expect(result.ok).toBe(false)
    expect(result.problems.some((p) => p.includes('Console error'))).toBe(true)
    expect(result.problems.some((p) => p.includes('nearly empty'))).toBe(true)
  })
  it('reports sideways scroll at narrow widths with the offending elements', async () => {
    const browser = fakeBrowser()
    browser.run = async (script: string) =>
      script === 'overflow'
        ? { ok: true, results: [{ line: 1, action: 'overflow', ok: true, output: 'Overflow: page is 1200px wide in a 390px viewport (div.hero)' }] }
        : script.startsWith('text')
          ? { ok: true, results: [{ line: 1, action: 'text', ok: true, output: 'Welcome to the app, everything renders.' }] }
          : okShot('shot')
    const result = await visualQa(browser as never, 'http://localhost:5173', '')
    expect(result.ok).toBe(false)
    expect(result.problems.some((p) => p.startsWith('mobile (390x844): Overflow') && p.includes('div.hero'))).toBe(true)
    expect(result.problems.some((p) => p.startsWith('tablet (820x1180)'))).toBe(true)
  })

  it('skips, not fails, when the preview does not answer', async () => {
    const browser = fakeBrowser()
    browser.run = async () => ({ ok: false, results: [], error: 'ERR_CONNECTION_REFUSED' })
    const result = await visualQa(browser as never, 'http://localhost:9999', '')
    // A preview that is down is not the worker's fault, so the task must not go back for rework.
    expect(result.ran).toBe(false)
    expect(result.ok).toBe(true)
    expect(result.summary).toContain('did not answer')
  })

  it('skips when another script holds the browser, also part way through', async () => {
    for (const freeRuns of [0, 2]) {
      const browser = fakeBrowser()
      const run = browser.run
      let n = 0
      browser.run = async (script: string) => n++ < freeRuns ? run(script) : { ok: false, results: [], error: 'The browser is already running a script' }
      const result = await visualQa(browser as never, 'http://localhost:5173', '')
      expect(result).toMatchObject({ ran: false, ok: true, problems: [] })
      expect(result.summary).toContain('busy')
    }
  })

  it('still fails when the page answers but the screenshot breaks', async () => {
    const browser = fakeBrowser()
    browser.run = async () => ({ ok: false, results: [], error: 'Screenshot timed out' })
    const result = await visualQa(browser as never, 'http://localhost:9999', '')
    expect(result.ok).toBe(false)
    expect(result.problems[0]).toContain('Desktop screenshot failed')
  })

  it('never throws, whatever the browser does', async () => {
    const browser = { run: async () => { throw new Error('window gone') }, logs: () => ({ console: [], network: [], url: '' }) }
    const result = await visualQa(browser as never, 'http://localhost:5173', '')
    expect(result.ran).toBe(true)
    expect(result.ok).toBe(false)
  })

  it('reports a broken 3D canvas as a problem, not just a screenshot', async () => {
    const browser = {
      ...fakeBrowser(),
      evaluate: async () => JSON.stringify([{ selector: '#scene', width: 0, height: 0, bufferWidth: 0, bufferHeight: 0, context: 'webgl2' }])
    }
    const result = await visualQa(browser as never, 'http://localhost:5173', '')
    expect(result.ok).toBe(false)
    expect(result.problems.some((p) => p.includes('#scene is rendered with no size'))).toBe(true)
  })

  it('walks the linked pages and reports what a phone visitor would hit', async () => {
    const pages: Record<string, object> = {
      '/': { links: ['http://localhost:5173/', 'http://localhost:5173/rooms.html', 'http://localhost:5173/gone.html'], overflow: 0, broken: [], deadForm: true, edge: 'Shade and palms' },
      '/rooms.html': { links: [], overflow: 40, broken: ['a.jpg'], deadForm: false, edge: 'Shade and palms' }
    }
    let at = '/'
    const visited: string[] = []
    const browser = {
      ...fakeBrowser(),
      run: async (script: string) => {
        const url = /goto (\S+)/.exec(script)?.[1]
        if (url) { at = new URL(url).pathname; visited.push(at) }
        if (at === '/gone.html') { at = '/'; return { ok: false, results: [], error: 'answered HTTP 404' } }
        return fakeBrowser().run(script)
      },
      evaluate: async (code: string) => (code.includes('deadForm') ? JSON.stringify(pages[at]) : '[]')
    }
    const early = await visualQa(browser as never, 'http://localhost:5173', '', true)
    expect(early.problems).toHaveLength(4)
    expect(early.problems.join()).not.toContain('gone.html')
    visited.length = 0; at = '/'
    const { problems } = await visualQa(browser as never, 'http://localhost:5173', '')
    expect(problems).toHaveLength(5)
    expect(problems.filter((p) => p.includes('touches the edge'))).toEqual([expect.stringContaining('text on the home page')])
    expect(problems[1]).toContain('The form on the home page sends nothing')
    expect(problems.join('\n')).toMatch(/rooms\.html scrolls sideways by 40px[\s\S]*Broken image\(s\) on \/rooms\.html, 1[\s\S]*gone\.html does not open/)
    expect(visited.filter((p) => p === '/rooms.html')).toHaveLength(1)
  })

  it('passes a sized canvas, and skips the check when the browser cannot evaluate', async () => {
    const browser = {
      ...fakeBrowser(),
      evaluate: async () => JSON.stringify([{ selector: '#scene', width: 900, height: 600, bufferWidth: 900, bufferHeight: 600, context: 'webgl2' }])
    }
    expect((await visualQa(browser as never, 'http://localhost:5173', '')).ok).toBe(true)
    // fakeBrowser has no evaluate at all: the canvas check must not invent a pass or a failure.
    expect((await visualQa(fakeBrowser() as never, 'http://localhost:5173', '')).ok).toBe(true)
  })
})
