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
  const trusted = TRUSTED_OWNERS.has(c.owner.toLowerCase())
  if (trusted) notes.push('Published by the technology vendor')
  if (c.installs < MIN_INSTALLS && !trusted) {
    ok = false
    notes.push(`Only ${c.installs} installs; below the ${MIN_INSTALLS} floor`)
  }
  // A vendor's unrelated skill (e.g. a cloud console skill for an "ai sdk" search) must not outrank a matching one.
  const words = c.query.split(' ').filter((w) => w.length >= 3)
  const relevant = !words.length || words.some((w) => c.skill.toLowerCase().includes(w))
  if (!relevant) notes.push(`Name does not mention "${c.query}"`)
  const score = (relevant ? 2000 : 0) + (trusted ? 1000 : 0) + Math.log10(Math.max(1, c.installs)) * 100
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
 * Install one vetted skill: clone, locate, scan via SkillService, copy into the
 * project's `.agents/skills/<skill>` (read by OpenCode and the skills CLI), record provenance.
 */
export async function installSkill(
  c: Pick<SkillCandidate, 'owner' | 'repo' | 'skill' | 'ref'>,
  skills: SkillService,
  projectPath: string | null,
  exec: Exec = execCapture
): Promise<{ skillId: string | null; provenance: SkillProvenance | null; report: SkillScanReport; removed: boolean; error?: string }> {
  const vet = vetCandidate({ ...c, installs: Number.MAX_SAFE_INTEGER, url: '', query: '' })
  const empty: SkillScanReport = { score: 0, severity: 'LOW', recommendation: 'SAFE', executable: false, findings: [] }
  if (!vet.ok) return { skillId: null, provenance: null, report: empty, removed: false, error: vet.notes.join('; ') }
  const tmp = mkdtempSync(join(tmpdir(), 'ventriee-skill-'))
  try {
    const source = `https://github.com/${c.owner}/${c.repo}`
    const cloned = await exec('git', ['clone', '--depth', '1', '--no-tags', source, join(tmp, 'repo')], tmp, 120_000)
    if (!cloned.ok) return { skillId: null, provenance: null, report: empty, removed: false, error: `git clone failed: ${cloned.out.slice(0, 200)}` }
    const repo = join(tmp, 'repo')
    const commit = (await exec('git', ['rev-parse', 'HEAD'], repo)).out.trim().slice(0, 40)
    const dir = findSkillDir(repo, c.skill)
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
      license: license ? readFileSync(license, 'utf8').split(/\r?\n/).find((l) => l.trim())?.trim().slice(0, 80) ?? 'present' : 'none found',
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
