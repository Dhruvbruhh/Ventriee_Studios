/**
 * Licence metadata screen (R28). Pure: it classifies what a package's own
 * metadata declares and compares it with the project's licence. It never reads
 * licence text, so a package that declares nothing stays unknown.
 */

import type { ComplianceFinding } from './compliance'
import type { Severity } from './security'

/** How a licence's obligations relate to the project that embeds it. */
export type LicenseClass = 'unknown' | 'permissive' | 'weak-copyleft' | 'strong-copyleft' | 'network-copyleft'

/** Primary sources for the licences a finding can cite. */
export const LICENCE_SOURCES = {
  agpl: { name: 'GNU AGPL-3.0', url: 'https://www.gnu.org/licenses/agpl-3.0.html' },
  gpl: { name: 'GNU GPL-3.0', url: 'https://www.gnu.org/licenses/gpl-3.0.html' },
  lgpl: { name: 'GNU LGPL-3.0', url: 'https://www.gnu.org/licenses/lgpl-3.0.html' },
  mpl: { name: 'Mozilla Public License 2.0', url: 'https://www.mozilla.org/en-US/MPL/2.0/' }
} as const

const RANK: Record<Exclude<LicenseClass, 'unknown'>, number> = {
  permissive: 0,
  'weak-copyleft': 1,
  'strong-copyleft': 2,
  'network-copyleft': 3
}

/** `-only`, `-or-later` and a trailing `+` say the same thing for this comparison. */
function bare(raw: string): string {
  return raw.trim().replace(/^\(|\)$/g, '').trim().toLowerCase()
    .replace(/\s+/g, ' ').replace(/\+$/, '').replace(/-(?:only|or-later)$/, '')
}

function atom(raw: string): { id: string; cls: LicenseClass } {
  const a = bare(raw)
  if (!a) return { id: '', cls: 'unknown' }
  const permissive = (id: string) => ({ id, cls: 'permissive' as const })
  if (a === 'mit' || a === 'x11' || a === 'expat') return permissive('MIT')
  if (a === 'isc') return permissive('ISC')
  if (a === '0bsd') return permissive('0BSD')
  if (a === 'unlicense' || a === 'wtfpl' || a === 'zlib') return permissive(a === 'unlicense' ? 'Unlicense' : a)
  if (a === 'python-2.0') return permissive('Python-2.0')
  if (a.startsWith('apache')) return permissive('Apache-2.0')
  if (a.startsWith('bsd')) return permissive(a.startsWith('bsd-2') ? 'BSD-2-Clause' : 'BSD-3-Clause')
  if (a.startsWith('cc0')) return permissive('CC0-1.0')
  if (a.startsWith('cc-by-sa')) return { id: 'CC-BY-SA-4.0', cls: 'weak-copyleft' }
  if (a.startsWith('cc-by')) return permissive('CC-BY-4.0')
  if (a.startsWith('blueoak') || a.startsWith('blue-oak')) return permissive('BlueOak-1.0.0')
  if (a.startsWith('agpl')) return { id: 'AGPL-3.0', cls: 'network-copyleft' }
  if (a.startsWith('lgpl')) return { id: 'LGPL-3.0', cls: 'weak-copyleft' }
  if (a.startsWith('gpl')) return { id: 'GPL-3.0', cls: 'strong-copyleft' }
  if (a.startsWith('mpl')) return { id: 'MPL-2.0', cls: 'weak-copyleft' }
  if (a.startsWith('epl')) return { id: 'EPL-2.0', cls: 'weak-copyleft' }
  if (a.startsWith('cddl')) return { id: 'CDDL-1.0', cls: 'weak-copyleft' }
  // UNLICENSED is npm's "proprietary, no rights granted", and "SEE LICENSE IN x"
  // points at a file this screen does not read. Both are unknown, not permissive.
  return { id: '', cls: 'unknown' }
}

/**
 * A licence expression to one id and class. A dual licence lets the consumer
 * choose, so `OR` takes the least restrictive branch; `AND` requires all of them,
 * so one unknown branch makes the whole expression unknown.
 */
export function licenceOf(raw: string): { id: string; cls: LicenseClass } {
  const parts = String(raw ?? '').split(/\s+(OR|AND)\s+/i)
  if (parts.length === 1) return atom(raw)
  let result = atom(parts[0])
  for (let i = 1; i < parts.length; i += 2) {
    const op = parts[i].toUpperCase()
    const next = atom(parts[i + 1] ?? '')
    if (op === 'OR') {
      // An unknown branch loses to a branch that states terms.
      if (result.cls === 'unknown') result = next
      else if (next.cls !== 'unknown' && RANK[next.cls] < RANK[result.cls as Exclude<LicenseClass, 'unknown'>]) result = next
    } else {
      if (result.cls === 'unknown' || next.cls === 'unknown') result = { id: '', cls: 'unknown' }
      else if (RANK[next.cls] > RANK[result.cls]) result = next
    }
  }
  return result
}

/** The SPDX-style id, or '' when the metadata does not say. */
export function normaliseLicence(raw: string): string {
  return licenceOf(raw).id
}

/** One dependency's declared licence, and where the declaration was read. */
export interface DependencyLicence {
  name: string
  version?: string
  /** The string the package itself declares. '' when its metadata carries none. */
  licence: string
  source: 'installed' | 'lockfile'
}

const SEVERITY_FOR: Record<Exclude<LicenseClass, 'unknown' | 'permissive'>, Severity> = {
  'weak-copyleft': 'low',
  'strong-copyleft': 'medium',
  'network-copyleft': 'high'
}

const MAX_NAMED = 8

function names(list: DependencyLicence[]): string {
  const named = list.slice(0, MAX_NAMED).map((d) => (d.version ? `${d.name}@${d.version}` : d.name))
  const rest = list.length - named.length
  return rest > 0 ? `${named.join(', ')} and ${rest} more` : named.join(', ')
}

/**
 * Every dependency whose obligations are stronger than the project's own licence
 * grants, plus every dependency that declares nothing. Grouped by licence, because
 * forty GPL packages behind MIT are one question, not forty.
 */
export function dependencyLicenceFindings(
  deps: DependencyLicence[],
  projectLicence: string
): ComplianceFinding[] {
  const project = licenceOf(projectLicence)
  // A project that states no readable licence grants nothing known, so only a
  // strong or network copyleft (which can force source disclosure) is reported.
  // Weak copyleft next to an unreadable licence has no comparison to make.
  const projectRank = project.cls === 'unknown' ? RANK['weak-copyleft'] : RANK[project.cls]
  const groups = new Map<string, { id: string; cls: LicenseClass; deps: DependencyLicence[] }>()
  for (const dep of deps) {
    const { id, cls } = licenceOf(dep.licence)
    if (cls !== 'unknown' && RANK[cls] <= projectRank) continue
    const key = cls === 'unknown' ? 'unknown' : id
    const group = groups.get(key) ?? { id, cls, deps: [] }
    group.deps.push(dep)
    groups.set(key, group)
  }
  const out: ComplianceFinding[] = []
  for (const [key, group] of groups) {
    const fromLock = group.deps.some((d) => d.source === 'lockfile')
    const declared = project.id ? `the project's ${project.id}` : 'a project that declares no licence'
    if (group.cls === 'unknown') {
      out.push({
        id: 'licensing:dependency:unknown',
        area: 'licensing',
        severity: 'low',
        title: 'Dependency with no licence declared in its metadata',
        evidence: `${names(group.deps)}; ${fromLock ? 'the lockfile declares' : 'the installed metadata declares'} no licence`.slice(0, 300),
        risk: 'A dependency that grants no terms cannot be relied on: there is no stated permission to redistribute or even to use it in a product.',
        fix: 'Check the package for a LICENSE file and record the licence, or replace it with one that declares terms.',
        legalJudgement: true
      })
      continue
    }
    const cls = group.cls as Exclude<LicenseClass, 'unknown' | 'permissive'>
    out.push({
      id: `licensing:dependency:${key}`,
      area: 'licensing',
      severity: SEVERITY_FOR[cls],
      title: `Dependency licence ${group.id} carries obligations beyond ${declared}`,
      evidence: `${group.id} in ${names(group.deps)}${fromLock ? ' (from the lockfile)' : ''}`.slice(0, 300),
      risk: cls === 'network-copyleft'
        ? 'AGPL code served over a network can require offering the whole combined source to every user.'
        : cls === 'strong-copyleft'
          ? 'Distributing a build that includes this dependency can require releasing the surrounding source under the same licence.'
          : 'The dependency allows use but attaches conditions per file: keep its notices and publish changes to its own files.',
      fix: 'Confirm the distribution model with the owner, keep the required notices, or replace the dependency.',
      legalJudgement: true,
      sources: [group.id === 'AGPL-3.0' ? LICENCE_SOURCES.agpl : group.id === 'GPL-3.0' ? LICENCE_SOURCES.gpl : group.id === 'LGPL-3.0' ? LICENCE_SOURCES.lgpl : LICENCE_SOURCES.mpl]
    })
  }
  return out
}

/** A font file the project ships, and the licence file found beside it (if any). */
export interface FontFile {
  path: string
  licenceFile: string | null
}

/**
 * A bundled font is offered under its own licence, not the project's. A font with
 * no licence file beside it is a question the owner has to answer.
 */
export function fontLicenceFindings(fonts: FontFile[]): ComplianceFinding[] {
  return fonts.filter((f) => !f.licenceFile).map((f) => ({
    id: `assets:font-file:${f.path}`,
    area: 'licensing',
    severity: 'low' as Severity,
    title: 'Bundled font file with no licence file beside it',
    file: f.path,
    evidence: 'font file shipped with the project; no licence or OFL file in its folder or at the project root',
    risk: 'Most font licences limit web embedding by page views or forbid redistribution; without the licence file the terms cannot be checked.',
    fix: 'Keep the licence or OFL file next to the font, or remove the font and use one whose terms are recorded.',
    legalJudgement: true
  }))
}
