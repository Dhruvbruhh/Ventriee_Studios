import { describe, expect, it } from 'vitest'
import {
  COMPLIANCE_AREAS, buildComplianceReport, complianceDigest, scanCompliance, summarizeCompliance,
  type ComplianceFinding
} from '../src/shared/compliance'
import type { ScannedFile } from '../src/shared/security'

const file = (path: string, text: string): ScannedFile => ({ path, text })
const ids = (findings: ComplianceFinding[]) => findings.map((f) => f.id)

describe('scanCompliance: third-party assets', () => {
  it('flags one hotlinked asset per host per file, not per occurrence', () => {
    const findings = scanCompliance([
      file('index.html', [
        '<img src="https://cdn.example.com/a.jpg">',
        '<img src="https://cdn.example.com/b.jpg">',
        '<img src="/local/logo.png">'
      ].join('\n'))
    ])
    const external = findings.filter((f) => f.area === 'assets' && f.title.includes('hotlinked'))
    expect(external).toHaveLength(1)
    expect(external[0].file).toBe('index.html')
    expect(external[0].line).toBe(1)
    expect(external[0].evidence).toContain('https://cdn.example.com/a.jpg')
    // A reuse question is the owner's to answer, so it is marked as needing a human.
    expect(external[0].legalJudgement).toBe(true)
  })

  it('treats a known embed host as a lower-severity embed and localhost as local', () => {
    const findings = scanCompliance([
      file('page.html', [
        '<iframe src="https://www.youtube.com/embed/abc" title="Tour"></iframe>',
        '<img src="http://localhost:5173/hero.png" alt="Hero">',
        '<video poster="https://assets.example.org/p.jpg"></video>'
      ].join('\n'))
    ])
    const assets = findings.filter((f) => f.area === 'assets')
    expect(assets.find((f) => f.title.includes('Third-party embed'))?.severity).toBe('low')
    expect(assets.some((f) => f.evidence.includes('localhost'))).toBe(false)
    expect(assets.some((f) => f.evidence.includes('assets.example.org'))).toBe(true)
  })

  it('flags third-party fonts and CSS url() references', () => {
    const findings = scanCompliance([
      file('styles.css', '@import url("https://fonts.googleapis.com/css2?family=Inter");\n.hero { background: url("https://images.example.net/bg.webp"); }')
    ])
    expect(findings.some((f) => f.id === 'assets:font:styles.css')).toBe(true)
    expect(findings.some((f) => f.severity !== 'critical' && f.evidence.includes('images.example.net'))).toBe(true)
  })

  it('leaves a fully local page alone', () => {
    const findings = scanCompliance([
      file('index.html', '<html><body><img src="/img/hero.jpg"><a href="/about">About</a></body></html>')
    ])
    expect(findings.filter((f) => f.area === 'assets')).toEqual([])
  })
})

describe('scanCompliance: privacy, consent and payments', () => {
  it('flags data collection with no privacy policy', () => {
    const findings = scanCompliance([
      file('Contact.tsx', 'export const C = () => <form><input type="email" name="email" /><button>Subscribe</button></form>')
    ])
    expect(ids(findings)).toContain('privacy:no-policy')
  })

  it('accepts data collection when the project carries a policy', () => {
    const findings = scanCompliance([
      file('Contact.tsx', '<form><input type="email" /></form>'),
      file('pages/privacy.md', '# Privacy Policy\nWe keep your email for 24 months, then delete it on request.')
    ])
    expect(findings.some((f) => f.area === 'privacy')).toBe(false)
  })

  it('flags a policy that never states retention, and accepts one that does', () => {
    const collect = file('Contact.tsx', '<form><input type="email" /></form>')
    const vague = scanCompliance([collect, file('pages/privacy.md', '# Privacy Policy\nWe store your email to answer you.')])
    expect(vague.find((f) => f.id === 'privacy:no-retention')?.legalJudgement).toBe(true)
    const stated = scanCompliance([collect, file('pages/privacy.md', '# Privacy Policy\nWe retain your email for 12 months and delete your data on request.')])
    expect(stated.some((f) => f.id === 'privacy:no-retention')).toBe(false)
  })

  it('accepts plain-language retention wording from a real generated policy', () => {
    const collect = file('contact.html', '<form><input type="email" /></form>')
    for (const policy of [
      'How long it is kept. The website keeps no copy at all.',
      'We do not keep booking messages once the stay is over.',
      'You can ask us to delete a booking message at any time.',
      'Booking details are not kept after checkout.'
    ]) {
      const found = scanCompliance([collect, file('privacy.html', `<h1>Privacy policy</h1><p>${policy}</p>`)])
      expect(found.some((f) => f.id === 'privacy:no-retention'), policy).toBe(false)
    }
    const vague = scanCompliance([collect, file('privacy.html', '<h1>Privacy policy</h1><p>We store your email to answer you and keep the site fast.</p>')])
    expect(vague.some((f) => f.id === 'privacy:no-retention')).toBe(true)
  })

  it('flags a tracker with no consent gate, and accepts it once a banner exists', () => {
    const tracker = file('lib/analytics.ts', "gtag('config', 'G-XXXX')")
    expect(scanCompliance([tracker]).map((f) => f.id)).toContain('consent:tracking')
    const gated = scanCompliance([tracker, file('components/CookieBanner.tsx', '<div>We use cookies. <button>Accept cookies</button></div>')])
    expect(gated.some((f) => f.area === 'consent')).toBe(false)
  })

  it('flags a payment flow with no terms, and accepts one with terms', () => {
    const pay = file('api/checkout.ts', "const session = await stripe.checkout.sessions.create({})")
    expect(scanCompliance([pay]).map((f) => f.id)).toContain('payments:no-terms')
    expect(scanCompliance([pay, file('pages/terms.md', '# Terms of Service\nRefunds within 14 days.')]).some((f) => f.area === 'payments')).toBe(false)
  })
})

describe('scanCompliance: licensing', () => {
  it('flags AGPL as a network-copyleft question', () => {
    const findings = scanCompliance([file('package.json', JSON.stringify({ name: 'x', license: 'AGPL-3.0-only' }))])
    const copyleft = findings.find((f) => f.id === 'licensing:copyleft')
    expect(copyleft?.severity).toBe('high')
    expect(copyleft?.legalJudgement).toBe(true)
  })

  it('flags GPL lower than AGPL', () => {
    const findings = scanCompliance([file('package.json', JSON.stringify({ license: 'GPL-3.0' }))])
    expect(findings.find((f) => f.id === 'licensing:copyleft')?.severity).toBe('medium')
  })

  it('flags a package with no licence and no LICENSE file', () => {
    const findings = scanCompliance([file('package.json', JSON.stringify({ name: 'x' }))])
    expect(ids(findings)).toContain('licensing:none')
  })

  it('accepts a declared licence with a LICENSE file, and UNLICENSED as a decision already made', () => {
    expect(scanCompliance([
      file('package.json', JSON.stringify({ license: 'MIT' })),
      file('LICENSE', 'MIT License')
    ]).some((f) => f.area === 'licensing')).toBe(false)
    expect(scanCompliance([file('package.json', JSON.stringify({ license: 'UNLICENSED' }))]).some((f) => f.id === 'licensing:none')).toBe(false)
  })

  it('survives a malformed package.json without throwing', () => {
    expect(() => scanCompliance([file('package.json', '{ not json')])).not.toThrow()
  })
})

describe('scanCompliance: marketing claims', () => {
  it('flags an absolute claim in visible copy and ignores code identifiers', () => {
    const findings = scanCompliance([
      file('Hero.tsx', '<h1>Guaranteed results in 30 days</h1>'),
      file('lib/claim.ts', 'const guaranteedRate = 0.5')
    ])
    const claims = findings.filter((f) => f.area === 'claims')
    expect(claims).toHaveLength(1)
    expect(claims[0].file).toBe('Hero.tsx')
    expect(claims[0].evidence).toContain('Guaranteed results')
  })

  it('does not flag ordinary marketing copy', () => {
    const findings = scanCompliance([file('Hero.tsx', '<h1>A calm place to stay in the old town</h1>')])
    expect(findings.filter((f) => f.area === 'claims')).toEqual([])
  })
})

describe('scanCompliance: trademark and accessibility', () => {
  it('flags a registered-mark symbol in visible copy, once per file', () => {
    const findings = scanCompliance([
      file('About.tsx', '<p>Acme Widgets® and BetaCore® are our marks.</p>\n<p>More ® copy.</p>')
    ])
    const marks = findings.filter((f) => f.area === 'trademark')
    expect(marks).toHaveLength(1)
    expect(marks[0].file).toBe('About.tsx')
    expect(marks[0].line).toBe(1)
    expect(marks[0].legalJudgement).toBe(true)
  })

  it('does not confuse the TM symbol with a registration claim', () => {
    expect(scanCompliance([file('About.tsx', '<p>Acme Widgets™</p>')]).filter((f) => f.area === 'trademark')).toEqual([])
  })

  it('counts images without alt text and ignores ones that have it', () => {
    const findings = scanCompliance([
      file('Hero.tsx', '<img src="/a.jpg" alt="Room with a view" />\n<img src="/b.jpg" />\n<img src="/c.png" />')
    ])
    const alt = findings.find((f) => f.area === 'accessibility')
    expect(alt?.title).toBe('2 images without alt text')
    expect(alt?.line).toBe(2)
    expect(alt?.legalJudgement).toBe(false)
  })

  it('leaves decorative and accessible images alone', () => {
    const findings = scanCompliance([file('Hero.tsx', '<img src="/a.jpg" alt="" /><img src="/b.jpg" alt="Map" />')])
    expect(findings.some((f) => f.area === 'accessibility')).toBe(false)
  })

  it('does not treat alt text in a code-only file as an accessibility finding', () => {
    expect(scanCompliance([file('lib/img.ts', '<img src="/x.jpg" />')]).some((f) => f.area === 'accessibility')).toBe(false)
  })
})

describe('report and digest', () => {
  it('summarises severity and states its own limits', () => {
    const report = buildComplianceReport('/tmp/p', [
      file('index.html', '<img src="https://cdn.example.com/a.jpg">'),
      file('package.json', JSON.stringify({ license: 'AGPL-3.0' }))
    ], false)
    expect(report.summary.total).toBe(report.findings.length)
    expect(report.summary.high).toBe(1)
    expect(report.areasChecked).toEqual(COMPLIANCE_AREAS)
    expect(report.limits.join(' ')).toMatch(/not legal advice/i)
    expect(report.limits.join(' ')).toMatch(/not mean the project is compliant/i)
    expect(summarizeCompliance(report.findings)).toEqual(report.summary)
  })

  it('adds a partial-report limit when the walk was truncated', () => {
    const report = buildComplianceReport('/tmp/p', [], true)
    expect(report.limits.some((l) => /File cap reached/.test(l))).toBe(true)
    expect(report.findings).toEqual([])
  })

  it('digests worst first, names human decisions, and keeps the disclaimer', () => {
    const report = buildComplianceReport('/tmp/p', [
      file('index.html', '<h1>Risk-free investment</h1>\n<img src="https://cdn.example.com/a.jpg">'),
      file('package.json', JSON.stringify({ license: 'AGPL-3.0' }))
    ], false)
    const digest = complianceDigest(report)
    expect(digest).toMatch(/^Read-only compliance screen: \d+ item\(s\)/)
    expect(digest).toContain('(needs the owner or a lawyer)')
    expect(digest).toMatch(/not legal advice/i)
    // high (AGPL) is listed before low (claim)
    expect(digest.indexOf('[high]')).toBeLessThan(digest.indexOf('[low]'))
  })
})
