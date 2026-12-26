import { describe, expect, it } from 'vitest'
import { agentBrowserHelp, extractBrowserChecks, runAgentBrowser, vetScript } from '../src/main/checks/agentBrowser'
import { BROWSER_BUSY } from '../src/main/preview/browserSteps'
import type { VisualQaBrowser } from '../src/main/checks/visualQa'

const PREVIEW = 'http://localhost:5173/'

function fakeBrowser(fail?: string): VisualQaBrowser & { scripts: string[] } {
  const scripts: string[] = []
  return {
    scripts,
    logs: () => ({ console: [], url: PREVIEW }),
    run: async (script) => {
      scripts.push(script)
      const results = []
      for (const line of script.split('\n')) {
        if (fail && line.includes(fail)) {
          results.push({ ok: false, output: `No element matches ${fail}` })
          return { ok: false, results, error: `failed: ${fail}` }
        }
        results.push({ ok: true, output: `did ${line}` })
      }
      return { ok: true, results }
    }
  }
}

describe('agent browser checks', () => {
  it('takes the last BROWSER block and ignores answers without one', () => {
    const text = 'x\n=== BROWSER ===\ngoto /old\n=== END BROWSER ===\ny\n=== BROWSER ===\ngoto /new\nclick a\n=== END BROWSER ==='
    expect(extractBrowserChecks(text)).toBe('goto /new\nclick a')
    expect(extractBrowserChecks('=== FILE: a.ts ===\nx\n=== END FILE ===')).toBeNull()
  })

  it('pins scripts to the preview origin and refuses other sites and tabs', () => {
    const ok = vetScript('goto /pricing\nclick .buy', PREVIEW)
    expect(ok.errors).toEqual([])
    expect(ok.script).toBe('goto http://localhost:5173/pricing\nclick .buy')
    expect(vetScript('click .buy', PREVIEW).script.startsWith(`goto ${PREVIEW}`)).toBe(true)
    expect(vetScript('goto https://example.com', PREVIEW).errors[0]).toMatch(/only http:\/\/localhost:5173/)
    expect(vetScript('goto http://localhost:9999/', PREVIEW).errors).toHaveLength(1)
    expect(vetScript('tab new', PREVIEW).errors[0]).toMatch(/tabs/)
    const long = vetScript(['goto /', ...Array.from({ length: 29 }, () => 'overflow')].join('\n'), PREVIEW)
    expect(long.errors).toEqual([]) // a check that is too long is no fault in the work
    expect(long.script.split('\n')).toHaveLength(25)
    expect(long.unread).toEqual(['the last 5 steps, past the limit of 25'])
  })

  it('runs the vetted script and reports each step', async () => {
    const browser = fakeBrowser()
    const r = await runAgentBrowser(browser, PREVIEW, 'done\n=== BROWSER ===\ngoto /\nexpect h1 contains Hi\n=== END BROWSER ===')
    expect(r?.ok).toBe(true)
    expect(browser.scripts).toEqual(['goto http://localhost:5173/\nexpect h1 contains Hi'])
    expect(r?.digest).toMatch(/^ok goto/)
    const typed = await runAgentBrowser(browser, PREVIEW, '=== BROWSER ===\ntype input[type=password] => Secret123!\n=== END BROWSER ===')
    expect(browser.scripts.at(-1)).toContain('Secret123!')
    expect(typed?.digest).toContain('type input[type=password] => ***')
  })

  it('reports a failed step, and never runs a refused script', async () => {
    const failing = await runAgentBrowser(fakeBrowser('.missing'), PREVIEW, '=== BROWSER ===\nclick .missing\n=== END BROWSER ===')
    expect(failing?.ok).toBe(false)
    expect(failing?.digest).toMatch(/FAILED click \.missing: No element matches/)
    const browser = fakeBrowser()
    const refused = await runAgentBrowser(browser, PREVIEW, '=== BROWSER ===\ngoto https://evil.example\n=== END BROWSER ===')
    expect(refused?.ok).toBe(false)
    expect(browser.scripts).toEqual([])
    expect(await runAgentBrowser(browser, PREVIEW, 'no block')).toBeNull()
  })

  it('leaves out steps it cannot read, runs the rest and never fails the work for them', async () => {
    const browser = fakeBrowser()
    const block = (steps: string) => `=== BROWSER ===\n${steps}\n=== END BROWSER ===`
    const some = await runAgentBrowser(browser, PREVIEW, block('goto /exams\nexpect h1 "Exams"\ntype #pw Secret123!\nclick .open'))
    expect(browser.scripts).toEqual(['goto http://localhost:5173/exams\nclick .open'])
    expect(some).toMatchObject({ ran: true, ok: true, digest: expect.stringMatching(/left out, not checked: line 2: use: expect.*line 3: use: type/) })
    expect(some?.digest).not.toContain('Secret123!')
    const none = await runAgentBrowser(browser, PREVIEW, block('dance'))
    expect(none).toMatchObject({ ran: false, ok: true, digest: expect.stringMatching(/no step could be read.*unknown step/) })
    expect(browser.scripts).toHaveLength(1)
    expect((await runAgentBrowser(fakeBrowser('.open'), PREVIEW, block('expect h1 "Exams"\nclick .open')))?.ok).toBe(false)
  })

  it('skips, not fails, when the browser is busy or the preview is down', async () => {
    const answer = '=== BROWSER ===\ngoto /\n=== END BROWSER ==='
    const browser = fakeBrowser()
    browser.run = async () => ({ ok: false, results: [], error: BROWSER_BUSY })
    expect(await runAgentBrowser(browser, PREVIEW, answer)).toMatchObject({ ran: false, ok: true, digest: expect.stringContaining('busy') })
    const output = `Could not open ${PREVIEW}: ERR_CONNECTION_REFUSED`
    browser.run = async () => ({ ok: false, results: [{ ok: false, output }], error: `Line 1 failed: ${output}` })
    expect(await runAgentBrowser(browser, PREVIEW, answer)).toMatchObject({ ran: false, ok: true, digest: expect.stringContaining('did not answer') })
  })

  it('tells the worker the address and the block format', () => {
    const help = agentBrowserHelp(PREVIEW)
    expect(help).toContain(PREVIEW)
    expect(help).toContain('=== BROWSER ===')
  })
})
