/**
 * Legal and compliance risk review (master prompt Part 17). Real, deterministic,
 * read-only checks over a project's text so a reviewer reasons about evidence
 * instead of inventing legal requirements.
 *
 * This is a risk screen, not legal advice: it names the questions a qualified
 * lawyer or the owner must answer, and it never claims a project is compliant.
 */

import { bySeverity, summarize, type ScannedFile, type Severity } from './security'

export type ComplianceArea = 'licensing' | 'privacy' | 'consent' | 'assets' | 'claims' | 'payments' | 'trademark' | 'accessibility'

export const COMPLIANCE_AREAS: ComplianceArea[] = ['licensing', 'privacy', 'consent', 'assets', 'claims', 'payments', 'trademark', 'accessibility']

/** Where the owner sells or operates. 'other' means unstated: nothing is filtered out. */
export type Jurisdiction = 'eu' | 'uk' | 'us-ca' | 'us-va' | 'us-co' | 'us-ct' | 'us-ut' | 'us-tx' | 'us-fed' | 'other'

export const JURISDICTIONS: Array<{ id: Jurisdiction; label: string }> = [
  { id: 'eu', label: 'EU / EEA' },
  { id: 'uk', label: 'United Kingdom' },
  { id: 'us-ca', label: 'United States, California' },
  { id: 'us-va', label: 'United States, Virginia' },
  { id: 'us-co', label: 'United States, Colorado' },
  { id: 'us-ct', label: 'United States, Connecticut' },
  { id: 'us-ut', label: 'United States, Utah' },
  { id: 'us-tx', label: 'United States, Texas' },
  { id: 'us-fed', label: 'United States, federal' },
  { id: 'other', label: 'Elsewhere, or not decided' }
]

export function isJurisdiction(value: unknown): value is Jurisdiction {
  return JURISDICTIONS.some((j) => j.id === value)
}

/** A primary source for a rule, so the owner can check the screen instead of trusting it. */
export interface ComplianceSource {
  name: string
  url: string
}

export interface ComplianceFinding {
  id: string
  area: ComplianceArea
  severity: Severity
  title: string
  file?: string
  line?: number
  evidence: string
  risk: string
  fix: string
  /** True when resolving it needs a jurisdiction-specific legal decision, not an edit. */
  legalJudgement: boolean
  /** The regimes whose rules make this a finding. Absent means it applies wherever the project is sold. */
  appliesIn?: Jurisdiction[]
  /** The instruments that make this a finding. Absent when the finding is a practice question, not a cited rule. */
  sources?: ComplianceSource[]
}

export interface ComplianceReport {
  generatedAt: number
  root: string
  /** Files handed to the checks. */
  files: number
  /** True when the walker stopped at its cap; the report is partial. */
  truncated: boolean
  /** The owner's stated jurisdiction, or null when unset. */
  jurisdiction: Jurisdiction | null
  /** Severity counts over the applicable findings only. */
  summary: Record<Severity, number> & { total: number }
  findings: ComplianceFinding[]
  /** Screened but asked about rules of another place: shown apart, never dropped. */
  notApplicable: ComplianceFinding[]
  areasChecked: ComplianceArea[]
  limits: string[]
}

export const COMPLIANCE_LIMITS = [
  'This is a risk screen, not legal advice: it reads text, it cannot decide whether a use is lawful in your jurisdiction.',
  'Dependency licences are read from installed metadata and the lockfile, never from licence text; a package whose metadata states no licence is reported as unknown.',
  'It does not verify the licence of files it cannot read, of media behind a URL, or whether a dependency\'s licence text matches what its metadata claims.',
  'A clean result means these checks found nothing. It does not mean the project is compliant.',
  'US coverage cites California, Virginia, Colorado, Connecticut, Utah and Texas; other state statutes, and the question of whether a project meets any statute\'s revenue or volume threshold, are for the owner or a lawyer.'
]

/**
 * Primary sources for the rules that are actually cited. Each one is the
 * instrument itself, so the owner can read the rule rather than trust a summary.
 */
const SRC = {
  agpl: { name: 'GNU AGPL-3.0', url: 'https://www.gnu.org/licenses/agpl-3.0.html' },
  gpl: { name: 'GNU GPL-3.0', url: 'https://www.gnu.org/licenses/gpl-3.0.html' },
  gdpr: { name: 'GDPR (Regulation (EU) 2016/679)', url: 'https://eur-lex.europa.eu/eli/reg/2016/679/oj' },
  ccpa: { name: 'California Consumer Privacy Act', url: 'https://oag.ca.gov/privacy/ccpa' },
  eprivacy: { name: 'ePrivacy Directive 2002/58/EC, Art. 5(3)', url: 'https://eur-lex.europa.eu/eli/dir/2002/58/oj' },
  pecr: { name: 'UK Privacy and Electronic Communications Regulations 2003', url: 'https://www.legislation.gov.uk/uksi/2003/2426/contents' },
  consumerRights: { name: 'Consumer Rights Directive 2011/83/EU', url: 'https://eur-lex.europa.eu/eli/dir/2011/83/oj' },
  ukConsumer: { name: 'UK Consumer Contracts Regulations 2013', url: 'https://www.legislation.gov.uk/uksi/2013/3134/contents' },
  wcag: { name: 'WCAG 2.2', url: 'https://www.w3.org/TR/WCAG22/' },
  // Notice duties: each statute section that requires a privacy notice.
  vaNotice: { name: 'Code of Virginia § 59.1-578 (Consumer Data Protection Act)', url: 'https://law.lis.virginia.gov/vacode/title59.1/chapter53/section59.1-578/' },
  coNotice: { name: 'C.R.S. § 6-1-1308 (Colorado Privacy Act, duties of controllers)', url: 'https://colorado.public.law/statutes/crs_6-1-1308' },
  ctNotice: { name: 'Conn. Gen. Stat. § 42-520 (Connecticut Data Privacy Act)', url: 'https://www.cga.ct.gov/current/pub/chap_743jj.htm#sec_42-520' },
  utNotice: { name: 'Utah Code § 13-61-302 (Utah Consumer Privacy Act, privacy notice)', url: 'https://le.utah.gov/xcode/Title13/Chapter61/13-61-S302.html' },
  txNotice: { name: 'Tex. Bus. & Com. Code § 541.102 (Texas Data Privacy and Security Act)', url: 'https://statutes.capitol.texas.gov/Docs/BC/htm/BC.541.htm' },
  // Opt-out rights: each statute section granting the right to opt out of sale and targeted advertising.
  vaRights: { name: 'Code of Virginia § 59.1-577 (consumer rights)', url: 'https://law.lis.virginia.gov/vacode/title59.1/chapter53/section59.1-577/' },
  coRights: { name: 'C.R.S. § 6-1-1306 (Colorado Privacy Act, consumer personal data rights)', url: 'https://colorado.public.law/statutes/crs_6-1-1306' },
  ctRights: { name: 'Conn. Gen. Stat. § 42-518 (consumers\' rights)', url: 'https://www.cga.ct.gov/current/pub/chap_743jj.htm#sec_42-518' },
  utRights: { name: 'Utah Code § 13-61-201 (consumer rights)', url: 'https://le.utah.gov/xcode/Title13/Chapter61/13-61-S201.html' },
  txRights: { name: 'Tex. Bus. & Com. Code § 541.051 (consumer personal data rights)', url: 'https://statutes.capitol.texas.gov/Docs/BC/htm/BC.541.htm' }
} satisfies Record<string, ComplianceSource>

/**
 * The US states whose comprehensive privacy statute this screen cites by section.
 * A state not listed here gets no rule rather than a guess, and there is no federal
 * comprehensive privacy statute to cite.
 */
const US_STATES: Jurisdiction[] = ['us-ca', 'us-va', 'us-co', 'us-ct', 'us-ut', 'us-tx']
const US_NOTICE_SOURCES: ComplianceSource[] = [SRC.ccpa, SRC.vaNotice, SRC.coNotice, SRC.ctNotice, SRC.utNotice, SRC.txNotice]
const US_OPT_OUT_SOURCES: ComplianceSource[] = [SRC.ccpa, SRC.vaRights, SRC.coRights, SRC.ctRights, SRC.utRights, SRC.txRights]

/** Files whose text can hold markup, styles or copy worth checking. */
const MARKUP = /\.(?:html?|tsx?|jsx?|vue|svelte|astro|css|mdx?|txt)$/i
/** Tracking scripts that commonly require consent before they run. */
const TRACKING = /\b(?:gtag|googletagmanager\.com|google-analytics\.com|posthog|mixpanel|hotjar|fbq|clarity\.ms)\b/i
const CONSENT = /\b(?:cookie[- ]?consent|cookiebot|cookieyes|osano|consentMode|accept (?:all )?cookies)\b/i
const COLLECT = /<input[^>]*type\s*=\s*["']?(?:email|password|tel)\b|\bnewsletter\b|\bsubscribe\b/i
const PRIVACY = /\bprivacy policy\b|\bcookie policy\b|\bdatenschutz\b/i
const PAYMENT = /\b(?:stripe|paypal|braintree|paddle)\b|checkout\.sessions?\.create/i
const TERMS = /\bterms of (?:service|use)\b|\bterms and conditions\b/i
const EXTERNAL_MEDIA = /<(img|video|source|audio|iframe)\b[^>]*\b(?:src|poster)\s*=\s*["'](https?:\/\/[^"'\s]+)/gi
const CSS_URL = /url\(\s*["']?(https?:\/\/[^"')\s]+)/gi
const FONT = /@font-face|fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit/i
/** Phrases that turn copy into a regulated claim in most jurisdictions. */
const CLAIM = /\b(guaranteed?|risk[- ]free|#1|number one|best in|world'?s best|miracle|100% (?:safe|effective|guaranteed|accurate|cure)|cures?|clinically proven)\b/i
const EMBED_HOST = /(?:^|\.)(youtube\.com|youtu\.be|vimeo\.com|google\.com\/maps|maps\.google|spotify\.com|w\.soundcloud\.com)/i

/** Registered-mark symbol: a factual claim about a registration, unlike TM. */
const REGISTERED = /[A-Za-z0-9][®]/
// Also plain-language wording: "How long it is kept", "we do not keep messages", "the site keeps no copy", "ask us to delete".
const RETENTION = /\b(?:retain\w*|retention|kept (?:for|until)|keep (?:your|it|data)|how long (?:we keep|(?:it|data|this|they) (?:is|are) kept)|(?:do not|don't|never|will not|won't) (?:keep|store|retain)|keeps? no (?:copy|copies|data|records?)|(?:not|no longer) kept|delete your (?:data|account)|(?:ask|request) (?:us )?to delete|data deletion|deletion requests?|right to erasure)\b/i
/** A way for a US consumer to opt out of sale, sharing or targeted advertising. */
const OPT_OUT = /\bdo not sell\b|\bdo not share\b|\bopt[- ]out\b|your privacy choices|global privacy control|\bgpc\b|targeted advertising/i
const IMG_TAG = /<img\b[^>]*>/gi

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?$/i

function host(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

function markupFiles(files: ScannedFile[]): ScannedFile[] {
  return files.filter((f) => MARKUP.test(f.path))
}

function anyText(files: ScannedFile[], re: RegExp): boolean {
  return files.some((f) => re.test(f.text))
}

function anyPath(files: ScannedFile[], re: RegExp): boolean {
  return files.some((f) => re.test(f.path))
}

/** The project's own declared licence, from package.json. Null when there is no readable one. */
function declaredLicence(files: ScannedFile[]): { file: string; licence: string } | null {
  const pkg = files.find((f) => f.path === 'package.json' || f.path.endsWith('/package.json'))
  if (!pkg) return null
  try {
    const json = JSON.parse(pkg.text) as { license?: unknown; licenses?: unknown }
    const licence = typeof json.license === 'string' ? json.license : Array.isArray(json.licenses) ? json.licenses.map(String).join(' ') : ''
    return { file: pkg.path, licence }
  } catch {
    return null
  }
}

/** A licence obligation the project declares for itself. Not the same as its dependencies. */
function declaredCopyleft(files: ScannedFile[]): ComplianceFinding[] {
  const declared = declaredLicence(files)
  if (!declared) return []
  const { file, licence: license } = declared
  if (!/agpl|gpl/i.test(license)) return []
  const network = /agpl/i.test(license)
  return [{
    id: 'licensing:copyleft',
    area: 'licensing',
    severity: network ? 'high' : 'medium',
    title: network ? 'Project declares AGPL: network use triggers source disclosure' : 'Project declares GPL: distribution carries copyleft obligations',
    file,
    evidence: `"license": ${JSON.stringify(license)}`.slice(0, 160),
    risk: network
      ? 'Serving this project over a network can require offering its complete source to every user, including modifications.'
      : 'Distributing builds can require releasing the source under the same licence, which may conflict with a closed product.',
    fix: 'Confirm the intended distribution model with the owner, or relicense the project before shipping.',
    legalJudgement: true,
    sources: [network ? SRC.agpl : SRC.gpl]
  }]
}

function missingLicense(files: ScannedFile[]): ComplianceFinding[] {
  const declared = declaredLicence(files)
  if (!declared) return []
  const { file, licence: license } = declared
  if (anyPath(files, /(^|\/)LICEN[SC]E(?:\.[a-z]+)?$/i)) return []
  // UNLICENSED is an explicit "private, not for reuse": the decision this check asks for has been made.
  if (/^UNLICENSED$/i.test(license)) return []
  // A real licence chosen by the owner is that decision too; only a missing/UNLICENSED one is a finding.
  if (license) return []
  return [{
    id: 'licensing:none',
    area: 'licensing',
    severity: 'low',
    title: 'No licence declared for the project itself',
    file,
    evidence: license ? `"license": ${JSON.stringify(license)}, no LICENSE file` : 'No "license" field and no LICENSE file',
    risk: 'Without a licence nobody may legally reuse, host or redistribute the code, and dependency licences cannot be reconciled against it.',
    fix: 'Add the licence the owner intends (a LICENSE file plus the package.json field).',
    legalJudgement: true
  }]
}

/** One finding per external host per file: the same CDN on ten lines is one question. */
function externalAssets(files: ScannedFile[]): ComplianceFinding[] {
  const findings: ComplianceFinding[] = []
  for (const file of markupFiles(files)) {
    const seen = new Set<string>()
    const lines = file.text.split(/\r?\n/)
    for (let i = 0; i < lines.length; i += 1) {
      const urls: Array<{ tag: string; url: string }> = []
      for (const m of lines[i].matchAll(EXTERNAL_MEDIA)) urls.push({ tag: m[1].toLowerCase(), url: m[2] })
      for (const m of lines[i].matchAll(CSS_URL)) urls.push({ tag: 'css', url: m[1] })
      for (const { tag, url } of urls) {
        const name = host(url)
        if (!name || LOCAL_HOST.test(name) || seen.has(name)) continue
        seen.add(name)
        const embed = tag === 'iframe' && EMBED_HOST.test(`${name}${new URL(url).pathname}`)
        findings.push({
          id: `assets:external:${name}:${file.path}`,
          area: 'assets',
          severity: embed ? 'low' : 'medium',
          title: embed ? `Third-party embed from ${name}` : `Third-party media hotlinked from ${name}`,
          file: file.path,
          line: i + 1,
          evidence: `<${tag}> ${url}`.slice(0, 160),
          risk: embed
            ? 'An embed loads the provider\'s code and cookies, and its terms may require attribution or a paid plan for commercial use.'
            : 'A hotlinked image, video or font may not be licensed for reuse here, and the owner of that host can remove or replace it at any time.',
          fix: 'Confirm the licence or written permission, then self-host the asset (or keep the embed only if its terms allow this use).',
          legalJudgement: !embed
        })
      }
    }
  }
  return findings
}

function fonts(files: ScannedFile[]): ComplianceFinding[] {
  const out: ComplianceFinding[] = []
  for (const file of markupFiles(files)) {
    if (!FONT.test(file.text)) continue
    out.push({
      id: `assets:font:${file.path}`,
      area: 'assets',
      severity: 'low',
      title: 'Web font loaded from a third party or declared locally',
      file: file.path,
      evidence: 'font-face or hosted font reference found',
      risk: 'Most font licences limit web embedding by page views or forbid redistribution; a hosted font also sends visitor IPs to the provider.',
      fix: 'Record the font licence and its page-view limit, and self-host the files the licence covers.',
      legalJudgement: true
    })
  }
  return out
}

function privacyAndConsent(files: ScannedFile[]): ComplianceFinding[] {
  const out: ComplianceFinding[] = []
  const collects = files.find((f) => COLLECT.test(f.text))
  const hasPolicy = anyPath(files, /privacy|cookie|datenschutz/i) || anyText(files, PRIVACY)
  if (collects && !hasPolicy) {
    const line = collects.text.split(/\r?\n/).findIndex((l) => COLLECT.test(l)) + 1
    out.push({
      id: 'privacy:no-policy',
      area: 'privacy',
      severity: 'medium',
      title: 'Personal data collected with no privacy policy in the project',
      file: collects.path,
      line: line || undefined,
      evidence: 'Form field or sign-up wording found; no privacy policy page or text anywhere in the project',
      risk: 'Collecting names, emails, phone numbers or credentials generally requires a lawful basis, a privacy notice and a stated retention period.',
      fix: 'Add a privacy policy covering what is collected, why, where it is stored, how long it is kept and how to request deletion.',
      legalJudgement: true,
      appliesIn: ['eu', 'uk', ...US_STATES],
      sources: [SRC.gdpr, ...US_NOTICE_SOURCES]
    })
  }
  const tracking = files.find((f) => TRACKING.test(f.text))
  if (tracking && !anyText(files, CONSENT)) {
    out.push({
      id: 'consent:tracking',
      area: 'consent',
      severity: 'medium',
      title: 'Analytics or tracking loads without a consent gate',
      file: tracking.path,
      evidence: tracking.text.split(/\r?\n/).find((l) => TRACKING.test(l))?.trim().slice(0, 160) ?? 'tracking script reference found',
      risk: 'In the EU/UK and similar regimes, non-essential cookies and trackers need prior consent; loading them on page view can be a breach.',
      fix: 'Load trackers only after consent, offer a refuse option, and document what each tracker collects.',
      legalJudgement: true,
      appliesIn: ['eu', 'uk'],
      sources: [SRC.eprivacy, SRC.pecr]
    })
  }
  return out
}

/**
 * A tracker or ad pixel with no way to opt out. The US state statutes grant the right to
 * opt out of sale and targeted advertising, so a site that does either must offer it.
 */
function optOutRights(files: ScannedFile[]): ComplianceFinding[] {
  const tracking = files.find((f) => TRACKING.test(f.text))
  if (!tracking || anyText(files, OPT_OUT)) return []
  return [{
    id: 'privacy:no-opt-out',
    area: 'privacy',
    severity: 'medium',
    title: 'Advertising or analytics tracking with no opt-out of sale or targeted advertising',
    file: tracking.path,
    evidence: tracking.text.split(/\r?\n/).find((l) => TRACKING.test(l))?.trim().slice(0, 160) ?? 'tracking script reference found',
    risk: 'US state privacy statutes give residents the right to opt out of targeted advertising and the sale or sharing of their personal data; a site that tracks without offering it can be in breach.',
    fix: 'Add a "Do not sell or share my personal information" link or opt-out control, honour Global Privacy Control, and stop the tracker until a visitor has chosen.',
    legalJudgement: true,
    appliesIn: [...US_STATES],
    sources: US_OPT_OUT_SOURCES
  }]
}

/** Policy exists but never says how long data is kept, which most privacy regimes require. */
function retention(files: ScannedFile[]): ComplianceFinding[] {
  const collects = files.find((f) => COLLECT.test(f.text))
  const policy = files.find((f) => anyPath([f], /privacy|cookie|datenschutz/i) || PRIVACY.test(f.text))
  if (!collects || !policy || RETENTION.test(policy.text)) return []
  return [{
    id: 'privacy:no-retention',
    area: 'privacy',
    severity: 'low',
    title: 'Privacy policy does not state how long personal data is kept',
    file: policy.path,
    evidence: 'A privacy policy and data collection were found, but no retention or deletion wording',
    risk: 'Privacy regimes generally require a storage period, or the criteria used to set one, and a way to have data deleted.',
    fix: 'Add a retention period per data type and the process for deletion requests.',
    legalJudgement: true,
    appliesIn: ['eu', 'uk', 'us-ca'],
    sources: [SRC.gdpr, SRC.ccpa]
  }]
}

/** Registered-mark symbols in visible copy: using one for an unregistered mark is a false claim. */
function trademarks(files: ScannedFile[]): ComplianceFinding[] {
  const out: ComplianceFinding[] = []
  for (const file of markupFiles(files)) {
    const line = file.text.split(/\r?\n/).findIndex((l) => REGISTERED.test(l))
    if (line < 0) continue
    out.push({
      id: `trademark:registered:${file.path}`,
      area: 'trademark',
      severity: 'low',
      title: 'Registered trademark symbol (®) used in copy',
      file: file.path,
      line: line + 1,
      evidence: file.text.split(/\r?\n/)[line].trim().slice(0, 160),
      risk: 'A registered-mark symbol asserts a granted registration in that jurisdiction; using it for an unregistered mark, or for a mark the owner does not own, can be false advertising or trademark infringement.',
      fix: 'Confirm each mark is registered where it is sold, or use ™ and stop using marks the owner does not own.',
      legalJudgement: true
    })
  }
  return out
}

/** Images with no alt text: the accessibility obligation most audits check first. */
function accessibility(files: ScannedFile[]): ComplianceFinding[] {
  const out: ComplianceFinding[] = []
  for (const file of markupFiles(files)) {
    if (!/\.(?:html?|tsx|jsx|vue|svelte|astro)$/i.test(file.path)) continue
    const lines = file.text.split(/\r?\n/)
    let count = 0
    let first = -1
    for (let i = 0; i < lines.length; i += 1) {
      for (const tag of lines[i].match(IMG_TAG) ?? []) {
        if (/\balt\s*=/.test(tag)) continue
        count += 1
        if (first < 0) first = i
      }
    }
    if (!count) continue
    const sample = (lines[first].match(IMG_TAG) ?? ['<img>'])[0]
    out.push({
      id: `accessibility:img-alt:${file.path}`,
      area: 'accessibility',
      severity: 'low',
      title: `${count} image${count === 1 ? '' : 's'} without alt text`,
      file: file.path,
      line: first + 1,
      evidence: sample.slice(0, 160),
      risk: 'Public sector and many commercial buyers require WCAG conformance; missing alt text is a Level A failure and hides images from screen-reader users.',
      fix: 'Add descriptive alt text, or alt="" for purely decorative images.',
      legalJudgement: false,
      sources: [SRC.wcag]
    })
  }
  return out
}

function payments(files: ScannedFile[]): ComplianceFinding[] {
  const pays = files.find((f) => PAYMENT.test(f.text))
  if (!pays) return []
  if (anyText(files, TERMS) || anyPath(files, /terms|agb|refund|legal/i)) return []
  return [{
    id: 'payments:no-terms',
    area: 'payments',
    severity: 'medium',
    title: 'Payment flow with no terms, refund or cancellation text',
    file: pays.path,
    evidence: 'Payment provider or checkout call found; no terms or refund wording in the project',
    risk: 'Charging money usually requires published terms, a refund/cancellation policy, and the business identity and contact details.',
    fix: 'Publish terms of service, a refund policy and the trader identity before taking payments.',
    legalJudgement: true,
    appliesIn: ['eu', 'uk'],
    sources: [SRC.consumerRights, SRC.ukConsumer]
  }]
}

/** Visible copy that reads as a regulated claim. Only markup text nodes, never code. */
function claims(files: ScannedFile[]): ComplianceFinding[] {
  const out: ComplianceFinding[] = []
  for (const file of markupFiles(files)) {
    if (/\.css$/i.test(file.path)) continue
    const lines = file.text.split(/\r?\n/)
    for (let i = 0; i < lines.length; i += 1) {
      const nodes = [...lines[i].matchAll(/>([^<>]{3,160})</g)].map((m) => m[1])
      // Plain JSX text on its own line, e.g. "Guaranteed results in 30 days"
      if (!nodes.length && /\.(?:tsx|jsx)$/i.test(file.path)) {
        const plain = lines[i].trim()
        if (plain && !/[<>{}=;()[\]]/.test(plain) && /^[A-Z]/.test(plain) && plain.length >= 8) nodes.push(plain)
      }
      const hit = nodes.find((n) => CLAIM.test(n))
      if (!hit) continue
      out.push({
        id: `claims:absolute:${file.path}:${i + 1}`,
        area: 'claims',
        severity: 'low',
        title: 'Absolute marketing claim in visible copy',
        file: file.path,
        line: i + 1,
        evidence: hit.trim().slice(0, 160),
        risk: 'Outcome, safety or superiority claims can be regulated advertising; several regimes require substantiation or forbid them outright.',
        fix: 'Reword as a substantiated, specific statement, or keep evidence the owner can show on request.',
        legalJudgement: true
      })
    }
  }
  return out
}

/** Every check, over a set of already-read files. Pure: no filesystem access. */
export function scanCompliance(files: ScannedFile[]): ComplianceFinding[] {
  return [
    ...declaredCopyleft(files),
    ...missingLicense(files),
    ...privacyAndConsent(files),
    ...optOutRights(files),
    ...retention(files),
    ...payments(files),
    ...externalAssets(files),
    ...fonts(files),
    ...claims(files),
    ...trademarks(files),
    ...accessibility(files)
  ]
}

export const summarizeCompliance = summarize

/**
 * Splits screened findings by the owner's stated jurisdiction. Nothing is decided:
 * a finding whose rule only applies elsewhere is kept and labelled, never dropped.
 * An unset jurisdiction (null) or 'other' filters nothing.
 */
export function splitByJurisdiction(findings: ComplianceFinding[], jurisdiction: Jurisdiction | null | undefined): {
  findings: ComplianceFinding[]
  notApplicable: ComplianceFinding[]
} {
  if (!jurisdiction || jurisdiction === 'other') return { findings: [...findings], notApplicable: [] }
  const applies: ComplianceFinding[] = []
  const notApplicable: ComplianceFinding[] = []
  for (const finding of findings) {
    if (!finding.appliesIn || finding.appliesIn.includes(jurisdiction)) applies.push(finding)
    else notApplicable.push(finding)
  }
  return { findings: applies, notApplicable }
}

/** A place name for copy, without the "elsewhere" label the picker uses. */
export function jurisdictionLabel(id: Jurisdiction | null | undefined): string {
  const found = JURISDICTIONS.find((j) => j.id === id)
  return found && id !== 'other' ? found.label : ''
}

export function buildComplianceReport(root: string, files: ScannedFile[], truncated: boolean, jurisdiction: Jurisdiction | null = null, extra: ComplianceFinding[] = []): ComplianceReport {
  const screened = [...scanCompliance(files), ...extra]
  const split = splitByJurisdiction(screened, jurisdiction)
  const place = jurisdictionLabel(jurisdiction)
  return {
    generatedAt: Date.now(),
    root,
    files: files.length,
    truncated,
    jurisdiction: jurisdiction ?? null,
    summary: summarizeCompliance(split.findings),
    findings: split.findings,
    notApplicable: split.notApplicable,
    areasChecked: [...COMPLIANCE_AREAS],
    limits: [
      ...COMPLIANCE_LIMITS,
      ...(place
        ? split.notApplicable.length
          ? [`${split.notApplicable.length} further finding(s) were screened out as not applicable where you operate (${place}); they are still listed under that heading, not deleted.`]
          : [`No finding fell outside the rules of ${place}. Rules of other regimes were not screened for.`]
        : ['No jurisdiction is recorded for this project, so findings for every regime are shown. Set one in the project settings to separate the rules that do not apply to you.']),
      ...(truncated ? [`File cap reached: the report covers only the first ${files.length} files.`] : [])
    ]
  }
}

/** Compact text for a reviewer prompt. Text only, no secrets, plus the disclaimer. */
export function complianceDigest(report: ComplianceReport): string {
  const top = bySeverity(report.findings).slice(0, 12)
  const place = jurisdictionLabel(report.jurisdiction)
  return [
    `Read-only compliance screen: ${report.summary.total} item(s) (${report.summary.high} high, ${report.summary.medium} medium, ${report.summary.low} low) across ${report.files} files${place ? `, for ${place}` : ''}.`,
    ...top.map((f) => `- [${f.severity}] ${f.area} ${f.file ?? ''}${f.line ? `:${f.line}` : ''} ${f.title}${f.legalJudgement ? ' (needs the owner or a lawyer)' : ''}${f.sources?.length ? ` [${f.sources.map((s) => s.name).join('; ')}]` : ''}`),
    ...(report.notApplicable.length && place
      ? [`${report.notApplicable.length} further item(s) belong to regimes that do not apply in ${place} and are not counted above.`]
      : []),
    ...report.limits
  ].join('\n')
}
