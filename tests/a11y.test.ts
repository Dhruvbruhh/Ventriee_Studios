import { describe, expect, it } from 'vitest'
import {
  A11Y_LIMITS,
  accessibleName,
  a11yDigest,
  auditSnapshot,
  buildA11yReport,
  composite,
  contrastRatio,
  contrastThreshold,
  effectiveBackground,
  isLargeText,
  notRunA11y,
  parseColor,
  parseSnapshot,
  relativeLuminance,
  summarizeA11y,
  type A11yNode,
  type PageSnapshot
} from '../src/shared/a11y'

function node(over: Partial<A11yNode>): A11yNode {
  return {
    tag: 'button', role: '', selector: 'button', text: '', childAlt: '', ariaLabel: '', labelledby: '',
    label: '', alt: null, title: '', type: '', value: '', href: '', ...over
  }
}

function page(over: Partial<PageSnapshot> = {}): PageSnapshot {
  return { url: 'http://localhost:5173/', lang: 'en', title: 'App', nodes: [], headings: [], contrast: [], truncated: false, ...over }
}

describe('colour maths', () => {
  it('parses the colour forms a browser computes', () => {
    expect(parseColor('#000')).toEqual({ r: 0, g: 0, b: 0, a: 1 })
    expect(parseColor('#ffffff')).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseColor('#ff000080')).toEqual({ r: 255, g: 0, b: 0, a: 128 / 255 })
    expect(parseColor('rgb(10, 20, 30)')).toEqual({ r: 10, g: 20, b: 30, a: 1 })
    expect(parseColor('rgba(10, 20, 30, 0.5)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 })
    expect(parseColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 })
  })

  it('refuses anything that is not a colour', () => {
    expect(parseColor('')).toBeNull()
    expect(parseColor('var(--text)')).toBeNull()
    expect(parseColor('currentColor')).toBeNull()
    expect(parseColor('#12345')).toBeNull()
    expect(parseColor('rgb(nope)')).toBeNull()
  })

  it('gives the WCAG ratios for black and white', () => {
    const black = parseColor('#000')!
    const white = parseColor('#fff')!
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5)
    expect(contrastRatio(white, white)).toBeCloseTo(1, 5)
    expect(relativeLuminance(white)).toBeCloseTo(1, 5)
    expect(relativeLuminance(black)).toBeCloseTo(0, 5)
    // #767676 on white is the canonical just-passing 4.54:1.
    expect(contrastRatio(parseColor('#767676')!, white)).toBeCloseTo(4.54, 1)
  })

  it('composites translucent colours source-over', () => {
    const half = composite(parseColor('rgba(0,0,0,0.5)')!, parseColor('#fff')!)
    expect(half.r).toBeCloseTo(127.5, 1)
    expect(half.a).toBe(1)
    expect(composite(parseColor('rgba(0,0,0,0)')!, parseColor('#fff')!)).toMatchObject({ r: 255, a: 1 })
  })

  it('walks the background stack down to the white canvas, and gives up on an unknown layer', () => {
    expect(effectiveBackground([])).toMatchObject({ r: 255, g: 255, b: 255, a: 1 })
    // A translucent overlay over the canvas: 50% black on white is mid grey.
    expect(effectiveBackground(['rgba(0,0,0,0.5)'])).toMatchObject({ r: 127.5, a: 1 })
    // An opaque layer hides everything beneath it.
    expect(effectiveBackground(['#000', '#fff'])).toMatchObject({ r: 0, g: 0, b: 0, a: 1 })
    expect(effectiveBackground(['var(--bg)'])).toBeNull()
  })

  it('knows the large-text and AA/AAA thresholds', () => {
    expect(isLargeText(16, false)).toBe(false)
    expect(isLargeText(24, false)).toBe(true)
    expect(isLargeText(19, true)).toBe(true)
    expect(isLargeText(18, true)).toBe(false)
    expect(contrastThreshold(16, false)).toBe(4.5)
    expect(contrastThreshold(24, false)).toBe(3)
    expect(contrastThreshold(16, false, 'AAA')).toBe(7)
    expect(contrastThreshold(24, false, 'AAA')).toBe(4.5)
  })
})

describe('accessibleName', () => {
  it('prefers labelledby, then aria-label, then native names', () => {
    expect(accessibleName(node({ labelledby: 'Close', ariaLabel: 'X', text: 'Y' }))).toBe('Close')
    expect(accessibleName(node({ ariaLabel: 'Close dialog', text: 'X' }))).toBe('Close dialog')
    expect(accessibleName(node({ text: 'Save' }))).toBe('Save')
    expect(accessibleName(node({ tag: 'a', href: '/home', childAlt: 'Home page' }))).toBe('Home page')
    expect(accessibleName(node({ tag: 'input', type: 'submit', value: 'Send' }))).toBe('Send')
    expect(accessibleName(node({ tag: 'img', alt: 'A hotel at dusk' }))).toBe('A hotel at dusk')
    expect(accessibleName(node({ title: 'Last resort' }))).toBe('Last resort')
  })

  it('treats an empty aria-label as no name and a decorative alt as a name', () => {
    expect(accessibleName(node({ ariaLabel: '   ', text: 'Real text' }))).toBe('Real text')
    expect(accessibleName(node({ tag: 'img', alt: '' }))).toBe('')
    expect(accessibleName(node({ tag: 'img' }))).toBe('')
  })

  it('collapses whitespace so a pretty-printed button still has a name', () => {
    expect(accessibleName(node({ text: '\n   Save\n   changes  ' }))).toBe('Save changes')
  })
})

describe('auditSnapshot', () => {
  it('reports controls and links without a name', () => {
    const findings = auditSnapshot(page({
      nodes: [
        node({ tag: 'button', selector: '#menu', text: '' }),
        node({ tag: 'a', href: '/x', selector: 'a.icon', childAlt: '' }),
        node({ tag: 'button', selector: '#save', text: 'Save' })
      ]
    }))
    const names = findings.filter((f) => f.rule === 'name')
    expect(names.map((f) => f.selector)).toEqual(['#menu', 'a.icon'])
    expect(names[0].wcag.id).toBe('4.1.2')
    expect(names[1].wcag.id).toBe('2.4.4')
  })

  it('ignores an anchor with no href: it is not a link', () => {
    const findings = auditSnapshot(page({ nodes: [node({ tag: 'a', href: '', selector: 'a.anchor' })] }))
    expect(findings.filter((f) => f.rule === 'name')).toEqual([])
  })

  it('reports a role=button div with no name', () => {
    const findings = auditSnapshot(page({ nodes: [node({ tag: 'div', role: 'button', selector: '#go' })] }))
    expect(findings.find((f) => f.rule === 'name')?.selector).toBe('#go')
  })

  it('reports form fields with no label but accepts a placeholder-free label or aria-label', () => {
    const findings = auditSnapshot(page({
      nodes: [
        node({ tag: 'input', type: 'email', selector: 'input[name=email]' }),
        node({ tag: 'input', type: 'text', selector: '#named', ariaLabel: 'Search' }),
        node({ tag: 'textarea', selector: '#msg', label: 'Message' }),
        node({ tag: 'input', type: 'hidden', selector: '#token' }),
        node({ tag: 'input', type: 'submit', selector: '#send', value: 'Send' })
      ]
    }))
    expect(findings.filter((f) => f.rule === 'label').map((f) => f.selector)).toEqual(['input[name=email]'])
  })

  it('reports images rendered with no alt attribute at all', () => {
    const findings = auditSnapshot(page({
      nodes: [
        node({ tag: 'img', selector: 'img.hero', alt: null }),
        node({ tag: 'img', selector: 'img.deco', alt: '' }),
        node({ tag: 'img', selector: 'img.real', alt: 'Reception' })
      ]
    }))
    expect(findings.filter((f) => f.rule === 'alt').map((f) => f.selector)).toEqual(['img.hero'])
  })

  it('reports empty headings and skipped levels, as advisory where it is only a jump', () => {
    const findings = auditSnapshot(page({
      headings: [
        { level: 1, text: 'Hotel' },
        { level: 3, text: 'Rooms' },
        { level: 2, text: '' }
      ]
    }))
    const headings = findings.filter((f) => f.rule === 'heading')
    expect(headings.map((f) => f.title)).toEqual(['Heading level jumps from h1 to h3', 'Heading with no text'])
    expect(headings[0].wcag.level).toBeNull()
    expect(headings[1].wcag.level).toBe('A')
  })

  it('does not flag a heading sequence that steps down correctly', () => {
    const findings = auditSnapshot(page({ headings: [{ level: 1, text: 'A' }, { level: 2, text: 'B' }, { level: 3, text: 'C' }, { level: 2, text: 'D' }] }))
    expect(findings.filter((f) => f.rule === 'heading')).toEqual([])
  })

  it('reports a page with no lang', () => {
    expect(auditSnapshot(page({ lang: '' })).find((f) => f.rule === 'lang')?.wcag.id).toBe('3.1.1')
    expect(auditSnapshot(page({ lang: 'en-GB' })).filter((f) => f.rule === 'lang')).toEqual([])
  })

  it('flags text that renders below the contrast minimum', () => {
    const findings = auditSnapshot(page({
      contrast: [
        { selector: 'p.pale', text: 'Faint grey on white', fg: 'rgb(153, 153, 153)', bgs: [], bgImage: false, fontSize: 16, bold: false },
        { selector: 'p.dark', text: 'Readable', fg: 'rgb(20, 20, 20)', bgs: [], bgImage: false, fontSize: 16, bold: false }
      ]
    }))
    const contrast = findings.filter((f) => f.rule === 'contrast')
    expect(contrast.map((f) => f.selector)).toEqual(['p.pale'])
    expect(contrast[0].title).toContain('4.5:1')
    expect(contrast[0].wcag.level).toBe('AA')
  })

  it('applies the 3:1 large-text threshold and does not flag 3.1:1 large text', () => {
    // #949494 on white is about 3.03:1.
    const findings = auditSnapshot(page({
      contrast: [{ selector: 'h1', text: 'Big', fg: 'rgb(148, 148, 148)', bgs: [], bgImage: false, fontSize: 32, bold: false }]
    }))
    expect(findings.filter((f) => f.rule === 'contrast')).toEqual([])
    // The same colour at body size fails.
    const small = auditSnapshot(page({
      contrast: [{ selector: 'p', text: 'Small', fg: 'rgb(148, 148, 148)', bgs: [], bgImage: false, fontSize: 16, bold: false }]
    }))
    expect(small.filter((f) => f.rule === 'contrast')).toHaveLength(1)
  })

  it('reports text over an image as unmeasured, never as passing', () => {
    const report = buildA11yReport(page({
      contrast: [{ selector: 'h1', text: 'Over the photo', fg: 'rgb(255, 255, 255)', bgs: [], bgImage: true, fontSize: 48, bold: true }]
    }))
    expect(report.findings.filter((f) => f.rule === 'contrast')).toEqual([])
    expect(report.contrast).toEqual({ measured: 0, unmeasured: 1 })
    expect(report.limits.some((l) => l.includes('unmeasured'))).toBe(true)
  })

  it('measures contrast on the composite of translucent text and translucent backgrounds', () => {
    const report = buildA11yReport(page({
      contrast: [
        // 50% black on white paints mid grey: about 3.95:1, a real failure at body size.
        { selector: 'p.alpha', text: 'Half-transparent black', fg: 'rgba(0,0,0,0.5)', bgs: [], bgImage: false, fontSize: 16, bold: false },
        { selector: 'p.on-black', text: 'Dark on dark', fg: 'rgb(40, 40, 40)', bgs: ['rgb(10, 10, 10)'], bgImage: false, fontSize: 16, bold: false },
        // Opaque white on an opaque dark panel passes.
        { selector: 'p.panel', text: 'Readable on the panel', fg: 'rgb(255, 255, 255)', bgs: ['rgb(20, 20, 20)'], bgImage: false, fontSize: 16, bold: false }
      ]
    }))
    expect(report.contrast.measured).toBe(3)
    expect(report.findings.filter((f) => f.rule === 'contrast').map((f) => f.selector)).toEqual(['p.alpha', 'p.on-black'])
  })
})

describe('buildA11yReport', () => {
  it('counts by severity and keeps the disclaimer', () => {
    const report = buildA11yReport(page({
      lang: '',
      nodes: [node({ tag: 'button', selector: '#x' })]
    }))
    expect(report.ran).toBe(true)
    expect(report.summary).toEqual({ critical: 0, high: 1, medium: 1, low: 0, total: 2 })
    expect(report.limits.slice(0, A11Y_LIMITS.length)).toEqual(A11Y_LIMITS)
    expect(report.limits.join(' ')).toContain('not conformance')
  })

  it('caps a noisy rule and says how many were withheld', () => {
    const nodes = Array.from({ length: 20 }, (_, i) => node({ selector: `#b${i}` }))
    const report = buildA11yReport(page({ nodes }))
    expect(report.findings).toHaveLength(12)
    expect(report.summary.total).toBe(12)
    expect(report.limits.some((l) => l.startsWith('8 further finding'))).toBe(true)
  })

  it('says so when the walker hit its cap', () => {
    const report = buildA11yReport(page({ truncated: true }))
    expect(report.limits.some((l) => l.includes('element cap'))).toBe(true)
  })

  it('summarises severity counts', () => {
    expect(summarizeA11y([])).toEqual({ critical: 0, high: 0, medium: 0, low: 0, total: 0 })
  })
})

describe('parseSnapshot', () => {
  it('reads a walker payload', () => {
    const gathered = parseSnapshot(JSON.stringify({
      url: 'http://localhost:5173/',
      lang: 'en',
      title: 'Home',
      nodes: [{ tag: 'BUTTON', selector: '#b', text: 'Save', alt: null }],
      headings: [{ level: 1, text: 'Welcome' }],
      contrast: [{ selector: 'p', text: 'Hi', fg: 'rgb(0, 0, 0)', bgs: ['rgb(255, 255, 255)'], bgImage: false, fontSize: 16, bold: false }],
      truncated: false
    }))
    expect(gathered?.nodes[0]).toMatchObject({ tag: 'button', selector: '#b', text: 'Save', alt: null })
    expect(gathered?.headings).toEqual([{ level: 1, text: 'Welcome' }])
    expect(gathered?.contrast[0]).toMatchObject({ fg: 'rgb(0, 0, 0)', fontSize: 16 })
  })

  it('returns null for anything that is not a page snapshot', () => {
    expect(parseSnapshot('not json')).toBeNull()
    expect(parseSnapshot('null')).toBeNull()
    expect(parseSnapshot('[]')).toBeNull()
    expect(parseSnapshot('{"nodes":{}}')).toBeNull()
  })

  it('defaults missing fields instead of throwing on a partial payload', () => {
    const gathered = parseSnapshot('{"nodes":[{"tag":"a"}]}')
    expect(gathered?.nodes[0]).toMatchObject({ tag: 'a', alt: null, href: '', text: '' })
    expect(gathered?.lang).toBe('')
    expect(gathered?.contrast).toEqual([])
  })
})

describe('notRunA11y and a11yDigest', () => {
  it('says plainly that nothing was audited', () => {
    const report = notRunA11y('', 'No running preview: there is no rendered page to audit.')
    expect(report.ran).toBe(false)
    expect(report.findings).toEqual([])
    expect(report.limits).toEqual(A11Y_LIMITS)
    expect(a11yDigest(report)).toBe('Rendered accessibility audit did not run: No running preview: there is no rendered page to audit.')
  })

  it('digests findings with the level and the disclaimer', () => {
    const report = buildA11yReport(page({ lang: '', nodes: [node({ selector: '#x' })] }))
    const digest = a11yDigest(report)
    expect(digest).toContain('WCAG 4.1.2 A')
    expect(digest).toContain('WCAG 3.1.1 A')
    expect(digest).toContain('not conformance')
  })
})
