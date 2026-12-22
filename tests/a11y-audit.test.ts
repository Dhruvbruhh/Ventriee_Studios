import { describe, expect, it } from 'vitest'
import { runA11yAudit, type A11yBrowser } from '../src/main/checks/a11yAudit'

/** Fake of BrowserAutomation: navigation through run(), page JSON through evaluate(). */
function fakeBrowser(snapshot: unknown, nav = { ok: true, results: [{ line: 2, action: 'wait', ok: true, output: 'Waited', ms: 1 }] }): A11yBrowser & { scripts: string[] } {
  const scripts: string[] = []
  return {
    scripts,
    run: async (script: string) => { scripts.push(script); return script.startsWith('goto') ? nav : { ok: true, results: [] } },
    logs: () => ({ console: [], url: '' }),
    evaluate: async () => JSON.stringify(snapshot)
  }
}

const VIOLATING = {
  url: 'http://localhost:5173/',
  lang: 'en',
  title: 'Hotel',
  nodes: [
    { tag: 'button', selector: '#menu', text: '' },
    { tag: 'img', selector: 'img.hero', alt: null },
    { tag: 'input', type: 'email', selector: 'input[name=email]' },
    { tag: 'button', selector: '#book', text: 'Book now' }
  ],
  headings: [{ level: 1, text: 'Welcome' }, { level: 4, text: 'Rooms' }],
  contrast: [{ selector: 'p', text: 'Pale', fg: 'rgb(200, 200, 200)', bgs: [], bgImage: false, fontSize: 16, bold: false }],
  truncated: false
}

describe('runA11yAudit', () => {
  it('audits the rendered page and reports each failure with an element', async () => {
    const browser = fakeBrowser(VIOLATING)
    const report = await runA11yAudit(browser, 'http://localhost:5173')
    expect(report.ran).toBe(true)
    expect(report.url).toBe('http://localhost:5173/')
    expect(report.findings.map((f) => f.rule).sort()).toEqual(['alt', 'contrast', 'heading', 'label', 'name'])
    expect(report.elements).toBe(4)
    expect(report.contrast.measured).toBe(1)
    // Navigation happens in the sandboxed browser, not by fetching anything.
    expect(browser.scripts[0]).toContain('goto http://localhost:5173')
  })

  it('audits nothing, and says so, when there is no preview', async () => {
    const browser = fakeBrowser(VIOLATING)
    const report = await runA11yAudit(browser, '')
    expect(report.ran).toBe(false)
    expect(report.reason).toContain('No running preview')
    // Nothing was even opened.
    expect(browser.scripts).toEqual([])
  })

  it('reports a page that cannot be opened instead of claiming a clean audit', async () => {
    const browser = fakeBrowser(VIOLATING, { ok: false, results: [], error: 'ERR_CONNECTION_REFUSED' } as never)
    const report = await runA11yAudit(browser, 'http://localhost:9999')
    expect(report.ran).toBe(false)
    expect(report.reason).toContain('ERR_CONNECTION_REFUSED')
    expect(report.findings).toEqual([])
  })

  it('does not treat an unreadable payload as a clean page', async () => {
    const browser = fakeBrowser({ nodes: {} })
    const report = await runA11yAudit(browser, 'http://localhost:5173')
    expect(report.ran).toBe(false)
    expect(report.reason).toContain('no readable snapshot')
  })

  it('never throws, whatever the browser does', async () => {
    const browser = fakeBrowser(VIOLATING)
    browser.evaluate = async () => { throw new Error('window gone') }
    const report = await runA11yAudit(browser, 'http://localhost:5173')
    expect(report.ran).toBe(false)
    expect(report.reason).toContain('window gone')
  })
})
