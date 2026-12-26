import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { designIssues, readDesignSystem } from './designGate'
import { accessibilityCheck, imageAssets, launchCheck, performanceCheck } from './verify'
import { collectFiles, scanProject } from './securityScan'
import type { SecurityReport } from '../../shared/security'

/**
 * The gates a finished build is repaired against, besides its own typecheck, build and tests:
 * security, accessibility, speed, launch basics and the design system. Tools decide, no model is
 * called. They used to be only reported, after the repair pass was already over.
 */
export const SECURITY_GATE = 'security scan'
export const SITE_GATE = 'site quality checks'
export interface GateProblems { security: string[]; site: string[] }

/** A public site needs a sitemap and link previews; a tool behind a login does not. */
export const isPublicSite = (brief: string) =>
  /\b(web ?sites?|site|landing|home ?page|portfolio|blog|store|shop|storefront)\b/i.test(brief) && !/\b(web ?app|dashboard|internal|admin|portal|management system|crm|erp)\b/i.test(brief)

const securityProblems = (report: SecurityReport) => report.findings
  // A dependency's own high finding often has no fixed version yet, so only a critical one is worth a repair.
  .filter((f) => f.severity === 'critical' || (f.severity === 'high' && f.tool !== 'deps'))
  .map((f) => `${f.severity}: ${f.title}${f.file ? ` (${f.file}${f.line ? `:${f.line}` : ''})` : ''}. ${f.fix}`)

export async function gateProblems(root: string, publicSite: boolean): Promise<GateProblems> {
  const { files } = collectFiles(root)
  const tag = (area: string, issues: string[]) => issues.map((i) => `${area}: ${i}`)
  return {
    security: securityProblems(await scanProject(root)),
    site: [
      ...tag('accessibility', accessibilityCheck(files).issues),
      ...tag('speed', performanceCheck(files, imageAssets(root, files)).issues),
      ...(publicSite ? tag('launch', launchCheck(files, (rel) => existsSync(join(root, rel)), []).issues) : []),
      ...tag('design', designIssues(readDesignSystem(root), files))
    ]
  }
}

/** Line numbers and counts move when a file is edited; the fault is the same one. */
const same = (problem: string) => problem.replace(/\d+/g, '#')

/** Only what this run brought in: a small change to an old project is not a reason to rework all of it. */
export function newProblems(now: GateProblems, before: readonly string[]): GateProblems {
  const old = new Set(before.map(same))
  const fresh = (list: string[]) => list.filter((p) => !old.has(same(p)))
  return { security: fresh(now.security), site: fresh(now.site) }
}
