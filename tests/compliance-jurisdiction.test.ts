import { describe, expect, it } from 'vitest'
import {
  JURISDICTIONS, buildComplianceReport, complianceDigest, isJurisdiction, jurisdictionLabel,
  scanCompliance, splitByJurisdiction, type ComplianceFinding, type Jurisdiction
} from '../src/shared/compliance'
import type { ScannedFile } from '../src/shared/security'

const file = (path: string, text: string): ScannedFile => ({ path, text })

/** Copy that trips the consent and payment checks, plus one universal asset finding. */
const SITE = [
  file('src/index.html', [
    '<script src="https://www.googletagmanager.com/gtag/js"></script>',
    '<img src="https://cdn.example.com/hero.jpg">'
  ].join('\n')),
  file('src/checkout.ts', 'await stripe.checkout.sessions.create({})')
]

const ids = (findings: ComplianceFinding[]) => findings.map((f) => f.id)

describe('jurisdiction records', () => {
  it('accepts only known places and rejects anything else', () => {
    for (const j of JURISDICTIONS) expect(isJurisdiction(j.id)).toBe(true)
    for (const bad of ['', 'EU', 'us', 'de', null, undefined, 42]) expect(isJurisdiction(bad)).toBe(false)
  })

  it('names a place for copy, and says nothing for unset or elsewhere', () => {
    expect(jurisdictionLabel('uk')).toBe('United Kingdom')
    expect(jurisdictionLabel('eu')).toBe('EU / EEA')
    expect(jurisdictionLabel(null)).toBe('')
    expect(jurisdictionLabel('other')).toBe('')
  })
})

describe('splitting findings by jurisdiction', () => {
  it('keeps a finding whose rule applies where the owner sells', () => {
    const { findings, notApplicable } = splitByJurisdiction(scanCompliance(SITE), 'eu')
    expect(ids(findings)).toContain('consent:tracking')
    expect(ids(notApplicable)).not.toContain('consent:tracking')
  })

  it('moves a finding to not applicable instead of dropping it when the rule is elsewhere', () => {
    const screened = scanCompliance(SITE)
    const { findings, notApplicable } = splitByJurisdiction(screened, 'us-ca')
    // Consent gating is an EU/UK rule in this screen; a California-only seller still sees it, under the other heading.
    expect(ids(findings)).not.toContain('consent:tracking')
    expect(ids(notApplicable)).toContain('consent:tracking')
    // Nothing disappears: every screened finding is in exactly one of the two lists.
    expect(findings.length + notApplicable.length).toBe(screened.length)
    expect([...ids(findings), ...ids(notApplicable)].sort()).toEqual(ids(screened).sort())
  })

  it('keeps every finding when no jurisdiction is recorded', () => {
    const screened = scanCompliance(SITE)
    for (const unset of [null, undefined]) {
      const split = splitByJurisdiction(screened, unset)
      expect(split.findings).toEqual(screened)
      expect(split.notApplicable).toEqual([])
    }
  })

  it('treats "elsewhere" as unstated rather than filtering by guesswork', () => {
    const screened = scanCompliance(SITE)
    const split = splitByJurisdiction(screened, 'other')
    expect(split.findings).toEqual(screened)
    expect(split.notApplicable).toEqual([])
  })

  it('treats a finding with no appliesIn as universal, and one with appliesIn as scoped', () => {
    const universal: ComplianceFinding = { id: 'u', area: 'assets', severity: 'low', title: 't', evidence: 'e', risk: 'r', fix: 'f', legalJudgement: false }
    const scoped: ComplianceFinding = { ...universal, id: 's', appliesIn: ['uk'] }
    expect(ids(splitByJurisdiction([universal, scoped], 'us-fed').findings)).toEqual(['u'])
    expect(ids(splitByJurisdiction([universal, scoped], 'us-fed').notApplicable)).toEqual(['s'])
    expect(ids(splitByJurisdiction([universal, scoped], 'uk').findings)).toEqual(['u', 's'])
  })
})

describe('report with a jurisdiction', () => {
  it('counts only applicable findings, and says how many were set aside', () => {
    const report = buildComplianceReport('/tmp/p', SITE, false, 'us-ca')
    expect(report.jurisdiction).toBe('us-ca')
    expect(report.summary.total).toBe(report.findings.length)
    expect(report.notApplicable.length).toBeGreaterThan(0)
    expect(report.summary.total + report.notApplicable.length).toBe(scanCompliance(SITE).length)
    expect(report.limits.join(' ')).toMatch(/United States, California/)
    expect(report.limits.join(' ')).toMatch(/not deleted/)
  })

  it('tells an owner with no jurisdiction that every regime is shown', () => {
    const report = buildComplianceReport('/tmp/p', SITE, false)
    expect(report.jurisdiction).toBeNull()
    expect(report.notApplicable).toEqual([])
    expect(report.limits.join(' ')).toMatch(/No jurisdiction is recorded/)
    expect(report.limits.join(' ')).not.toMatch(/not applicable where you operate/)
  })

  it('still surfaces a finding that cites no source and applies nowhere in particular', () => {
    const report = buildComplianceReport('/tmp/p', [file('Hero.tsx', '<h1>Guaranteed results</h1>\n<img src="/a.jpg">')], false, 'uk')
    const claim = report.findings.find((f) => f.area === 'claims')
    expect(claim).toBeDefined()
    // A marketing claim is a practice question, not one statute: no citation, but it is still reported.
    expect(claim?.sources).toBeUndefined()
    expect(claim?.appliesIn).toBeUndefined()
    // Other findings in the same report may still cite their own rule.
    expect(report.findings.some((f) => f.sources?.length)).toBe(true)
  })

  it('carries a primary source on the rules that are actually cited', () => {
    const findings = scanCompliance(SITE)
    const consent = findings.find((f) => f.id === 'consent:tracking')
    expect(consent?.appliesIn).toEqual(['eu', 'uk'])
    expect(consent?.sources?.map((s) => s.url)).toContain('https://eur-lex.europa.eu/eli/dir/2002/58/oj')
    const alt = scanCompliance([file('page.html', '<img src="/a.jpg">')]).find((f) => f.area === 'accessibility')
    expect(alt?.sources?.[0]?.url).toBe('https://www.w3.org/TR/WCAG22/')
  })
})

describe('digest with a jurisdiction', () => {
  it('names the place and cites sources', () => {
    const report = buildComplianceReport('/tmp/p', SITE, false, 'eu')
    const digest = complianceDigest(report)
    expect(digest).toMatch(/for EU \/ EEA/)
    expect(digest).toContain('[ePrivacy Directive')
    expect(digest).toMatch(/not legal advice/i)
  })

  it('reports the findings set aside by a narrower jurisdiction without counting them', () => {
    const report = buildComplianceReport('/tmp/p', SITE, false, 'us-ca')
    expect(report.notApplicable.length).toBeGreaterThan(0)
    const digest = complianceDigest(report)
    expect(digest).toMatch(/do not apply in United States, California/)
    expect(digest).toMatch(new RegExp(`\\b${report.notApplicable.length} further item`))
    // The counted total is the applicable findings only.
    expect(digest).toContain(`${report.findings.length} item(s)`)
  })

  it('leaves the place out and prints no set-aside line when it is unset', () => {
    const digest = complianceDigest(buildComplianceReport('/tmp/p', SITE, false, null))
    expect(digest).not.toMatch(/for (EU|United)/)
    expect(digest).not.toMatch(/do not apply in/)
  })
})

describe('jurisdiction values reaching the screen', () => {
  it('only ever scopes by a known place, never by free text', () => {
    const typed = (value: string) => (isJurisdiction(value) ? (value as Jurisdiction) : null)
    expect(typed('eu')).toBe('eu')
    expect(typed('EU')).toBeNull()
    expect(typed('mars')).toBeNull()
  })
})
