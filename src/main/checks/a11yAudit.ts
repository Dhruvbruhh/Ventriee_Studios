import { buildA11yReport, notRunA11y, parseSnapshot, type A11yReport } from '../../shared/a11y'
import type { VisualQaBrowser } from './visualQa'

/**
 * Runtime accessibility audit (R10): open the running preview in the sandboxed
 * browser and read the DOM the browser actually built. `compliance.ts` counts
 * missing `alt` in source; this finds the barriers that only exist after render,
 * and it measures contrast on the colours that were painted.
 *
 * The walker collects facts only. Every judgement is in `shared/a11y.ts`, so it
 * is testable without a DOM.
 */

/** The slice of BrowserAutomation the audit needs. Structural, so tests fake it. */
export interface A11yBrowser extends VisualQaBrowser {
  /** Run page-context JavaScript and return its JSON. */
  evaluate: (code: string) => Promise<string>
}

const WAIT_MS = 2500
const MAX_NODES = 600
const MAX_CONTRAST = 200

/** Injected into the page. Returns one JSON-serialisable snapshot. */
const WALK = `(() => {
  const MAX_NODES = ${MAX_NODES}, MAX_CONTRAST = ${MAX_CONTRAST}
  let truncated = false
  const clean = (s, n) => String(s == null ? '' : s).replace(/\\s+/g, ' ').trim().slice(0, n)
  const visible = (el) => {
    if (el.closest('[aria-hidden="true"]')) return false
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false
    return el.getClientRects().length > 0
  }
  const path = (el) => {
    if (el.id) return '#' + CSS.escape(el.id)
    const label = el.getAttribute('aria-label')
    if (label) return el.tagName.toLowerCase() + '[aria-label="' + label.replace(/"/g, "'").slice(0, 40) + '"]'
    const name = el.getAttribute('name')
    if (name) return el.tagName.toLowerCase() + '[name="' + name.replace(/"/g, "'") + '"]'
    let out = el.tagName.toLowerCase()
    const parent = el.parentElement
    if (parent) {
      const same = [...parent.children].filter((c) => c.tagName === el.tagName)
      if (same.length > 1) out += ':nth-of-type(' + (same.indexOf(el) + 1) + ')'
    }
    return out
  }
  const text = (el, n) => clean(el && (el.innerText || el.textContent), n)
  const textOf = (values) => clean(values.join(' '), 120)
  const labelsOf = (el) => el.labels && el.labels.length ? textOf([...el.labels].map((l) => l.innerText || l.textContent || '')) : ''
  const labelledby = (el) => {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean)
    if (!ids.length) return ''
    return clean(ids.map((id) => { const t = document.getElementById(id); return t ? (t.innerText || t.textContent || '') : '' }).join(' '), 120)
  }
  const childAlt = (el) => clean([...el.querySelectorAll('img[alt]')].map((i) => i.getAttribute('alt') || '').join(' '), 120)
  if (!document.body) return { url: location.href, lang: document.documentElement.lang || '', title: document.title || '', nodes: [], headings: [], contrast: [], truncated: false }
  const nodes = []
  for (const el of document.querySelectorAll('a,button,input,select,textarea,summary,img,[role],[tabindex],[contenteditable="true"]')) {
    if (nodes.length >= MAX_NODES) { truncated = true; break }
    if (!visible(el)) continue
    const tag = el.tagName.toLowerCase()
    nodes.push({
      tag,
      role: el.getAttribute('role') || '',
      selector: path(el),
      text: text(el, 120),
      childAlt: childAlt(el),
      ariaLabel: clean(el.getAttribute('aria-label'), 120),
      labelledby: labelledby(el),
      label: labelsOf(el),
      alt: el.hasAttribute('alt') ? clean(el.getAttribute('alt'), 200) : null,
      title: clean(el.getAttribute('title'), 120),
      type: (el.getAttribute('type') || '').toLowerCase(),
      value: clean(el.value, 80),
      href: tag === 'a' ? (el.getAttribute('href') || '') : ''
    })
  }
  const headings = []
  for (const el of document.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    if (!visible(el)) continue
    headings.push({ level: Number(el.tagName.charAt(1)), text: text(el, 80) })
    if (headings.length >= 200) { truncated = true; break }
  }
  const contrast = []
  const seen = new Set()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    if (contrast.length >= MAX_CONTRAST) { truncated = true; break }
    const node = walker.currentNode
    const value = clean(node.nodeValue, 60)
    if (!value) continue
    const el = node.parentElement
    if (!el || seen.has(el) || !visible(el)) continue
    seen.add(el)
    const cs = getComputedStyle(el)
    const bgs = []
    let bgImage = false
    for (let cur = el; cur; cur = cur.parentElement) {
      const style = getComputedStyle(cur)
      if (style.backgroundImage && style.backgroundImage !== 'none') { bgImage = true; break }
      const colour = style.backgroundColor
      if (colour && colour !== 'transparent' && !/rgba\\([^)]*,\\s*0\\)$/.test(colour)) bgs.push(colour)
      if (bgs.length >= 6) break
    }
    contrast.push({
      selector: path(el),
      text: value,
      fg: cs.color,
      bgs,
      bgImage,
      fontSize: parseFloat(cs.fontSize) || 16,
      bold: (parseInt(cs.fontWeight, 10) || 400) >= 600
    })
  }
  return { url: location.href, lang: document.documentElement.lang || '', title: document.title || '', nodes, headings, contrast, truncated }
})()`

/** Open the preview and audit it. Never throws: a failure is a report that says why it did not run. */
export async function runA11yAudit(browser: A11yBrowser, url: string): Promise<A11yReport> {
  if (!url) return notRunA11y('', 'No running preview: there is no rendered page to audit.')
  try {
    const nav = await browser.run(`goto ${url}\nwait ${WAIT_MS}`)
    if (!nav.ok) return notRunA11y(url, `Could not open ${url}: ${nav.error ?? 'the browser step failed'}`)
    const snapshot = parseSnapshot(await browser.evaluate(WALK))
    if (!snapshot) return notRunA11y(url, 'The page returned no readable snapshot, so nothing was audited.')
    return buildA11yReport({ ...snapshot, url: snapshot.url || url })
  } catch (error) {
    return notRunA11y(url, `The audit could not run: ${(error as Error).message}`)
  }
}
