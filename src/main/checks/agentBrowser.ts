import { BROWSER_BUSY, parseSteps } from '../preview/browserSteps'
import { UNREACHABLE, type VisualQaBrowser } from './visualQa'

const BLOCK = /=== BROWSER ===\r?\n([\s\S]*?)\r?\n=== END BROWSER ===/g
const MAX_STEPS = 25

/** Where a terminal agent leaves its steps: Freebuff's screen text loses characters, a file does not. */
export const BROWSER_FILE = '.ventriee/scratch/browser.txt'

/**
 * Prompt section that tells any worker (API or CLI, no MCP needed) how to check the running app.
 * Without a preview address, Ventriee starts the worker's own copy of the app for the check.
 */
export function agentBrowserHelp(previewUrl: string | null, toFile = false): string {
  return `\n\n## Check the running app (built-in browser)
${previewUrl ? `The app is running at ${previewUrl}.` : 'Ventriee starts your copy of the app when you are done.'} To check your change in a real browser, ${toFile ? `write the steps to ${BROWSER_FILE}, one per line, like this` : 'end your answer with one block'}:
${toFile ? '' : '=== BROWSER ===\n'}goto /
click button.signup
expect h1 contains Welcome
overflow${toFile ? '' : '\n=== END BROWSER ==='}
Ventriee runs it after your answer, in a sandboxed browser, and a failed step sends the task back to you with the result.
Steps: goto <path on this app>, click <css>, type <css> => <text>, press <key>, waitfor <css>, scroll top|bottom, text <css>, viewport <w>x<h>, expect <css> contains <text>, absent <text>, inspect, overflow, screenshot [name]. Only this app's address can be opened. At most ${MAX_STEPS} steps.
Where the app has sign-in, begin by signing in as a demo user, then open what you changed. If you built sign-in or show private data, finish by signing out and in as a user with fewer rights, and use absent to prove the first user's data is gone.`
}

/** The last BROWSER block in a worker's answer, or null. */
export function extractBrowserChecks(text: string): string | null {
  let last: string | null = null
  for (const m of text.matchAll(BLOCK)) last = m[1]
  return last?.trim() || null
}

/**
 * Pin a worker's script to the preview origin: relative gotos resolve there, other sites and tabs are refused.
 * A step that cannot be read, or is past the limit, is left out and listed in `unread`: a slip in the check is no fault in the work.
 */
export function vetScript(script: string, previewUrl: string): { script: string; errors: string[]; unread: string[] } {
  const origin = new URL(previewUrl).origin
  const errors: string[] = []
  const unread: string[] = []
  const lines: string[] = []
  for (const [i, raw] of script.split(/\r?\n/).entries()) {
    const text = raw.trim()
    if (!text || text.startsWith('#')) continue
    const [word] = text.split(/\s+/)
    const rest = text.slice(word.length).trim()
    if (word.toLowerCase() === 'tab') { errors.push(`"${text}": tabs are not available to agents`); continue }
    if (word.toLowerCase() === 'goto') {
      let url: URL
      try { url = new URL(rest || '/', previewUrl) } catch { errors.push(`"${text}": not an address`); continue }
      if (url.origin !== origin) { errors.push(`"${text}": only ${origin} can be opened`); continue }
      lines.push(`goto ${url.toString()}`)
      continue
    }
    // The reason only, never the line itself: a misspelt `type` step may hold a password.
    const [why] = parseSteps(text).errors
    if (why) unread.push(why.replace('Line 1', `line ${i + 1}`))
    else lines.push(text)
  }
  const over = lines.splice(MAX_STEPS).length
  if (over) unread.push(`the last ${over} step${over === 1 ? '' : 's'}, past the limit of ${MAX_STEPS}`)
  if (lines.length && !lines[0].startsWith('goto ')) lines.unshift(`goto ${previewUrl}`)
  return { script: lines.join('\n'), errors, unread }
}

export interface AgentBrowserResult {
  /** False when the browser was busy, the preview did not answer or no step could be read: a skip, never a failed try. */
  ran: boolean
  ok: boolean
  /** One line per step, images left out, for the log, the reviewer and the retry message. */
  digest: string
}

/** Run a worker's BROWSER block against the preview. Null when the answer has none. */
export async function runAgentBrowser(browser: VisualQaBrowser, previewUrl: string, answer: string): Promise<AgentBrowserResult | null> {
  const raw = extractBrowserChecks(answer)
  if (!raw) return null
  const { script, errors, unread } = vetScript(raw, previewUrl)
  if (errors.length) return { ran: true, ok: false, digest: `Browser check not run: ${errors.join('; ')}` }
  if (!script) return { ran: false, ok: true, digest: `skipped, no step could be read: ${unread.join('; ')}` }
  const run = await browser.run(script)
  if (run.error === BROWSER_BUSY) return { ran: false, ok: true, digest: 'skipped, the browser was busy with another check' }
  if (!run.ok && UNREACHABLE.test(run.error ?? '')) return { ran: false, ok: true, digest: `skipped, the preview at ${previewUrl} did not answer` }
  const lines = run.results.map((r, i) => `${r.ok ? 'ok' : 'FAILED'} ${(script.split('\n')[i] ?? '').replace(/^(type .*pass.*?=>).*/i, '$1 ***')}: ${r.output.replace(/\s+/g, ' ').slice(0, 200)}`)
  if (!run.ok && run.error && !run.results.length) lines.push(run.error)
  if (unread.length) lines.push(`left out, not checked: ${unread.join('; ')}`)
  return { ran: true, ok: run.ok, digest: lines.join('\n') }
}
