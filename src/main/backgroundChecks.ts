/**
 * R21: the checks that run behind a finished run say so in the chat outcome, not
 * on a new screen. Security, compliance and the rendered accessibility audit are
 * read-only evidence; their detail pages stay behind All pages.
 *
 * The summary is assembled from prepared reports, so it is testable without a
 * store, a browser or a disk. A stage that could not run says so: a check that
 * did not run is never reported as a pass.
 */

import { SEVERITY_ORDER, type SecurityReport } from '../shared/security'
import type { ComplianceReport } from '../shared/compliance'
import type { A11yReport } from '../shared/a11y'

export interface BackgroundPorts {
  security: () => Promise<SecurityReport>
  compliance: () => ComplianceReport
  /** Omitted when there is no rendered page to audit. */
  accessibility?: () => Promise<A11yReport>
}

/** Never throws. An empty string means every check was switched off or unavailable. */
export async function runBackgroundChecks(ports: BackgroundPorts): Promise<string> {
  const lines: string[] = ['Background checks (read-only, not a release gate):']

  try {
    const report = await ports.security()
    const worst = report.findings
      .slice()
      .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity))
      .slice(0, 3)
      .map((f) => `${f.severity} ${f.title}${f.file ? ` (${f.file}${f.line ? `:${f.line}` : ''})` : ''}`)
    lines.push(`- Security: ${report.summary.total} finding(s) (${report.summary.critical} critical, ${report.summary.high} high) across ${report.files} files.${worst.length ? ` Worst: ${worst.join('; ')}.` : ''}`)
  } catch (error) {
    lines.push(`- Security: did not run: ${(error as Error).message}`)
  }

  try {
    const report = ports.compliance()
    const needOwner = report.findings.filter((f) => f.legalJudgement).length
    const worst = report.findings
      .slice()
      .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity))
      .slice(0, 3)
      .map((f) => `${f.severity} ${f.title}`)
    lines.push(`- Compliance: ${report.summary.total} item(s) (${report.summary.high} high, ${report.summary.medium} medium) across ${report.files} files.${needOwner ? ` ${needOwner} need the owner or a lawyer.` : ''}${worst.length ? ` Worst: ${worst.join('; ')}.` : ''}`)
  } catch (error) {
    lines.push(`- Compliance: did not run: ${(error as Error).message}`)
  }

  try {
    if (!ports.accessibility) {
      lines.push('- Accessibility: not run, there is no running preview to audit.')
    } else {
      const report = await ports.accessibility()
      lines.push(
        report.ran
          ? `- Accessibility: ${report.summary.total} finding(s) over ${report.elements} rendered elements. A clean audit is not conformance.`
          : `- Accessibility: did not run: ${report.reason}`
      )
    }
  } catch (error) {
    lines.push(`- Accessibility: did not run: ${(error as Error).message}`)
  }

  lines.push('The detail is in the Security and Compliance pages behind All pages.')
  return lines.join('\n')
}
