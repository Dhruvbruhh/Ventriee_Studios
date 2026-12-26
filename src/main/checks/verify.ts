/**
 * Independent verification when a run ends: security, accessibility, performance,
 * code quality and functional tests, checked by tools instead of by the agents
 * that wrote the code. Deterministic and token-free. Writes docs/ventriee/verification.md.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { npm } from '../core/exec'
import { squeezeOutput } from '../orchestration/squeeze'
import { collectFiles, scanProject } from './securityScan'
import type { ScannedFile } from '../../shared/security'
import { designIssues, readDesignSystem } from './designGate'
import { visualQa, type VisualQaBrowser } from './visualQa'

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'skipped'
export interface Check {
  area: 'security' | 'accessibility' | 'performance' | 'launch' | 'design' | 'quality' | 'functional' | 'browser'
  status: CheckStatus
  summary: string
  issues: string[]
}

export const VERIFICATION_PATH = 'docs/ventriee/verification.md'
const MARKUP = /\.(html?|jsx|tsx|vue|svelte|astro)$/i
const MAX_ISSUES = 15

const status = (issues: string[], failOn = 1): CheckStatus => (issues.length >= failOn ? 'fail' : issues.length ? 'warn' : 'pass')

/**
 * Whole tags by name with where they start. A plain /<input[^>]*>/ stops at the arrow in
 * onChange={(e) => ...} and then reports the label that follows as missing.
 */
function tags(file: ScannedFile, name: string): Array<{ tag: string; at: number }> {
  const out: Array<{ tag: string; at: number }> = []
  // In a component file <Input> is somebody's component, not the <input> element.
  for (const m of file.text.matchAll(new RegExp(`<(?:${name})\\b`, /\.html?$/i.test(file.path) ? 'gi' : 'g'))) {
    let depth = 0
    let quote = ''
    let end = m.index + m[0].length
    for (; end < file.text.length; end++) {
      const c = file.text[end]!
      if (quote) { if (c === quote) quote = '' } else if (c === '"' || c === "'" || c === '`') quote = c
      else if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth <= 0) break
    }
    out.push({ tag: file.text.slice(m.index, end + 1), at: m.index })
  }
  return out
}

/** Static WCAG basics that need no browser: alt text, page language, title, labelled controls. */
export function accessibilityCheck(files: ScannedFile[]): Check {
  const issues: string[] = []
  const markup = files.filter((f) => MARKUP.test(f.path))
  for (const f of markup) {
    // {...props}: what it is called with cannot be read here, so nothing is claimed about it.
    for (const { tag } of tags(f, 'img')) if (!/\balt\b/i.test(tag) && !tag.includes('{...')) issues.push(`${f.path}: <img> without alt`)
    for (const { tag, at } of tags(f, 'input|select|textarea')) {
      if (tag.includes('{...') || /type\s*=\s*["'](hidden|submit|button|reset|image)["']/i.test(tag)) continue
      const id = /\bid\s*=\s*["'{]\s*([^"'}]+?)\s*["'}]/i.exec(tag)?.[1]
      const before = f.text.slice(0, at)
      const inLabel = /<label\b(?:(?!<\/label)[\s\S])*$/i.test(before.slice(-3000))
      const labelled = inLabel || /aria-label(ledby)?\s*=|\btitle\s*=/i.test(tag) || (id && new RegExp(`(for|htmlFor)\\s*=\\s*["'{]\\s*${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*["'}]`).test(f.text))
      if (!labelled) issues.push(`${f.path}: form control without a label${id ? ` (#${id})` : ''}`)
    }
    if (/\.html?$/i.test(f.path) && /<html\b/i.test(f.text)) {
      if (!/<html\b[^>]*\blang\s*=/i.test(f.text)) issues.push(`${f.path}: <html> without lang`)
      if (!/<title>[^<]+<\/title>/i.test(f.text)) issues.push(`${f.path}: missing <title>`)
    }
  }
  if (!markup.length) return { area: 'accessibility', status: 'skipped', summary: 'No markup files found', issues: [] }
  return { area: 'accessibility', status: status(issues, 5), summary: `${markup.length} markup files, ${issues.length} issues`, issues: issues.slice(0, MAX_ISSUES) }
}

/** Heavy assets and render-blocking scripts: the usual causes of slow first load. */
export function performanceCheck(files: ScannedFile[], assets: Array<{ path: string; bytes: number }>): Check {
  const issues: string[] = []
  for (const a of assets) {
    if (/\.(png|jpe?g|gif|webp|avif)$/i.test(a.path) && a.bytes > 500_000) issues.push(`${a.path}: image is ${Math.round(a.bytes / 1000)} KB (aim under 500 KB, use WebP/AVIF)`)
  }
  for (const f of files) {
    if (!/\.html?$/i.test(f.path)) continue
    const head = /<head\b[\s\S]*?<\/head>/i.exec(f.text)?.[0] ?? ''
    for (const s of head.match(/<script\b[^>]*\bsrc\s*=[^>]*>/gi) ?? []) {
      if (!/\b(defer|async)\b|type\s*=\s*["']module["']/i.test(s)) issues.push(`${f.path}: render-blocking <script> in <head> (add defer)`)
    }
    for (const img of f.text.match(/<img\b[^>]*>/gi) ?? []) {
      if (!/\b(width|height)\s*=/i.test(img)) { issues.push(`${f.path}: <img> without width/height (layout shift)`); break }
    }
  }
  return { area: 'performance', status: status(issues, 6), summary: `${issues.length} issues`, issues: issues.slice(0, MAX_ISSUES) }
}

type Pkg = { scripts?: Record<string, string> }
const readPkg = (root: string): Pkg | null => {
  try { return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as Pkg } catch { return null }
}
const realScript = (pkg: Pkg | null, name: string) => {
  const s = pkg?.scripts?.[name]
  return s && !/no test specified/i.test(s) ? s : ''
}

/** Lint and typecheck when the project defines them; a project with neither gets a warning. */
export async function qualityCheck(root: string): Promise<Check> {
  const pkg = readPkg(root)
  if (!pkg) return { area: 'quality', status: 'skipped', summary: 'No package.json (no lint or typecheck to run)', issues: [] }
  const issues: string[] = []
  const ran: string[] = []
  for (const name of ['lint', 'typecheck']) {
    if (!realScript(pkg, name)) continue
    ran.push(name)
    const r = await npm(['run', name, '--silent'], root, 180_000)
    if (!r.ok) issues.push(`npm run ${name} failed: ${squeezeOutput(r.out, 400)}`)
  }
  if (!ran.length) return { area: 'quality', status: 'warn', summary: 'No lint or typecheck script defined', issues: ['Add "lint" and "typecheck" scripts so quality is checked on every run'] }
  return { area: 'quality', status: issues.length ? 'fail' : 'pass', summary: `Ran ${ran.join(', ')}`, issues }
}

/** The project's own test suite: the functional proof that the build works. */
export async function functionalCheck(root: string): Promise<Check> {
  const pkg = readPkg(root)
  if (!realScript(pkg, 'test')) return { area: 'functional', status: pkg ? 'warn' : 'skipped', summary: pkg ? 'No test script defined' : 'No package.json', issues: [] }
  const r = await npm(['test', '--silent'], root, 300_000)
  return { area: 'functional', status: r.ok ? 'pass' : 'fail', summary: r.ok ? 'npm test passed' : 'npm test failed', issues: r.ok ? [] : [r.out.split('\n').slice(-5).join(' ').slice(0, 400)] }
}

export async function securityCheck(root: string): Promise<Check> {
  const report = await scanProject(root)
  const s = report.summary
  const issues = report.findings.filter((f) => f.severity === 'critical' || f.severity === 'high').map((f) => `${f.severity}: ${f.title}${f.file ? ` (${f.file}${f.line ? `:${f.line}` : ''})` : ''}`)
  return { area: 'security', status: s.critical ? 'fail' : s.high ? 'warn' : 'pass', summary: `${s.critical} critical, ${s.high} high, ${s.medium} medium, ${s.low} low`, issues: issues.slice(0, MAX_ISSUES) }
}

const DEFAULT_TITLE = /<title>\s*(vite \+ \w+|react app|create next app|document|untitled)\s*<\/title>|title:\s*["'](create next app|vite app)["']/i
const NOT_FOUND = /(^|\/)(404\.(html?|astro|vue|svelte|[jt]sx?)|not-found\.[jt]sx?|\+error\.svelte)$/i

/** The basics a real site ships (the "stop looking vibe-coded" list). Heuristic, so it warns and never fails. */
export function launchCheck(files: ScannedFile[], hasFile: (rel: string) => boolean, builtMaps: string[]): Check {
  const markup = files.filter((f) => MARKUP.test(f.path))
  if (!markup.length) return { area: 'launch', status: 'skipped', summary: 'No web pages found', issues: [] }
  const all = files.map((f) => f.text).join('\n')
  /** Where frameworks serve such a file from; Next.js projects often keep app/ under src/. */
  const shipped = (name: string) => ['', 'public/', 'static/', 'app/', 'src/app/'].some((dir) => hasFile(dir + name))
  const issues: string[] = []
  if (!/<meta[^>]+name\s*=\s*["']description["']|description\s*:\s*["'`]/i.test(all)) issues.push('No meta description')
  if (!/og:title|openGraph\s*:/i.test(all)) issues.push('No Open Graph tags (link previews will be blank)')
  if (!/rel\s*=\s*["'](shortcut )?icon["']|icons\s*:/i.test(all) && !['favicon.ico', 'favicon.svg', 'favicon.png', 'icon.png', 'icon.svg', 'icon.tsx'].some(shipped)) issues.push('No favicon')
  if (DEFAULT_TITLE.test(all)) issues.push('Page title is still the framework default')
  if (!files.some((f) => NOT_FOUND.test(f.path))) issues.push('No custom 404 page')
  if (/lorem ipsum/i.test(all)) issues.push('Placeholder lorem ipsum text left in')
  for (const f of markup.filter((x) => /\.html?$/i.test(x.path))) {
    const h1 = (f.text.match(/<h1\b/gi) ?? []).length
    if (h1 !== 1 && /<body\b/i.test(f.text)) issues.push(`${f.path}: ${h1} <h1> elements (use exactly one)`)
  }
  if (!['robots.txt', 'robots.ts', 'robots.js'].some(shipped)) issues.push('No robots.txt')
  if (!['sitemap.xml', 'sitemap.ts', 'sitemap.js'].some(shipped)) issues.push('No sitemap.xml')
  if (builtMaps.length) issues.push(`Source maps in the build output (${builtMaps.slice(0, 3).join(', ')}): remove them from production`)
  return { area: 'launch', status: issues.length ? 'warn' : 'pass', summary: `${issues.length} launch basics missing`, issues: issues.slice(0, MAX_ISSUES) }
}

/** .map files in the usual build folders (the scanner skips those folders and .map files). */
function builtSourceMaps(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string, depth: number) => {
    if (depth > 4 || out.length >= 5) return
    let entries: string[] = []
    try { entries = readdirSync(dir) } catch { return }
    for (const e of entries) {
      const p = join(dir, e)
      if (e.endsWith('.js.map') || e.endsWith('.css.map')) out.push(relative(root, p).replace(/\\/g, '/'))
      else if (!e.includes('.') || e === '_next') { try { if (statSync(p).isDirectory()) walk(p, depth + 1) } catch { /* unreadable */ } }
    }
  }
  for (const d of ['dist', 'build', 'out']) if (existsSync(join(root, d))) walk(join(root, d), 0)
  return out
}

export function verificationMarkdown(checks: Check[]): string {
  const rows = checks.map((c) => `| ${c.area} | ${c.status} | ${c.summary} |`).join('\n')
  const details = checks.filter((c) => c.issues.length).map((c) => `## ${c.area}\n${c.issues.map((i) => `- ${i}`).join('\n')}`).join('\n\n')
  return `# Verification\n\nIndependent checks run by tools after the build, not by the agents that wrote the code.\n\n| Area | Status | Summary |\n|---|---|---|\n${rows}\n${details ? `\n${details}\n` : ''}`
}

/** One line for the owner's outcome report. */
export function verificationLine(checks: Check[]): string {
  return `Verification: ${checks.map((c) => `${c.area} ${c.status}`).join(', ')} (details in ${VERIFICATION_PATH})`
}

/** Run every check; one failing check never stops the others. */
/** The running app in the (headless) browser: phone, tablet and desktop renders, sideways scroll, console errors. */
export async function browserCheck(browser: VisualQaBrowser, previewUrl: string): Promise<Check> {
  const r = await visualQa(browser, previewUrl, '')
  if (!r.ran) return { area: 'browser', status: 'skipped', summary: r.summary, issues: [] }
  return { area: 'browser', status: r.ok ? 'pass' : 'fail', summary: r.summary, issues: r.problems.slice(0, MAX_ISSUES) }
}

/** Images the pages use. collectFiles skips binaries, so they are found through the markup. */
export function imageAssets(root: string, files: ScannedFile[]): Array<{ path: string; bytes: number }> {
  const assets: Array<{ path: string; bytes: number }> = []
  for (const f of files.filter((x) => MARKUP.test(x.path))) {
    for (const m of f.text.matchAll(/\bsrc\s*=\s*["']([^"':]+\.(?:png|jpe?g|gif|webp|avif))["']/gi)) {
      // "/hero.jpg" is served from public/ in most frameworks, and from the root in a plain site.
      const at = (m[1]!.startsWith('/') ? [join(root, 'public', m[1]!), join(root, m[1]!)] : [join(dirname(join(root, f.path)), m[1]!)]).find((p) => existsSync(p))
      if (at && !assets.some((a) => a.path === relative(root, at))) assets.push({ path: relative(root, at), bytes: statSync(at).size })
    }
  }
  return assets
}

/** Whether the result may go online, from the checks that ran. A check that did not run is named, never counted as a pass. */
export function readiness(checks: Check[]): { ready: boolean; line: string } {
  const blocking = checks.filter((c) => c.status === 'fail')
  if (blocking.length) return { ready: false, line: `Not ready to go online: ${blocking.map((c) => `${c.area} (${(c.issues[0] ?? c.summary).slice(0, 160)})`).join('; ')}.` }
  const untested = checks.filter((c) => (c.area === 'functional' && c.status !== 'pass') || (c.area !== 'functional' && c.status === 'skipped')).map((c) => c.area)
  return { ready: true, line: `Nothing the automatic checks look at stops this from going online.${untested.length ? ` Not checked: ${untested.join(', ')}.` : ''}` }
}

export async function verifyProject(root: string, live: { browser?: VisualQaBrowser; previewUrl?: string | null } = {}): Promise<Check[]> {
  const { files } = collectFiles(root)
  const assets = imageAssets(root, files)
  const safe = async (area: Check['area'], run: () => Promise<Check> | Check): Promise<Check> => {
    try { return await run() } catch (error) { return { area, status: 'skipped', summary: `Check failed to run: ${(error as Error).message}`, issues: [] } }
  }
  const design = readDesignSystem(root)
  const checks = [
    await safe('security', () => securityCheck(root)),
    await safe('accessibility', () => accessibilityCheck(files)),
    await safe('performance', () => performanceCheck(files, assets)),
    await safe('launch', () => launchCheck(files, (rel) => existsSync(join(root, rel)), builtSourceMaps(root))),
    ...(design ? [await safe('design', () => {
      const issues = designIssues(design, files)
      return { area: 'design', status: issues.length ? 'warn' : 'pass', summary: `${issues.length} departures from the design system`, issues }
    })] : []),
    await safe('quality', () => qualityCheck(root)),
    await safe('functional', () => functionalCheck(root)),
    ...(live.browser && live.previewUrl ? [await safe('browser', () => browserCheck(live.browser!, live.previewUrl!))] : [])
  ]
  const out = join(root, VERIFICATION_PATH)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, verificationMarkdown(checks))
  return checks
}
