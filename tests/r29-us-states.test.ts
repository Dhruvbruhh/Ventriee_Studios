import { describe, expect, it } from 'vitest'
import {
  JURISDICTIONS, buildComplianceReport, isJurisdiction, jurisdictionLabel,
  scanCompliance, splitByJurisdiction, type ComplianceFinding, type Jurisdiction
} from '../src/shared/compliance'
import type { ScannedFile } from '../src/shared/security'

const file = (path: string, text: string): ScannedFile => ({ path, text })

/** A page that tracks visitors, which is the trigger for the US opt-out duty. */
const TRACKING = [file('src/index.html', '<script src="https://www.googletagmanager.com/gtag/js"></script>')]

const US_STATES: Jurisdiction[] = ['us-ca', 'us-va', 'us-co', 'us-ct', 'us-ut', 'us-tx']

const ids = (findings: ComplianceFinding[]) => findings.map((f) => f.id)
const find = (findings: ComplianceFinding[], id: string) => findings.find((f) => f.id === id)

describe('R29 US state jurisdictions', () => {
  it('offers every state whose statute is cited, and accepts each as a value', () => {
    for (const id of US_STATES) {
      expect(isJurisdiction(id)).toBe(true)
      expect(jurisdictionLabel(id)).toMatch(/^United States, /)
    }
    expect(jurisdictionLabel('us-va')).toBe('United States, Virginia')
    expect(jurisdictionLabel('us-tx')).toBe('United States, Texas')
  })

  it('offers no US state it cannot cite, and never claims a federal statute', () => {
    const us = JURISDICTIONS.map((j) => j.id).filter((id) => id.startsWith('us-'))
    expect(us.sort()).toEqual([...US_STATES, 'us-fed'].sort())
    // There is no federal comprehensive privacy statute, so a US-federal owner sees the state rules apart.
    const federal = splitByJurisdiction(scanCompliance(TRACKING), 'us-fed')
    expect(ids(federal.findings)).not.toContain('privacy:no-opt-out')
    expect(ids(federal.notApplicable)).toContain('privacy:no-opt-out')
  })
})

describe('R29 opt-out of sale and targeted advertising', () => {
  it('flags tracking with no opt-out for every cited state', () => {
    for (const state of US_STATES) {
      const { findings } = splitByJurisdiction(scanCompliance(TRACKING), state)
      const finding = find(findings, 'privacy:no-opt-out')
      expect(finding, state).toBeDefined()
      expect(finding?.appliesIn).toEqual(US_STATES)
      expect(finding?.legalJudgement).toBe(true)
    }
  })

  it('cites the primary text of every state it applies to, by section', () => {
    const finding = find(scanCompliance(TRACKING), 'privacy:no-opt-out')
    const names = (finding?.sources ?? []).map((s) => s.name).join(' | ')
    expect(names).toContain('California Consumer Privacy Act')
    expect(names).toContain('§ 59.1-577')  // Virginia
    expect(names).toContain('§ 6-1-1306')  // Colorado
    expect(names).toContain('§ 42-518')    // Connecticut
    expect(names).toContain('§ 13-61-201') // Utah
    expect(names).toContain('§ 541.051')   // Texas
    const urls = (finding?.sources ?? []).map((s) => s.url)
    expect(new Set(urls).size).toBe(urls.length)
    for (const url of urls) expect(url).toMatch(/^https:\/\//)
  })

  it('accepts a site that offers a way to opt out', () => {
    for (const wording of ['<a href="/do-not-sell">Do not sell or share my personal information</a>', 'We honour Global Privacy Control.', '<button>Opt out of targeted advertising</button>']) {
      const findings = scanCompliance([...TRACKING, file('src/footer.tsx', wording)])
      expect(findings.some((f) => f.id === 'privacy:no-opt-out'), wording).toBe(false)
    }
  })

  it('does not flag a site that collects nothing and tracks nobody', () => {
    expect(scanCompliance([file('src/index.ts', 'export const x = 1')]).some((f) => f.id === 'privacy:no-opt-out')).toBe(false)
  })
})

describe('R29 privacy notice in the US states', () => {
  const collect = file('Contact.tsx', '<form><input type="email" /></form>')

  it('treats a missing privacy notice as a state-law finding too', () => {
    const notice = find(scanCompliance([collect]), 'privacy:no-policy')
    for (const state of US_STATES) expect(notice?.appliesIn, state).toContain(state)
    expect((notice?.sources ?? []).map((s) => s.name).join(' | ')).toMatch(/§ 59\.1-578.*§ 6-1-1308.*§ 42-520.*§ 13-61-302.*§ 541\.102/)
  })

  it('keeps the EU/UK rule when the owner operates there, and still shows the US one apart', () => {
    const { findings, notApplicable } = splitByJurisdiction(scanCompliance([collect, ...TRACKING]), 'eu')
    expect(ids(findings)).toContain('privacy:no-policy')
    expect(ids(findings)).toContain('consent:tracking')
    expect(ids(notApplicable)).toContain('privacy:no-opt-out')
    expect(findings.length + notApplicable.length).toBe(scanCompliance([...TRACKING, collect]).length)
  })

  it('names the state in the report and states what it does not cover', () => {
    const report = buildComplianceReport('/tmp/p', TRACKING, false, 'us-va')
    expect(report.limits.join(' ')).toContain('United States, Virginia')
    expect(report.limits.join(' ')).toContain('California, Virginia, Colorado, Connecticut, Utah and Texas')
    expect(report.findings.some((f) => f.id === 'privacy:no-opt-out')).toBe(true)
    expect(report.notApplicable.some((f) => f.id === 'consent:tracking')).toBe(true)
  })
})
