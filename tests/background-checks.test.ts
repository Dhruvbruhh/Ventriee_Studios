import { describe, expect, it } from 'vitest'
import { runBackgroundChecks } from '../src/main/checks/backgroundChecks'
import type { SecurityReport } from '../src/shared/security'
import type { ComplianceReport } from '../src/shared/compliance'
import type { A11yReport } from '../src/shared/a11y'

const security = (findings: SecurityReport['findings'] = []): SecurityReport => ({
  generatedAt: 0,
  root: '/p',
  files: 4,
  truncated: false,
  summary: { critical: findings.filter((f) => f.severity === 'critical').length, high: findings.filter((f) => f.severity === 'high').length, medium: 0, low: 0, total: findings.length },
  tools: [],
  findings,
  limits: []
})

const compliance = (findings: ComplianceReport['findings'] = []): ComplianceReport => ({
  generatedAt: 0,
  root: '/p',
  files: 3,
  truncated: false,
  jurisdiction: null,
  summary: { critical: 0, high: findings.filter((f) => f.severity === 'high').length, medium: findings.filter((f) => f.severity === 'medium').length, low: 0, total: findings.length },
  findings,
  notApplicable: [],
  areasChecked: [],
  limits: []
})

const a11y = (over: Partial<A11yReport> = {}): A11yReport => ({
  ran: true, url: 'http://localhost:1', reason: '', findings: [], elements: 42,
  summary: { critical: 0, high: 0, medium: 0, low: 0, total: 0 },
  contrast: { measured: 30, unmeasured: 2 }, limits: [], ...over
})

const finding = (title: string, severity: SecurityReport['findings'][number]['severity'], file = 'src/a.ts') => ({
  id: title, tool: 'secrets' as const, severity, title, file, line: 3, evidence: 'x', impact: 'y', fix: 'z'
})

describe('R21 background checks reported in the chat', () => {
  it('summarises security, compliance and accessibility in one block', async () => {
    const text = await runBackgroundChecks({
      security: async () => security([finding('Hardcoded key', 'critical'), finding('eval use', 'high', 'src/b.ts')]),
      compliance: () => compliance([{ id: 'c1', area: 'licensing', severity: 'high', title: 'Copied asset', evidence: 'x', risk: 'y', fix: 'z', legalJudgement: true }]),
      accessibility: async () => a11y()
    })
    expect(text).toContain('Security: 2 finding(s) (1 critical, 1 high) across 4 files.')
    expect(text).toContain('Worst: critical Hardcoded key (src/a.ts:3)')
    expect(text).toContain('Compliance: 1 item(s) (1 high, 0 medium) across 3 files. 1 need the owner or a lawyer.')
    expect(text).toContain('Accessibility: 0 finding(s) over 42 rendered elements. A clean audit is not conformance.')
    expect(text).toContain('behind All pages')
  })

  it('says a stage did not run instead of reporting a pass', async () => {
    const text = await runBackgroundChecks({
      security: async () => { throw new Error('walker failed') },
      compliance: () => compliance(),
      accessibility: async () => a11y({ ran: false, reason: 'No running preview' })
    })
    expect(text).toContain('Security: did not run: walker failed')
    expect(text).toContain('Accessibility: did not run: No running preview')
    expect(text).not.toContain('0 finding(s) (0 critical')
  })

  it('says accessibility was not audited when there is no preview, without calling it clean', async () => {
    const text = await runBackgroundChecks({ security: async () => security(), compliance: () => compliance() })
    expect(text).toContain('Accessibility: not run, there is no running preview to audit.')
  })

  it('reports an empty security and compliance screen as findings zero, not as safe', async () => {
    const text = await runBackgroundChecks({ security: async () => security(), compliance: () => compliance(), accessibility: async () => a11y() })
    expect(text).toContain('Security: 0 finding(s) (0 critical, 0 high) across 4 files.')
    expect(text).toContain('Compliance: 0 item(s) (0 high, 0 medium) across 3 files.')
    expect(text).toContain('not a release gate')
  })

  it('never throws when a compliance screen fails', async () => {
    const text = await runBackgroundChecks({
      security: async () => security(),
      compliance: () => { throw new Error('disk gone') },
      accessibility: async () => { throw new Error('browser gone') }
    })
    expect(text).toContain('Compliance: did not run: disk gone')
    expect(text).toContain('Accessibility: did not run: browser gone')
  })
})
