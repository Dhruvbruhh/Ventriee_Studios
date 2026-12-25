/**
 * skills.sh integration: search with the official CLI, vet each result, and install
 * only what the owner approves. Install never runs the CLI's `add` (that would link
 * into every agent folder and run its own steps); it shallow-clones the exact GitHub
 * repo, copies the one skill folder, passes it through the existing static security
 * scan, and records where it came from. Skill scripts and hooks are never executed.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execCapture } from '../core/exec'
import type { SkillService } from './skills'
import type { SkillScanReport } from './skillsec'
import type { SkillCandidate, SkillProvenance, VettedCandidate } from '../../shared/types'
import { SKILL_SOURCES, trustedFor, trustedSkill } from '../../shared/trustedSkills'

export type { SkillCandidate, SkillProvenance, VettedCandidate }

/** Pinned so a new CLI release cannot change what runs on the owner's machine. */
export const SKILLS_CLI = 'skills@1.11.0'

/** Owners whose skills come from the vendor of the technology itself. */
const TRUSTED_OWNERS = new Set([
  'vercel-labs', 'vercel', 'anthropics', 'cloudflare', 'clerk', 'auth0', 'stripe', 'supabase', 'microsoft', 'google',
  'googleapis', 'expo', 'prisma', 'neondatabase', 'better-auth', 'sentry', 'getsentry', 'mongodb', 'redis', 'firebase',
  'shopify', 'openai', 'langchain-ai', 'tauri-apps', 'electron', 'flutter', 'aws', 'awslabs', 'hashicorp', 'playwright', 'greensock'
])
const MIN_INSTALLS = 200
/** Curated catalogs: no install counts, but each skill is reviewed and labelled; still scanned on install. */
const CURATED_OWNERS = new Set(['sickn33', 'obra'])
/**
 * Every catalog label is allowed; the install scan is the filter (key theft, data sent out,
 * remote code). The label only orders results and is shown to the owner before install.
 * "critical" means the skill touches real data, writes or runs commands, which real work needs.
 */
const RISK_ORDER: Record<string, number> = { safe: 0, none: 0, unknown: 1, critical: 2, offensive: 3 }
const RISK_NOTE: Record<string, string> = {
  critical: 'Catalog label "critical": works with real data, writes files or runs commands. Scanned on install.',
  offensive: 'Catalog label "offensive": a security testing tool. Use it only on systems you own or may test.',
  unknown: 'Catalog has not labelled this skill. Scanned on install.'
}

/** Agentic Awesome Skills (MIT code, CC BY 4.0 text): 3,899 skills, each labelled with a risk level. */
export const CATALOG_INDEX = 'https://raw.githubusercontent.com/sickn33/agentic-awesome-skills/main/skills_index.json'
const CATALOG = { owner: 'sickn33', repo: 'agentic-awesome-skills' }
const CATALOG_PATH = /^skills\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
/** Any plain folder inside a repository: no "..", no leading "-" that git could read as an option. */
const REPO_PATH = /^(?!-)(?!.*(^|\/)\.\.?(\/|$))[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/
const SOURCE_REPOS = new Set(SKILL_SOURCES)

const parseCount = (raw: string): number => {
  const m = /^([\d.]+)\s*([KkMm]?)$/.exec(raw.trim())
  if (!m) return 0
  const n = Number(m[1])
  return Math.round(m[2].toLowerCase() === 'm' ? n * 1_000_000 : m[2].toLowerCase() === 'k' ? n * 1000 : n)
}

/** Parse `skills find` output: "owner/repo@skill 12.3K installs" lines with a url line below. */
export function parseFindOutput(text: string, query = ''): SkillCandidate[] {
  const plain = text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')
  const out: SkillCandidate[] = []
  const lines = plain.split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^\s*([^\s/@]+)\/([^\s/@]+)@([^\s]+)\s+([\d.]+[KkMm]?)\s+installs?/.exec(lines[i])
    // Look-alike hosts (owner with no repo, e.g. "something.surge.sh@skill") never match this form.
    if (!m) continue
    const url = /https:\/\/skills\.sh\/\S+/.exec(lines[i + 1] ?? '')?.[0] ?? `https://skills.sh/${m[1]}/${m[2]}/${m[3]}`
    out.push({ ref: `${m[1]}/${m[2]}@${m[3]}`, owner: m[1], repo: m[2], skill: m[3], installs: parseCount(m[4]), url, query })
  }
  return out
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

/** Rule-based vetting before anything is downloaded. */
export function vetCandidate(c: SkillCandidate): VettedCandidate {
  const notes: string[] = []
  let ok = true
  if (![c.owner, c.repo, c.skill].every((p) => SAFE_NAME.test(p)) || c.owner.includes('.')) {
    ok = false
    notes.push('Not a plain GitHub owner/repo; rejected')
  }
  const known = trustedSkill(c.ref)
  const source = SOURCE_REPOS.has(`${c.owner}/${c.repo}`)
  const trusted = TRUSTED_OWNERS.has(c.owner.toLowerCase())
  const curated = CURATED_OWNERS.has(c.owner.toLowerCase()) || source
  if (known) notes.push(`Checked by Ventriee: ${known.about}`)
  if (trusted) notes.push('Published by the technology vendor')
  if (curated) notes.push(c.risk && RISK_NOTE[c.risk] ? RISK_NOTE[c.risk] : 'From a curated catalog; scanned again on install')
  if (c.path !== undefined && !(source ? REPO_PATH : CATALOG_PATH).test(c.path)) {
    ok = false
    notes.push('Skill path is not a plain folder in its repository; rejected')
  }
  if (c.installs < MIN_INSTALLS && !trusted && !curated) {
    ok = false
    notes.push(`Only ${c.installs} installs; below the ${MIN_INSTALLS} floor`)
  }
  // A vendor's unrelated skill (e.g. a cloud console skill for an "ai sdk" search) must not outrank a matching one.
  const words = c.query.split(' ').filter((w) => w.length >= 3)
  const relevant = !words.length || words.some((w) => c.skill.toLowerCase().includes(w))
  if (!relevant) notes.push(`Name does not mention "${c.query}"`)
  const score = (known ? 4000 : 0) + (relevant ? 2000 : 0) + (trusted ? 1000 : 0) + Math.log10(Math.max(1, c.installs)) * 100
  return { ...c, ok, score: Math.round(score), notes }
}

/** Queries may reach a shell on Windows (`cmd /c npx`), so only plain words pass. */
export function safeQuery(q: string): string {
  return q.toLowerCase().replace(/[^a-z0-9 .+-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
}

type Exec = (cmd: string, args: string[], cwd?: string, timeout?: number) => Promise<{ ok: boolean; out: string }>

export async function searchSkills(query: string, exec: Exec = execCapture): Promise<SkillCandidate[]> {
  const q = safeQuery(query)
  if (!q) return []
  const args = ['-y', SKILLS_CLI, 'find', ...q.split(' ')]
  const res = process.platform === 'win32' ? await exec('cmd', ['/c', 'npx', ...args], tmpdir(), 90_000) : await exec('npx', args, tmpdir(), 90_000)
  if (!res.ok && !/installs/.test(res.out)) throw new Error(`skills find failed: ${res.out.slice(0, 300)}`)
  return parseFindOutput(res.out, q)
}

/** Run several searches (bounded concurrency 3), dedupe, vet, best first per query. */
export async function discoverSkills(queries: string[], exec: Exec = execCapture, perQuery = 3): Promise<{ candidates: VettedCandidate[]; errors: string[] }> {
  const errors: string[] = []
  const results: SkillCandidate[][] = []
  for (let i = 0; i < queries.length; i += 3) {
    const batch = await Promise.all(
      queries.slice(i, i + 3).map((q) => searchSkills(q, exec).catch((e: Error) => { errors.push(`${q}: ${e.message}`); return [] }))
    )
    results.push(...batch)
  }
  const seen = new Set<string>()
  const candidates: VettedCandidate[] = []
  for (const list of results) {
    const vetted = list.map(vetCandidate).sort((a, b) => b.score - a.score)
    for (const v of [...vetted.filter((x) => x.ok).slice(0, perQuery), ...vetted.filter((x) => !x.ok).slice(0, 1)]) {
      if (seen.has(v.ref)) continue
      seen.add(v.ref)
      candidates.push(v)
    }
  }
  return { candidates, errors }
}

/** Find the folder holding SKILL.md for `skill` inside a cloned repo (max depth 4). */
export function findSkillDir(root: string, skill: string): string | null {
  const want = skill.toLowerCase()
  const stack: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }]
  let byName: string | null = null
  while (stack.length) {
    const { dir, depth } = stack.pop()!
    const file = join(dir, 'SKILL.md')
    if (existsSync(file)) {
      const folder = dir.split(/[\\/]/).pop()!.toLowerCase()
      if (folder === want) return dir
      const name = /^---\r?\n[\s\S]*?\bname:\s*["']?([^\r\n"']+)/.exec(readFileSync(file, 'utf8'))?.[1]?.trim().toLowerCase()
      if (name === want) byName = dir
    }
    if (depth >= 4) continue
    for (const entry of readdirSync(dir)) {
      if (entry === '.git' || entry === 'node_modules') continue
      const sub = join(dir, entry)
      if (statSync(sub).isDirectory()) stack.push({ dir: sub, depth: depth + 1 })
    }
  }
  return byName
}

/**
 * Fetch one folder of a repository (or all of it), at an exact commit or branch when `at` is given.
 * Only that folder's files are downloaded. Returns the folder, or why it could not be fetched.
 */
export async function fetchSkillFolder(source: string, repo: string, path: string | undefined, at: string | undefined, exec: Exec = execCapture): Promise<{ dir: string; error?: string }> {
  const cwd = join(repo, '..')
  const partial = path ? ['--filter=blob:none', '--sparse'] : []
  const cloned = await exec('git', ['clone', '--depth', '1', ...partial, '--no-tags', '--', source, repo], cwd, 120_000)
  if (!cloned.ok) return { dir: repo, error: `git clone failed: ${cloned.out.slice(0, 200)}` }
  if (path) {
    const sparse = await exec('git', ['sparse-checkout', 'set', '--no-cone', path, '/LICENSE*'], repo, 120_000)
    if (!sparse.ok) return { dir: repo, error: `git sparse-checkout failed: ${sparse.out.slice(0, 200)}` }
  }
  if (at) {
    for (const args of [['fetch', '--depth', '1', ...(path ? ['--filter=blob:none'] : []), '--no-tags', 'origin', at], ['checkout', '--quiet', '--detach', 'FETCH_HEAD']]) {
      const r = await exec('git', args, repo, 120_000)
      if (!r.ok) return { dir: repo, error: `git ${args[0]} failed: ${r.out.slice(0, 200)}` }
    }
  }
  return { dir: path ? join(repo, path) : repo }
}

/**
 * Install one vetted skill: clone, locate, scan via SkillService, copy into the
 * project's `.agents/skills/<skill>` (read by OpenCode and the skills CLI), record provenance.
 */
export async function installSkill(
  c: Pick<SkillCandidate, 'owner' | 'repo' | 'skill' | 'ref' | 'path'>,
  skills: SkillService,
  projectPath: string | null,
  exec: Exec = execCapture
): Promise<{ skillId: string | null; provenance: SkillProvenance | null; report: SkillScanReport; removed: boolean; error?: string }> {
  // A skill on the built-in list always comes from the folder and commit that were checked.
  const known = trustedSkill(c.ref)
  const path = known?.path ?? c.path
  const vet = vetCandidate({ ...c, path, installs: Number.MAX_SAFE_INTEGER, url: '', query: '' })
  const empty: SkillScanReport = { score: 0, severity: 'LOW', recommendation: 'SAFE', executable: false, findings: [] }
  if (!vet.ok) return { skillId: null, provenance: null, report: empty, removed: false, error: vet.notes.join('; ') }
  const tmp = mkdtempSync(join(tmpdir(), 'ventriee-skill-'))
  try {
    const source = `https://github.com/${c.owner}/${c.repo}`
    const repo = join(tmp, 'repo')
    const got = await fetchSkillFolder(source, repo, path, known?.commit, exec)
    if (got.error) return { skillId: null, provenance: null, report: empty, removed: false, error: got.error }
    const commit = (await exec('git', ['rev-parse', 'HEAD'], repo)).out.trim().slice(0, 40)
    if (known && commit !== known.commit) return { skillId: null, provenance: null, report: empty, removed: false, error: 'Got a different version from the one that was checked' }
    const dir = path && existsSync(join(got.dir, 'SKILL.md')) ? got.dir : findSkillDir(repo, c.skill)
    if (!dir) return { skillId: null, provenance: null, report: empty, removed: false, error: `No SKILL.md for ${c.skill} in ${source}` }
    const staged = join(tmp, c.skill)
    cpSync(dir, staged, { recursive: true })
    const result = skills.installFrom(staged)
    if (!result.skill) return { skillId: null, provenance: null, report: result.report, removed: result.removed, error: result.removed ? 'Security scan said DO NOT INSTALL' : 'Not a skill' }
    const license = [dir, repo].flatMap((d) => ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map((f) => join(d, f))).find(existsSync)
    let projectCopy: string | null = null
    if (projectPath && existsSync(projectPath)) {
      projectCopy = join(projectPath, '.agents', 'skills', result.skill.id)
      mkdirSync(join(projectPath, '.agents', 'skills'), { recursive: true })
      if (!existsSync(projectCopy)) cpSync(result.skill.path, projectCopy, { recursive: true })
    }
    const provenance: SkillProvenance = {
      ref: c.ref,
      source,
      commit,
      license: license ? readFileSync(license, 'utf8').split(/\r?\n/).find((l) => l.trim())?.trim().slice(0, 80) ?? 'present' : known?.licence ?? 'none found',
      installedAt: Date.now(),
      scan: result.report.recommendation,
      executable: result.report.executable,
      projectPath: projectCopy
    }
    return { skillId: result.skill.id, provenance, report: result.report, removed: false }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

interface CatalogItem { id?: unknown; path?: unknown; name?: unknown; description?: unknown; category?: unknown; risk?: unknown; license?: unknown }

/**
 * Best catalog skills per query from the Agentic Awesome Skills index. Any risk label, but
 * only skills that carry a licence; ranked by words in name, category and description, then
 * lower risk first. The description is the catalog's text: shown, never followed.
 */
export function parseCatalogIndex(json: unknown, queries: string[], perQuery = 2): SkillCandidate[] {
  if (!Array.isArray(json)) return []
  const items = (json as CatalogItem[]).filter((x) =>
    typeof x?.id === 'string' && typeof x.path === 'string' && CATALOG_PATH.test(x.path) && SAFE_NAME.test(x.id) && typeof x.license === 'string' && x.license)
  const out: SkillCandidate[] = []
  const seen = new Set<string>()
  for (const query of queries) {
    const words = safeQuery(query).split(' ').filter((w) => w.length >= 3)
    if (!words.length) continue
    const ranked = items
      .map((x) => {
        const name = ` ${String(x.name ?? x.id).toLowerCase().replace(/[^a-z0-9]+/g, ' ')}`
        const text = ` ${String(x.category ?? '')} ${String(x.description ?? '')}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ')
        // From the start of a word, so "form" does not match "platform" nor "act" "react".
        return { x, score: words.reduce((n, w) => n + (name.includes(` ${w}`) ? 3 : 0) + (text.includes(` ${w}`) ? 1 : 0), 0), risk: RISK_ORDER[String(x.risk)] ?? 1 }
      })
      .filter((r) => r.score >= Math.max(2, words.length))
      // Better match first; between equal matches, the lower-risk label.
      .sort((a, b) => b.score - a.score || a.risk - b.risk)
    for (const { x } of ranked.slice(0, perQuery)) {
      const id = x.id as string
      if (seen.has(id)) continue
      seen.add(id)
      out.push({ ref: `${CATALOG.owner}/${CATALOG.repo}@${id}`, owner: CATALOG.owner, repo: CATALOG.repo, skill: id, installs: 0, url: `https://github.com/${CATALOG.owner}/${CATALOG.repo}/tree/main/${x.path as string}`, query: safeQuery(query), path: x.path as string, risk: typeof x.risk === 'string' ? x.risk : 'unknown' })
    }
  }
  return out
}

let catalogCache: { at: number; json: unknown } | null = null

/** Fetch the catalog index (about 4 MB), cached in memory for a day. Never throws: failures return []. */
export async function searchCatalog(queries: string[], fetcher: typeof fetch = fetch, now = Date.now()): Promise<VettedCandidate[]> {
  try {
    if (!catalogCache || now - catalogCache.at > 86_400_000) {
      const res = await fetcher(CATALOG_INDEX, { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) return []
      catalogCache = { at: now, json: await res.json() }
    }
    return parseCatalogIndex(catalogCache.json, queries).map(vetCandidate).filter((c) => c.ok)
  } catch {
    return []
  }
}

/** Skills on the built-in list that the brief or one of the searches calls for. */
export function knownCandidates(text: string, queries: string[]): VettedCandidate[] {
  return trustedFor(`${text}\n${queries.join('\n')}`, 12).map((s) => vetCandidate({
    ref: s.ref, owner: s.owner, repo: s.repo, skill: s.skill, installs: 0, url: s.url, path: s.path,
    query: queries.find((q) => s.needs.test(q)) ?? ''
  }))
}

/** Folders that hold a repository's own examples and copies for other tools, not its skills. */
const NOT_A_SKILL = /(^|\/)(tests?|fixtures|evals?|examples|vendor|template)(\/|$)|^\./
const treeCache = new Map<string, { at: number; paths: string[] }>()

/** Every skill folder in one trusted repository, kept for a day. */
async function skillPaths(repo: string, fetcher: typeof fetch, now: number): Promise<string[]> {
  const cached = treeCache.get(repo)
  if (cached && now - cached.at < 86_400_000) return cached.paths
  const res = await fetcher(`https://api.github.com/repos/${repo}/git/trees/HEAD?recursive=1`, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) return []
  const tree = ((await res.json()) as { tree?: Array<{ path?: unknown }> }).tree ?? []
  const paths = tree.map((f) => String(f.path ?? '')).filter((p) => p.endsWith('/SKILL.md')).map((p) => p.slice(0, -'/SKILL.md'.length)).filter((p) => REPO_PATH.test(p) && !NOT_A_SKILL.test(p))
  treeCache.set(repo, { at: now, paths })
  return paths
}

/** Search the trusted repositories by skill name: every word of the search must be in it. Never throws. */
export async function searchSources(queries: string[], fetcher: typeof fetch = fetch, now = Date.now(), perQuery = 2): Promise<VettedCandidate[]> {
  const lists = await Promise.all(SKILL_SOURCES.map(async (repo) => ({ repo, paths: await skillPaths(repo, fetcher, now).catch(() => [] as string[]) })))
  const out = new Map<string, VettedCandidate>()
  for (const raw of queries) {
    const query = safeQuery(raw)
    const words = query.split(' ').filter((w) => w.length >= 2)
    if (!words.length) continue
    const hits = lists.flatMap(({ repo, paths }) => paths.map((path) => ({ repo, path, skill: path.split('/').pop()! })))
      .filter((h) => words.every((w) => h.skill.toLowerCase().split(/[^a-z0-9.]+/).some((part) => part.replace(/s$/, '') === w.replace(/s$/, ''))))
      // The closest name first; the same skill copied for several tools counts once.
      .sort((a, b) => a.skill.length - b.skill.length || a.path.length - b.path.length)
    let taken = 0
    for (const h of hits) {
      const ref = `${h.repo}@${h.skill}`
      if (out.has(ref)) continue
      if (taken++ >= perQuery) break
      const [owner, repo] = h.repo.split('/')
      out.set(ref, vetCandidate({ ref, owner, repo, skill: h.skill, installs: 0, url: `https://github.com/${h.repo}/tree/HEAD/${h.path}`, query, path: h.path }))
    }
  }
  return [...out.values()].filter((c) => c.ok)
}
