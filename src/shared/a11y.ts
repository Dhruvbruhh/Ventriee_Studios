/**
 * Runtime accessibility audit (master prompt Part 15/16). `compliance.ts` counts
 * missing `alt` text in the source; this reads the *rendered* page, where the
 * failures that matter only exist after JavaScript runs: a button whose icon
 * font never loaded has no name, a form field lost its label, contrast of the
 * colour the browser actually painted.
 *
 * Pure on purpose: the browser half (`A11Y_WALK` in `main/a11yAudit.ts`) only
 * collects facts, so every decision here is testable without a DOM.
 *
 * This is a subset of WCAG 2.2 at one viewport. A clean result is not conformance
 * and never says so.
 */

import type { Severity } from './security'

export interface A11yCriterion {
  id: string
  name: string
  /** null = advisory: a real usability signal, not a conformance failure. */
  level: 'A' | 'AA' | 'AAA' | null
}

export const WCAG = {
  nonTextContent: { id: '1.1.1', name: 'Non-text Content', level: 'A' },
  infoAndRelationships: { id: '1.3.1', name: 'Info and Relationships', level: 'A' },
  infoAndRelationshipsAdvisory: { id: '1.3.1', name: 'Info and Relationships', level: null },
  contrastMinimum: { id: '1.4.3', name: 'Contrast (Minimum)', level: 'AA' },
  linkPurpose: { id: '2.4.4', name: 'Link Purpose (In Context)', level: 'A' },
  labelsOrInstructions: { id: '3.3.2', name: 'Labels or Instructions', level: 'A' },
  languageOfPage: { id: '3.1.1', name: 'Language of Page', level: 'A' },
  nameRoleValue: { id: '4.1.2', name: 'Name, Role, Value', level: 'A' }
} satisfies Record<string, A11yCriterion>

export const WCAG_SOURCE = { name: 'WCAG 2.2', url: 'https://www.w3.org/TR/WCAG22/' }

/** One element as the injected walker saw it. Attributes only: the naming rules live here. */
export interface A11yNode {
  tag: string
  /** Explicit `role` attribute, '' when absent. */
  role: string
  selector: string
  /** Visible text, whitespace-collapsed and clipped. */
  text: string
  /** alt text of images inside the element, so an image-only link still has a name. */
  childAlt: string
  ariaLabel: string
  /** Resolved text of the ids in aria-labelledby. */
  labelledby: string
  /** Text of the associated <label>, when the control has one. */
  label: string
  /** null when there is no alt attribute; '' when it is present and empty (decorative). */
  alt: string | null
  title: string
  /** input type, lowercased. '' for other tags. */
  type: string
  value: string
  href: string
}

/** A run of visible text and the colours the browser computed for it. */
export interface ContrastSample {
  selector: string
  text: string
  fg: string
  /** Background colours from the element upward. Composited over the white canvas. */
  bgs: string[]
  /** An ancestor paints an image or gradient, so the real backdrop is unknown. */
  bgImage: boolean
  fontSize: number
  bold: boolean
}

export interface PageSnapshot {
  url: string
  /** <html lang>, '' when absent. */
  lang: string
  title: string
  nodes: A11yNode[]
  headings: Array<{ level: number; text: string }>
  contrast: ContrastSample[]
  /** The walker hit its cap; later elements were not checked. */
  truncated: boolean
}

export interface A11yFinding {
  id: string
  rule: 'name' | 'label' | 'alt' | 'heading' | 'lang' | 'contrast'
  severity: Severity
  wcag: A11yCriterion
  selector: string
  title: string
  evidence: string
  fix: string
}

export interface A11yReport {
  ran: boolean
  url: string
  /** Why nothing was audited, when ran is false. */
  reason: string
  findings: A11yFinding[]
  summary: Record<Severity, number> & { total: number }
  /** Elements the walk looked at. */
  elements: number
  contrast: { measured: number; unmeasured: number }
  limits: string[]
}

export const A11Y_LIMITS = [
  'Automated checks catch a minority of real barriers: keyboard traps, focus order, screen-reader announcements and reading order need a person.',
  'A clean report is not conformance with WCAG. It means this subset of checks found nothing at one viewport, in one rendering.',
  'Accessible names are computed from aria-labelledby, aria-label, an associated <label>, alt text, visible text and title. Other naming mechanisms are not evaluated.',
  'Contrast is measured only where the backdrop is a solid colour. Text over an image, gradient or with opacity is reported as unmeasured, never as passing.'
]

/** Contrast is a ratio, so it is only meaningful on colours we can parse. */
export interface Rgba { r: number; g: number; b: number; a: number }

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb(...)`, `rgba(...)`, `transparent`. Null when not a colour. */
export function parseColor(value: string): Rgba | null {
  const text = value.trim().toLowerCase()
  if (!text) return null
  if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  const hex = /^#([0-9a-f]{3,8})$/.exec(text)
  if (hex) {
    const h = hex[1]
    const at = (i: number) => parseInt(h.length <= 4 ? h[i].repeat(2) : h.slice(i * 2, i * 2 + 2), 16)
    if (h.length === 3 || h.length === 4) return { r: at(0), g: at(1), b: at(2), a: h.length === 4 ? at(3) / 255 : 1 }
    if (h.length === 6 || h.length === 8) return { r: at(0), g: at(1), b: at(2), a: h.length === 8 ? at(3) / 255 : 1 }
    return null
  }
  const fn = /^rgba?\(([^)]+)\)$/.exec(text)
  if (!fn) return null
  const parts = fn[1].split(/[,/\s]+/).filter(Boolean).map(Number)
  if (parts.length < 3 || parts.slice(0, 3).some((n) => !Number.isFinite(n))) return null
  const [r, g, b] = parts.map((n) => clamp(Math.round(n), 0, 255))
  const raw = parts.length > 3 ? parts[3] : 1
  // A percentage alpha ("rgba(0,0,0,50%)") is written with a % sign, so Number() yields NaN.
  const a = Number.isFinite(raw) ? clamp(raw, 0, 1) : 1
  return { r, g, b, a }
}

/** Source-over: `fg` painted on top of `bg`. Both must be opaque at the end for a ratio to mean anything. */
export function composite(fg: Rgba, bg: Rgba): Rgba {
  const a = fg.a + bg.a * (1 - fg.a)
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 }
  const mix = (f: number, b: number) => (f * fg.a + b * bg.a * (1 - fg.a)) / a
  return { r: mix(fg.r, bg.r), g: mix(fg.g, bg.g), b: mix(fg.b, bg.b), a }
}

/** WCAG relative luminance of an opaque colour. */
export function relativeLuminance(c: Rgba): number {
  const channel = (v: number) => {
    const s = clamp(v, 0, 255) / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b)
}

export function contrastRatio(a: Rgba, b: Rgba): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

/** WCAG "large text": 18pt (24px) normal, 14pt (18.66px) bold. */
export function isLargeText(fontSizePx: number, bold: boolean): boolean {
  return fontSizePx >= 24 || (bold && fontSizePx >= 18.66)
}

/** The ratio a run of text must reach at AA (and AAA where asked). */
export function contrastThreshold(fontSizePx: number, bold: boolean, level: 'AA' | 'AAA' = 'AA'): number {
  const large = isLargeText(fontSizePx, bold)
  if (level === 'AAA') return large ? 4.5 : 7
  return large ? 3 : 4.5
}

/**
 * The accessible name, by the subset of HTML-AAM this audit can check.
 * aria-labelledby wins, then aria-label, then the native name, then title.
 */
export function accessibleName(node: A11yNode): string {
  const pick = (v: string) => v.replace(/\s+/g, ' ').trim()
  if (pick(node.labelledby)) return pick(node.labelledby)
  if (pick(node.ariaLabel)) return pick(node.ariaLabel)
  const type = node.type.toLowerCase()
  // Value is the name for a submission button, and the label for a button caption.
  if (node.tag === 'input' && (type === 'submit' || type === 'button' || type === 'reset')) {
    if (pick(node.value)) return pick(node.value)
  }
  if (node.tag === 'img') {
    if (node.alt !== null) return pick(node.alt)
  } else if (pick(node.text)) return pick(node.text)
  if (pick(node.childAlt)) return pick(node.childAlt)
  if (pick(node.label)) return pick(node.label)
  if (pick(node.value)) return pick(node.value)
  return pick(node.title)
}

const INTERACTIVE = new Set(['a', 'button', 'input', 'select', 'textarea', 'summary'])
const FORM = new Set(['input', 'select', 'textarea'])
/** Input types that take a name but no label. */
const UNLABELLED_OK = new Set(['hidden', 'submit', 'button', 'reset', 'image'])

export function isInteractive(node: A11yNode): boolean {
  if (INTERACTIVE.has(node.tag)) return node.tag !== 'a' || !!node.href
  return ['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'combobox', 'textbox', 'slider', 'menuitem'].includes(node.role.toLowerCase())
}

const clip = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n)}…` : s)

function nameFindings(snapshot: PageSnapshot): A11yFinding[] {
  const out: A11yFinding[] = []
  for (const node of snapshot.nodes) {
    if (!isInteractive(node)) continue
    // Form fields get the more specific label rule; reporting both would double-count one defect.
    if (FORM.has(node.tag)) continue
    if (accessibleName(node)) continue
    const link = node.tag === 'a' && !!node.href
    out.push({
      id: `name:${node.selector}`,
      rule: 'name',
      severity: 'high',
      wcag: link ? WCAG.linkPurpose : WCAG.nameRoleValue,
      selector: node.selector,
      title: link ? 'Link has no accessible name' : 'Control has no accessible name',
      evidence: `${node.tag}${node.role ? `[role=${node.role}]` : ''} with no text, aria-label, labelledby or title`,
      fix: link
        ? 'Put text inside the link, or an image with meaningful alt, or add aria-label.'
        : 'Add visible text, aria-label, or an associated label. A screen reader otherwise announces only "button".'
    })
  }
  return out
}

function labelFindings(snapshot: PageSnapshot): A11yFinding[] {
  const out: A11yFinding[] = []
  for (const node of snapshot.nodes) {
    if (!FORM.has(node.tag)) continue
    if (UNLABELLED_OK.has(node.type.toLowerCase())) continue
    if (accessibleName(node)) continue
    out.push({
      id: `label:${node.selector}`,
      rule: 'label',
      severity: 'high',
      wcag: WCAG.labelsOrInstructions,
      selector: node.selector,
      title: 'Form field has no label',
      evidence: `${node.tag}${node.type ? `[type=${node.type}]` : ''} with no <label>, aria-label or aria-labelledby${node.title ? '' : ' (a placeholder is not a label)'}`,
      fix: 'Add a <label for> with the field name, or aria-label when the design hides it visually.'
    })
  }
  return out
}

function altFindings(snapshot: PageSnapshot): A11yFinding[] {
  const out: A11yFinding[] = []
  for (const node of snapshot.nodes) {
    if (node.tag !== 'img' || node.alt !== null) continue
    out.push({
      id: `alt:${node.selector}`,
      rule: 'alt',
      severity: 'medium',
      wcag: WCAG.nonTextContent,
      selector: node.selector,
      title: 'Image rendered with no alt attribute',
      evidence: 'An <img> in the live DOM has no alt attribute',
      fix: 'Describe the image, or use alt="" if it is decorative. The source screen cannot see images added at runtime; this can.'
    })
  }
  return out
}

function headingFindings(snapshot: PageSnapshot): A11yFinding[] {
  const out: A11yFinding[] = []
  const headings = snapshot.headings.filter((h) => h.level >= 1 && h.level <= 6)
  for (let i = 0; i < headings.length; i += 1) {
    const h = headings[i]
    if (!h.text.trim()) {
      out.push({
        id: `heading-empty:${i}`,
        rule: 'heading',
        severity: 'low',
        wcag: WCAG.infoAndRelationships,
        selector: `h${h.level}`,
        title: 'Heading with no text',
        evidence: `An empty h${h.level} is in the rendering`,
        fix: 'Give the heading its text, or remove it: an empty heading announces a section that does not exist.'
      })
      continue
    }
    const prev = headings[i - 1]
    if (!prev || h.level <= prev.level + 1) continue
    out.push({
      id: `heading-jump:${i}`,
      rule: 'heading',
      severity: 'low',
      // A skipped level is a navigation annoyance, not itself a failure of 1.3.1.
      wcag: WCAG.infoAndRelationshipsAdvisory,
      selector: `h${h.level}`,
      title: `Heading level jumps from h${prev.level} to h${h.level}`,
      evidence: `"${clip(h.text, 40)}" follows "${clip(prev.text, 40)}"`,
      fix: 'Use the next level down, or keep the visual size and change only the tag. Advisory: screen-reader users navigate by level.'
    })
  }
  return out
}

function langFindings(snapshot: PageSnapshot): A11yFinding[] {
  if (snapshot.lang.trim()) return []
  return [{
    id: 'lang:html',
    rule: 'lang',
    severity: 'medium',
    wcag: WCAG.languageOfPage,
    selector: 'html',
    title: 'Page has no language',
    evidence: '<html> has no lang attribute',
    fix: 'Set lang on the root element, for example <html lang="en">. A screen reader otherwise guesses the pronunciation.'
  }]
}

/** The colour actually painted behind a run of text, composited down to the white canvas. */
export function effectiveBackground(bgs: string[]): Rgba | null {
  const colors = bgs.map(parseColor)
  if (colors.some((c) => c === null)) return null
  // The canvas is white in every browser unless the page paints it, so this is the floor.
  let bg: Rgba = { r: 255, g: 255, b: 255, a: 1 }
  for (let i = colors.length - 1; i >= 0; i -= 1) bg = composite(colors[i]!, bg)
  return bg.a < 0.999 ? null : bg
}

function contrastFindings(snapshot: PageSnapshot): { findings: A11yFinding[]; measured: number; unmeasured: number } {
  const out: A11yFinding[] = []
  let measured = 0
  let unmeasured = 0
  for (const sample of snapshot.contrast) {
    const fg = parseColor(sample.fg)
    const bg = sample.bgImage ? null : effectiveBackground(sample.bgs)
    if (!fg || fg.a === 0 || !bg) {
      unmeasured += 1
      continue
    }
    // Text with its own transparency sits on the backdrop at that alpha.
    const painted = fg.a < 1 ? composite(fg, bg) : fg
    measured += 1
    const ratio = contrastRatio(painted, bg)
    const need = contrastThreshold(sample.fontSize, sample.bold)
    if (ratio >= need) continue
    out.push({
      id: `contrast:${sample.selector}`,
      rule: 'contrast',
      severity: 'medium',
      wcag: WCAG.contrastMinimum,
      selector: sample.selector,
      title: `Text contrast ${ratio.toFixed(2)}:1, below the ${need}:1 minimum`,
      evidence: `"${clip(sample.text, 50)}" ${sample.fg} on ${sample.bgs[0] ?? 'the page background'}, ${sample.fontSize.toFixed(0)}px${sample.bold ? ' bold' : ''}`,
      fix: `Darken or lighten the text until it reaches ${need}:1 at this size. Large text (24px, or 18.66px bold) may go to 3:1.`
    })
  }
  return { findings: out, measured, unmeasured }
}

const RULE_CAP = 12

function capByRule(findings: A11yFinding[]): { kept: A11yFinding[]; dropped: number } {
  const counts = new Map<string, number>()
  const kept: A11yFinding[] = []
  let dropped = 0
  for (const finding of findings) {
    const n = counts.get(finding.rule) ?? 0
    if (n >= RULE_CAP) {
      dropped += 1
      continue
    }
    counts.set(finding.rule, n + 1)
    kept.push(finding)
  }
  return { kept, dropped }
}

export function summarizeA11y(findings: A11yFinding[]): A11yReport['summary'] {
  const summary = { critical: 0, high: 0, medium: 0, low: 0, total: findings.length }
  for (const finding of findings) summary[finding.severity] += 1
  return summary
}

/** Every check over a collected page snapshot. Pure: no browser, no disk. */
export function auditSnapshot(snapshot: PageSnapshot): A11yFinding[] {
  const contrast = contrastFindings(snapshot)
  return [
    ...nameFindings(snapshot),
    ...labelFindings(snapshot),
    ...altFindings(snapshot),
    ...headingFindings(snapshot),
    ...langFindings(snapshot),
    ...contrast.findings
  ]
}

export function buildA11yReport(snapshot: PageSnapshot): A11yReport {
  const { kept, dropped } = capByRule(auditSnapshot(snapshot))
  const contrast = contrastFindings(snapshot)
  return {
    ran: true,
    url: snapshot.url,
    reason: '',
    findings: kept,
    summary: summarizeA11y(kept),
    elements: snapshot.nodes.length,
    contrast: { measured: contrast.measured, unmeasured: contrast.unmeasured },
    limits: [
      ...A11Y_LIMITS,
      ...(snapshot.truncated ? ['The page walk reached its element cap, so later elements on the page were not checked.'] : []),
      ...(dropped ? [`${dropped} further finding(s) were not listed: each rule shows its first ${RULE_CAP}.`] : [])
    ]
  }
}

/** The honest empty answer: nothing was audited, and why. */
export function notRunA11y(url: string, reason: string): A11yReport {
  return {
    ran: false,
    url,
    reason,
    findings: [],
    summary: { critical: 0, high: 0, medium: 0, low: 0, total: 0 },
    elements: 0,
    contrast: { measured: 0, unmeasured: 0 },
    limits: A11Y_LIMITS
  }
}

const asString = (v: unknown): string => (typeof v === 'string' ? v : '')

/**
 * Read the walker's JSON. Missing fields default; a payload that is not a page
 * snapshot at all is null, so a dry run cannot be mistaken for a clean page.
 */
export function parseSnapshot(text: string): PageSnapshot | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const page = raw as Record<string, unknown>
  if (!Array.isArray(page.nodes)) return null
  const nodes: A11yNode[] = []
  for (const item of page.nodes) {
    if (!item || typeof item !== 'object') continue
    const n = item as Record<string, unknown>
    if (!asString(n.tag)) continue
    nodes.push({
      tag: asString(n.tag).toLowerCase(),
      role: asString(n.role),
      selector: asString(n.selector) || asString(n.tag).toLowerCase(),
      text: asString(n.text),
      childAlt: asString(n.childAlt),
      ariaLabel: asString(n.ariaLabel),
      labelledby: asString(n.labelledby),
      label: asString(n.label),
      alt: typeof n.alt === 'string' ? n.alt : null,
      title: asString(n.title),
      type: asString(n.type),
      value: asString(n.value),
      href: asString(n.href)
    })
  }
  const headings: Array<{ level: number; text: string }> = []
  for (const item of Array.isArray(page.headings) ? page.headings : []) {
    if (!item || typeof item !== 'object') continue
    const h = item as Record<string, unknown>
    const level = Number(h.level)
    if (!Number.isInteger(level)) continue
    headings.push({ level, text: asString(h.text) })
  }
  const contrast: ContrastSample[] = []
  for (const item of Array.isArray(page.contrast) ? page.contrast : []) {
    if (!item || typeof item !== 'object') continue
    const c = item as Record<string, unknown>
    if (!asString(c.fg)) continue
    contrast.push({
      selector: asString(c.selector),
      text: asString(c.text),
      fg: asString(c.fg),
      bgs: Array.isArray(c.bgs) ? c.bgs.filter((b): b is string => typeof b === 'string') : [],
      bgImage: c.bgImage === true,
      fontSize: Number.isFinite(Number(c.fontSize)) ? Number(c.fontSize) : 16,
      bold: c.bold === true
    })
  }
  return {
    url: asString(page.url),
    lang: asString(page.lang),
    title: asString(page.title),
    nodes,
    headings,
    contrast,
    truncated: page.truncated === true
  }
}

const ORDER: Severity[] = ['critical', 'high', 'medium', 'low']

/** Compact text for a reviewer prompt. Evidence, with the disclaimer attached. */
export function a11yDigest(report: A11yReport): string {
  if (!report.ran) return `Rendered accessibility audit did not run: ${report.reason}`
  const top = [...report.findings].sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity)).slice(0, 10)
  const level = (f: A11yFinding) => (f.wcag.level ? `WCAG ${f.wcag.id} ${f.wcag.level}` : `WCAG ${f.wcag.id} advisory`)
  return [
    `Rendered accessibility audit (subset of WCAG 2.2): ${report.summary.total} finding(s) over ${report.elements} elements; contrast measured on ${report.contrast.measured}, not measurable on ${report.contrast.unmeasured}.`,
    ...top.map((f) => `- [${f.severity}] ${level(f)} ${f.selector} ${f.title}`),
    'A clean audit is not conformance and does not replace a person using a screen reader.'
  ].join('\n')
}
