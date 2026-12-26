import { join } from 'node:path'
import { canvasReport } from '../../shared/threeD'
import { BROWSER_BUSY } from '../preview/browserSteps'
import { readCanvases } from './threeD'

/**
 * Visual QA loop (§10): after a frontend worker delivers, actually render the
 * app in the sandboxed browser, screenshot it at desktop and phone widths, and
 * report page errors. The orchestrator attaches the digest to the task so the
 * reviewer judges rendered output, not just source text.
 *
 * This is evidence, not a verdict: a screenshot nobody looks at is theatre, so
 * the caller must surface the results (and the reviewer must receive them).
 */

/** The slice of BrowserAutomation the loop needs (structural, so tests can fake it). */
export const UNREACHABLE = /ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_EMPTY_RESPONSE|ECONNREFUSED|ERR_NAME_NOT_RESOLVED|ERR_ADDRESS_UNREACHABLE/

export interface VisualQaBrowser {
  run: (script: string) => Promise<{ ok: boolean; results: Array<{ ok: boolean; output: string; image?: string }>; error?: string }>
  logs: () => { console: Array<{ at: number; level: string; text: string }>; url: string }
  /** Optional: read page-context JavaScript, used for the 3D canvas check when present. */
  evaluate?: (code: string) => Promise<string>
  /** Optional: wait until nobody else uses the browser and get it clean; call the result to hand it on. */
  turn?: () => Promise<() => void>
}

export interface VisualQaResult {
  ran: boolean
  ok: boolean
  /** One line per finding the owner can act on. */
  problems: string[]
  /** Data-URL thumbnails of what was captured, for the run log. */
  shots: Array<{ name: string; image?: string }>
  summary: string
}

const WAIT_MS = 2500
const MAX_PAGES = 8

interface PageFacts { links: string[]; overflow: number; broken: string[]; deadForm: boolean; stretched?: string[]; filler?: string | null; edge?: string | null }

/**
 * What a phone visitor would hit on this page. A form that asks for contact details while no
 * script on the page can send anything loses every enquiry, however good it looks.
 */
const PAGE_FACTS = `(() => {
  const forms = [...document.forms].filter((f) => f.method !== 'dialog' && f.querySelector('input[type=email],input[type=tel],textarea'))
    .filter((f) => ['', '#'].includes((f.getAttribute('action') || '').trim()))
  const sends = () => [...document.scripts].some((s) => {
    let code = s.textContent
    if (s.src) try { const x = new XMLHttpRequest(); x.open('GET', s.src, false); x.send(); code = x.responseText } catch { return true }
    return /fetch\\s*\\(|XMLHttpRequest|sendBeacon|WebSocket|axios|mailto:|wa\\.me|whatsapp|\\.submit\\s*\\(/i.test(code)
  })
  return {
    links: [...new Set([...document.querySelectorAll('a[href]')].filter((a) => a.origin === location.origin && !a.hasAttribute('download')).map((a) => a.origin + a.pathname))],
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    broken: [...document.images].filter((i) => i.complete && i.currentSrc && !i.naturalWidth).map((i) => i.currentSrc.slice(0, 120)),
    deadForm: forms.length > 0 && !sends(),
    // A height attribute with no height in the CSS: the width shrinks to the phone, the height does not.
    stretched: [...document.images].filter((i) => { const h = Number(i.getAttribute('height')), w = Number(i.getAttribute('width')), r = i.getBoundingClientRect(); return h > 100 && w && Math.abs(r.height - h) < 1 && r.width < w * 0.7 }).map((i) => (i.getAttribute('src') || '').slice(0, 80)),
    // Reading text flush against the glass: a section that lost its side padding. Side-scrolling strips are meant to touch.
    edge: (() => {
      const hit = [...document.querySelectorAll('h1,h2,h3,p')].find((e) => {
        if (e.innerText.trim().length < 12) return false
        for (let p = e; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 4) return false
        const range = document.createRange()
        range.selectNodeContents(e)
        const r = range.getBoundingClientRect()
        return r.height > 8 && r.width > 40 && r.left > -1 && r.left < 4
      })
      return hit ? hit.innerText.trim().slice(0, 60) : null
    })(),
    filler: /lorem ipsum/i.test(document.body.innerText) ? 'lorem ipsum text' : /\\bplaceholder\\b/i.test(document.body.innerText + ' ' + [...document.querySelectorAll('[alt],[aria-label]')].map((e) => (e.getAttribute('alt') || '') + ' ' + (e.getAttribute('aria-label') || '')).join(' ')) ? 'something called a placeholder where visitors can see or hear it. Make a finished drawing, pattern or type layout instead' : null
  }
})()`

async function pageFacts(evaluate: (code: string) => Promise<string>): Promise<PageFacts | null> {
  try {
    const facts = JSON.parse(await evaluate(PAGE_FACTS)) as Partial<PageFacts> | null
    return Array.isArray(facts?.links) ? (facts as PageFacts) : null
  } catch {
    return null
  }
}

/**
 * Screenshot the preview at desktop, tablet and phone widths, check for sideways scroll, and collect console errors.
 * Never throws: any failure becomes a problem line.
 * `unfinished`: other tasks still add pages, so a link that answers 404 is not this one's fault yet.
 */
export async function visualQa(browser: VisualQaBrowser, previewUrl: string, page: string, unfinished = false): Promise<VisualQaResult> {
  const problems: string[] = []
  const later: string[] = []
  const shots: Array<{ name: string; image?: string }> = []
  // Another script had the browser at some point: what was read may be its page, so nothing here counts.
  let busy = false
  const skippedBusy = (): VisualQaResult => ({ ran: false, ok: true, problems: [], shots, summary: 'skipped, the browser was busy with another check' })
  const target = page ? join(page, '/').replace(/\\/g, '/') : '/'
  const url = previewUrl.replace(/\/$/, '') + (target === '/' ? '/' : target)

  /** Run one browser script; a failed step becomes a problem line, never a throw. */
  const step = async (script: string): Promise<{ ok: boolean; error?: string; image?: string; output: string }> => {
    try {
      const run = await browser.run(script)
      if (run.error === BROWSER_BUSY) busy = true
      if (!run.ok) return { ok: false, error: run.error ?? 'browser run failed', output: '' }
      // The script's last step is its outcome (goto/wait feed it, screenshot/text report it).
      const last = run.results[run.results.length - 1]
      return { ok: last?.ok ?? false, error: last?.ok ? undefined : last?.output, image: last?.image, output: last?.output ?? '' }
    } catch (error) {
      return { ok: false, error: (error as Error).message, output: '' }
    }
  }

  try {
    // Console errors from the page itself (loader crashes, 404 assets, hydration failures).
    await step(`goto ${url}\nwait ${WAIT_MS}`)
    // A signed-out page asking who is signed in gets a 401. That is the right answer, not a fault.
    for (const e of browser.logs().console.filter((l) => l.level === 'error' && !/Failed to load resource.*status of 401\b/.test(l.text)).slice(-5)) {
      problems.push(`Console error: ${e.text.slice(0, 160)}`)
    }

    const desktop = await step(`goto ${url}\nwait ${WAIT_MS}\nscreenshot desktop`)
    if (busy) return skippedBusy()
    if (!desktop.ok) {
      // A preview that is down or still starting is not the worker's fault: skip, do not fail the task.
      if (UNREACHABLE.test(desktop.error ?? '')) {
        return { ran: false, ok: true, problems: [], shots, summary: `skipped, the preview at ${url} did not answer (${(desktop.error ?? '').slice(0, 80)}). Start the preview and reviews will check the rendered page` }
      }
      return { ran: true, ok: false, problems: [...problems, `Desktop screenshot failed: ${desktop.error ?? 'unknown'}`], shots, summary: 'Rendered check failed' }
    }
    shots.push({ name: 'desktop', image: desktop.image })

    // Narrow widths: a screenshot each, then the sideways-scroll check the eye misses.
    for (const [name, size] of [['tablet', '820x1180'], ['mobile', '390x844']] as const) {
      const shot = await step(`viewport ${size}\ngoto ${url}\nwait ${WAIT_MS}\nscreenshot ${name}`)
      if (!shot.ok) { problems.push(`${name[0]!.toUpperCase()}${name.slice(1)} screenshot failed: ${shot.error ?? 'unknown'}`); continue }
      shots.push({ name, image: shot.image })
      // With evaluate, pageFacts below measures sideways scroll per page; this step is the fallback.
      if (browser.evaluate) continue
      const wide = await step('overflow')
      if (wide.ok && wide.output.startsWith('Overflow')) problems.push(`${name} (${size}): ${wide.output}`)
    }

    // A blank page renders as a screenshot but is still broken.
    const body = await step(`text body`)
    // Empty or near-empty body text means the page rendered nothing real, even
    // though the screenshot step succeeded.
    if (body.ok && body.output.trim().length < 20) problems.push('Page body is nearly empty — the app likely failed to render')

    // R24: a 3D scene renders as a canvas. A screenshot of a broken canvas looks
    // like a background, so the canvas itself is measured.
    if (browser.evaluate) {
      const read = browser.evaluate.bind(browser)
      const facts = await readCanvases({ evaluate: read })
      const canvases = facts ? canvasReport(facts) : null
      if (canvases?.problems.length) problems.push(...canvases.problems)

      // Still at phone width: the home page, then every page it links to.
      const judge = (facts: PageFacts | null, name: string) => {
        if (!facts) return
        if (facts.overflow > 4) problems.push(`On a phone, ${name} scrolls sideways by ${facts.overflow}px`)
        if (facts.broken.length) problems.push(`Broken image(s) on ${name}, ${facts.broken.length}: ${facts.broken[0]}`)
        if (facts.stretched?.length) problems.push(`Image(s) stretched tall on ${name}: ${facts.stretched[0]}. The height attribute needs height:auto in the CSS`)
        // A shared footer is one problem, not one per page.
        if (facts.edge && !problems.some((p) => p.includes(`"${facts.edge}"`))) problems.push(`On a phone, text on ${name} touches the edge of the screen: "${facts.edge}". Give that section side padding`)
        if (facts.filler) problems.push(`${name} still has ${facts.filler}`)
        if (facts.deadForm) problems.push(`The form on ${name} sends nothing: no script on the page can deliver what people type. Send it to a server, or open a ready-written WhatsApp message or email to the owner`)
      }
      const home = await pageFacts(read)
      judge(home, 'the home page')
      const homePath = new URL(url).pathname.replace(/index\.html$/, '')
      const others = (home?.links ?? []).filter((link) => new URL(link).pathname.replace(/index\.html$/, '') !== homePath)
      for (const link of others.slice(0, MAX_PAGES)) {
        const name = new URL(link).pathname
        const opened = await step(`goto ${link}\nwait 600`)
        if (!opened.ok && unfinished && /\bHTTP 404\b/.test(opened.error ?? '')) later.push(name)
        else if (!opened.ok) problems.push(`The link to ${name} does not open: ${(opened.error ?? 'unknown').slice(0, 120)}`)
        else judge(await pageFacts(read), name)
      }
    }
  } catch (error) {
    problems.push(`Visual QA aborted: ${(error as Error).message}`)
  }
  if (busy) return skippedBusy()

  return {
    ran: true,
    ok: problems.length === 0,
    problems,
    shots,
    summary: problems.length
      ? `${problems.length} visual problem(s): ${problems[0].slice(0, 120)}`
      : `Rendered at desktop, 820px tablet and 390px mobile widths, no console errors or sideways scroll (${shots.length} screenshots)${later.length ? `. Not built yet: ${later.join(', ')}` : ''}`
  }
}
