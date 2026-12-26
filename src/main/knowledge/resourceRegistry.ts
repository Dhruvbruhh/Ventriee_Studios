import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execCapture } from '../core/exec'
import { scanSkill } from '../extensions/skillsec'
import { installSkill, searchSkills, vetCandidate } from '../extensions/skillsDiscovery'
import type { SkillService } from '../extensions/skills'
import {
  alternativesFor, autoProposals, licenseClass, MAX_ENTRIES, mergeEntry, newEntry, parseAwesomeList, parseGithubSearch,
  parseHfModels, recheckStatus, registryBlock, searchRegistry, type Evaluation, type Proposal, type RegistryEntry, type RegistryView
} from '../../shared/resourceIntel'

type Exec = typeof execCapture

/**
 * GitHub calls carry the owner's GitHub CLI sign-in when there is one: 30 searches and
 * 5,000 calls an hour instead of 10 a minute and 60 an hour. The token stays in the main
 * process, goes only to api.github.com, and is never stored or logged here.
 */
export function githubTokenSource(exec: Exec = execCapture, ttlMs = 3_600_000) {
  let cached: { at: number; token: string | null } | null = null
  const token = async (): Promise<string | null> => {
    if (cached && Date.now() - cached.at < ttlMs) return cached.token
    const r = await exec('gh', ['auth', 'token'], undefined, 10_000).catch(() => ({ ok: false, out: '' }))
    const t = r.ok ? r.out.trim().split(/\s+/)[0] ?? '' : ''
    cached = { at: Date.now(), token: /^(gh[pousr]_|github_pat_)[A-Za-z0-9_]{20,}$/.test(t) ? t : null }
    return cached.token
  }
  const fetcher = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.startsWith('https://api.github.com/')) return fetch(input, init)
    const t = await token()
    if (!t) return fetch(input, init)
    const headers = new Headers(init?.headers)
    headers.set('Authorization', `Bearer ${t}`)
    return fetch(input, { ...init, headers })
  }) as typeof fetch
  return { fetcher, signedIn: () => Boolean(cached?.token) }
}
interface Kv { kvGet(key: string): string | null | undefined; kvSet(key: string, value: string): void }

const KEY = 'resourceRegistry'
const DAY = 86_400_000
const RECHECK_AFTER = 7 * DAY
const UA = { 'user-agent': 'ventriee-resource-registry', accept: 'application/vnd.github+json' }

/** Awesome-style lists read in full on each discovery. Starting points, not limits. */
// shortcut: an awesome list keeps only its first `max` links (the MCP list has 5000+), raise it or rank by stars when the registry needs more.
export const LISTS: Array<{ url: string; source: 'free-for-dev' | 'awesome'; max: number }> = [
  { url: 'https://raw.githubusercontent.com/ripienaar/free-for-dev/master/README.md', source: 'free-for-dev', max: 2000 },
  { url: 'https://raw.githubusercontent.com/punkpeye/awesome-mcp-servers/main/README.md', source: 'awesome', max: 400 }
]

/** New repositories with traction, per topic: the trending signal the public API allows without a token. */
export const GITHUB_TOPICS: Array<{ topic: string; category: string }> = [
  { topic: 'mcp-server', category: 'MCP servers' },
  { topic: 'ai-agents', category: 'Agent frameworks' },
  { topic: 'claude-code', category: 'Coding agents' },
  { topic: 'developer-tools', category: 'Developer tools' },
  { topic: 'local-llm', category: 'Local models' },
  { topic: 'security-tools', category: 'Security' },
  { topic: 'agent-skills', category: 'Skills' },
  { topic: 'subagents', category: 'Agent frameworks' },
  { topic: 'spec-driven-development', category: 'Development methods' },
  { topic: 'context-engineering', category: 'Context engineering' }
]

/** Repositories tracked by name whatever the search finds (the brief's starting points). */
export const SEEDS = [
  'affaan-m/ECC', 'ripienaar/free-for-dev',
  // Agent methods and skill libraries the owner pointed to, and the closest ones found next to them.
  'obra/superpowers', 'open-gsd/gsd-core', 'sickn33/agentic-awesome-skills', 'anthropics/skills',
  'Fission-AI/OpenSpec', 'bmad-code-org/BMAD-METHOD', 'garrytan/gstack', 'wshobson/agents',
  'VoltAgent/awesome-claude-code-subagents', 'headroomlabs-ai/headroom', 'thedotmack/claude-mem',
  // From the owner's resource library.
  'Graphify-Labs/graphify', 'github/spec-kit', 'HKUDS/RAG-Anything', 'promptfoo/promptfoo', 'D4Vinci/Scrapling',
  'heygen-com/hyperframes', 'mattpocock/skills', 'pbakaus/impeccable', 'nextlevelbuilder/ui-ux-pro-max-skill', 'VoltAgent/awesome-design-md'
]

/** GitHub allows 10 searches a minute without a token. */
const SEARCH_GAP_MS = 7000

const SKILL_QUERIES = ['frontend design', 'testing', 'security review', 'documentation']

interface State {
  entries: Record<string, RegistryEntry>
  proposals: Proposal[]
  lastDiscovery: number | null
  lastRecheck: number | null
  errors: string[]
}

/**
 * The registry: discovery (fetch only, nothing installed), periodic recheck, search for
 * planners, and proposals for the IDE itself that the owner evaluates and approves.
 */
export class ResourceRegistry {
  private busy = false

  constructor(
    private kv: Kv,
    private skills: SkillService,
    private fetcher: typeof fetch = fetch,
    private exec: Exec = execCapture,
    private pause: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    /** Shorter with a GitHub sign-in, which allows 30 searches a minute. */
    private searchGap: () => number = () => SEARCH_GAP_MS
  ) {}

  private load(): State {
    try {
      const raw = this.kv.kvGet(KEY)
      if (raw) return JSON.parse(raw) as State
    } catch { /* a corrupt record starts over */ }
    return { entries: {}, proposals: [], lastDiscovery: null, lastRecheck: null, errors: [] }
  }

  private save(state: State) {
    const all = Object.values(state.entries)
    if (all.length > MAX_ENTRIES) {
      const keep = new Set(state.proposals.map((p) => p.entryId))
      const drop = all.filter((e) => !keep.has(e.id)).sort((a, b) => a.score - b.score).slice(0, all.length - MAX_ENTRIES)
      for (const e of drop) delete state.entries[e.id]
    }
    this.kv.kvSet(KEY, JSON.stringify(state))
  }

  /** Change one proposal in the record as it is now, so nothing saved during a slow step is overwritten. */
  private updateProposal(id: string, change: (p: Proposal) => Partial<Proposal>): Proposal {
    const state = this.load()
    const proposal = state.proposals.find((p) => p.id === id)
    if (!proposal) throw new Error('Proposal not found')
    Object.assign(proposal, change(proposal))
    this.save(state)
    return proposal
  }

  private async json(url: string): Promise<{ status: number; body: unknown }> {
    const res = await this.fetcher(url, { headers: UA, signal: AbortSignal.timeout(20_000) })
    return { status: res.status, body: res.ok ? await res.json() : null }
  }

  /** Pull every source once. Each source fails on its own; the rest still land. */
  async discover(now = Date.now()): Promise<{ added: number; updated: number; errors: string[] }> {
    const found: RegistryEntry[] = []
    const errors: string[] = []
    const since = new Date(now - 60 * DAY).toISOString().slice(0, 10)
    const listed = new Map<string, Set<string>>()

    for (const list of LISTS) {
      try {
        const res = await this.fetcher(list.url, { headers: { 'user-agent': UA['user-agent'] }, signal: AbortSignal.timeout(30_000) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const items = parseAwesomeList(await res.text(), list.source, now, list.max)
        listed.set(list.source, new Set(items.map((e) => e.id)))
        found.push(...items)
      } catch (e) { errors.push(`${list.url}: ${(e as Error).message}`) }
    }
    // Per topic: new repositories gaining stars (the trending signal), and established ones
    // still pushed to (new-and-starred alone invites star-farmed spam).
    for (const t of GITHUB_TOPICS) {
      for (const filter of [`created:>${since} stars:>50`, `pushed:>${since} stars:>1000`]) {
        try {
          const q = encodeURIComponent(`topic:${t.topic} ${filter}`)
          const { status, body } = await this.json(`https://api.github.com/search/repositories?q=${q}&sort=stars&order=desc&per_page=15`)
          if (status !== 200) throw new Error(`HTTP ${status}`)
          found.push(...parseGithubSearch(body, t.category, now))
        } catch (e) { errors.push(`GitHub ${t.topic}: ${(e as Error).message}`) }
        await this.pause(this.searchGap())
      }
    }
    for (const repo of SEEDS) {
      try {
        const { status, body } = await this.json(`https://api.github.com/repos/${repo}`)
        if (status === 200) found.push(...parseGithubSearch({ items: [body] }, 'Starting points', now))
      } catch (e) { errors.push(`GitHub ${repo}: ${(e as Error).message}`) }
    }
    try {
      const { status, body } = await this.json('https://huggingface.co/api/models?sort=trendingScore&limit=30&pipeline_tag=text-generation')
      if (status !== 200) throw new Error(`HTTP ${status}`)
      found.push(...parseHfModels(body, now))
    } catch (e) { errors.push(`Hugging Face: ${(e as Error).message}`) }
    for (const q of SKILL_QUERIES) {
      try {
        for (const c of (await searchSkills(q, this.exec)).slice(0, 5)) {
          if (!vetCandidate(c).ok) continue
          found.push({ ...newEntry({ name: c.ref, url: c.url, source: 'skills.sh', category: 'Skills', description: `Agent skill found for "${q}"`, capabilities: q.split(' '), stars: c.installs }, now), id: `skill:${c.ref}`.toLowerCase() })
        }
      } catch (e) { errors.push(`skills.sh ${q}: ${(e as Error).message}`) }
    }

    // Loaded only now: the fetching above takes minutes, and the owner may propose or decide meanwhile.
    const state = this.load()
    let added = 0
    let updated = 0
    const fresh: RegistryEntry[] = []
    for (const e of found) {
      const old = state.entries[e.id]
      if (!old) { state.entries[e.id] = e; fresh.push(e); added++ } else {
        // A sighting refreshes the facts but keeps the recheck's verdict on health.
        state.entries[e.id] = mergeEntry(old, { ...e, status: e.status === 'archived' ? 'archived' : old.status === 'delisted' ? 'ok' : undefined, history: undefined, version: undefined, firstSeen: undefined, checkedAt: undefined }, now)
        updated++
      }
    }
    // Gone from a list that was read successfully: its free tier or the project may have ended.
    for (const [source, ids] of listed) {
      const before = Object.values(state.entries).filter((e) => e.source === source && e.status !== 'delisted').length
      if (ids.size < before / 2) continue // the list changed format, not half its links vanished
      for (const e of Object.values(state.entries)) {
        if (e.source === source && !ids.has(e.id) && e.status !== 'delisted') state.entries[e.id] = mergeEntry(e, { status: 'delisted' }, now)
      }
    }
    const known = new Set(state.proposals.map((p) => p.entryId))
    state.proposals.push(...autoProposals(fresh, known, now))
    state.lastDiscovery = now
    state.errors = errors.slice(0, 20)
    this.save(state)
    return { added, updated, errors }
  }

  /** Recheck the entries checked longest ago: links, archived repos, last push, licence, latest release. */
  async recheck(limit = 25, now = Date.now()): Promise<number> {
    const due = Object.values(this.load().entries)
      .filter((e) => e.status !== 'delisted' && (!e.checkedAt || now - e.checkedAt > RECHECK_AFTER))
      .sort((a, b) => (a.checkedAt ?? 0) - (b.checkedAt ?? 0) || b.score - a.score)
      .slice(0, limit)
    const checked: Record<string, RegistryEntry> = {}
    for (const e of due) {
      try {
        const gh = /^github:(.+)$/.exec(e.id)
        if (gh) {
          const { status, body } = await this.json(`https://api.github.com/repos/${gh[1]}`)
          if (status === 403 || status === 429) break // rate limited: try the rest next hour
          const repo = body as { archived?: boolean; pushed_at?: string; stargazers_count?: number; license?: { spdx_id?: string | null } | null } | null
          const pushedAt = repo?.pushed_at ? Date.parse(repo.pushed_at) : e.pushedAt
          let release = ''
          if (status === 200 && e.score >= 50) {
            const rel = await this.json(`https://api.github.com/repos/${gh[1]}/releases/latest`)
            release = (rel.body as { tag_name?: string } | null)?.tag_name ?? ''
          }
          const spdx = repo?.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION' ? repo.license.spdx_id : ''
          checked[e.id] = mergeEntry(e, {
            status: recheckStatus({ http: status, archived: repo?.archived, pushedAt }, now),
            pushedAt, stars: repo?.stargazers_count, license: spdx, release, checkedAt: now
          }, now)
        } else {
          const res = await this.fetcher(e.url, { method: 'GET', redirect: 'follow', headers: { 'user-agent': UA['user-agent'] }, signal: AbortSignal.timeout(15_000) })
          checked[e.id] = mergeEntry(e, { status: recheckStatus({ http: res.status, pushedAt: e.pushedAt }, now), checkedAt: now }, now)
        }
      } catch {
        checked[e.id] = mergeEntry(e, { status: 'broken', checkedAt: now }, now)
      }
    }
    const state = this.load()
    Object.assign(state.entries, checked)
    state.lastRecheck = now
    this.save(state)
    return due.length
  }

  /** Hourly from the app: discovery once a day, a recheck batch every hour. Never overlaps itself. */
  async tick(now = Date.now()): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      const { lastDiscovery } = this.load()
      if (!lastDiscovery || now - lastDiscovery > DAY) await this.discover(now)
      await this.recheck(25, now)
    } finally {
      this.busy = false
    }
  }

  async refreshNow(): Promise<void> {
    if (this.busy) throw new Error('The registry is already updating')
    this.busy = true
    try { await this.discover(); await this.recheck(25) } finally { this.busy = false }
  }

  view(query: string, limit = 40): RegistryView {
    const state = this.load()
    const entries = Object.values(state.entries)
    const matches = searchRegistry(entries, query, limit).map((m) => ({ ...m, alternatives: m.status === 'stale' ? alternativesFor(entries, m) : [] }))
    return {
      matches,
      proposals: state.proposals.filter((p) => p.status !== 'rejected').map((p) => ({ ...p, entry: state.entries[p.entryId] ?? null })),
      total: entries.length,
      lastDiscovery: state.lastDiscovery,
      lastRecheck: state.lastRecheck,
      errors: state.errors
    }
  }

  /** The planner's view: a few scored lines for this project's idea, '' when nothing fits. */
  planningBlock(query: string): string {
    if (!query.trim()) return ''
    return registryBlock(searchRegistry(Object.values(this.load().entries), query, 10))
  }

  /** The Conductor or the owner suggests a resource for the IDE itself. */
  propose(url: string, reason: string, by: Proposal['by'], now = Date.now()): Proposal {
    if (!/^https:\/\//i.test(url)) throw new Error('Propose an https address')
    const state = this.load()
    const entry = state.entries[newEntry({ name: url, url, source: 'proposed' }).id] ?? newEntry({ name: url.replace(/^https:\/\/(www\.)?/, ''), url, source: 'proposed', category: 'Proposed' }, now)
    state.entries[entry.id] = entry
    const existing = state.proposals.find((p) => p.entryId === entry.id && p.status !== 'rejected')
    if (existing) return existing
    const proposal: Proposal = { id: `prop:${entry.id}`, entryId: entry.id, reason: reason.slice(0, 300), by, status: 'proposed', createdAt: now, evaluation: null, decidedAt: null }
    state.proposals.push(proposal)
    this.save(state)
    return proposal
  }

  /**
   * Isolated check of a proposed repository: a shallow clone into a temp folder, read
   * only. Licence, install scripts, dependency count and the skill scanner's static
   * patterns. No script, install or build ever runs. The clone is deleted after.
   */
  async evaluate(proposalId: string, now = Date.now()): Promise<Evaluation> {
    const before = this.load()
    const proposal = before.proposals.find((p) => p.id === proposalId)
    const entry = proposal ? before.entries[proposal.entryId] : undefined
    if (!proposal || !entry) throw new Error('Proposal not found')
    const notes: string[] = []
    let verdict: Evaluation['verdict'] = 'pass'
    let license = entry.license
    const gh = /^github:(.+)$/.exec(entry.id) ?? /^skill:([^@]+)@/.exec(entry.id)
    if (!gh) {
      notes.push('Not a GitHub repository: only its link and listing were checked. Review its terms before using it.')
      verdict = 'caution'
    } else {
      const tmp = mkdtempSync(join(tmpdir(), 'ventriee-eval-'))
      try {
        const dir = join(tmp, 'repo')
        const cloned = await this.exec('git', ['clone', '--depth', '1', '--no-tags', `https://github.com/${gh[1]}`, dir], tmp, 120_000)
        if (!cloned.ok) {
          notes.push(`Could not clone: ${cloned.out.slice(0, 160)}`)
          verdict = 'fail'
        } else {
          const files = readdirSync(dir)
          const licFile = files.find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f))
          const pkg = files.includes('package.json') ? JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { license?: string; scripts?: Record<string, string>; dependencies?: Record<string, string> } : null
          license ||= typeof pkg?.license === 'string' ? pkg.license : licFile ? readFileSync(join(dir, licFile), 'utf8').split(/\r?\n/).find((l) => l.trim())?.trim().slice(0, 60) ?? '' : ''
          const cls = licenseClass(license)
          if (!license) { notes.push('No licence found: you may not have the right to use it.'); verdict = 'caution' }
          else if (cls === 'copyleft') { notes.push(`Copyleft licence (${license}): check what it requires before shipping it.`); verdict = 'caution' }
          else if (cls === 'unknown') notes.push(`Licence: ${license}`)
          const hooks = Object.keys(pkg?.scripts ?? {}).filter((s) => /^(pre|post)?install$|^prepare$/.test(s))
          if (hooks.length) { notes.push(`Runs code on npm install (${hooks.join(', ')}): install it only after reading those scripts.`); verdict = 'caution' }
          const deps = Object.keys(pkg?.dependencies ?? {}).length
          if (deps) notes.push(`${deps} runtime dependencies to vet${deps > 40 ? ' (a large supply-chain surface)' : ''}.`)
          const scan = scanSkill(dir)
          notes.push(`Static scan: ${scan.recommendation} (${scan.findings.length} finding${scan.findings.length === 1 ? '' : 's'})`)
          if (scan.recommendation === 'DO NOT INSTALL') verdict = 'fail'
          else if (scan.recommendation === 'CAUTION' && verdict === 'pass') verdict = 'caution'
          if (existsSync(join(dir, '.gitmodules'))) notes.push('Has git submodules: those were not fetched or checked.')
        }
      } finally {
        rmSync(tmp, { recursive: true, force: true })
      }
    }
    const evaluation: Evaluation = { at: now, verdict, license, notes }
    // A decision made while the clone ran stands.
    this.updateProposal(proposalId, (p) => ({ evaluation, ...(p.status === 'proposed' ? { status: 'evaluated' } : {}) }))
    return evaluation
  }

  /**
   * The owner's decision. Approving a skills.sh skill installs it into the IDE through the
   * vetted, scanned skill installer; anything else is recorded with its install step left
   * to the owner, so the IDE's own code and dependencies never change on their own.
   */
  async decide(proposalId: string, approve: boolean, now = Date.now()): Promise<{ proposal: Proposal; installed: string | null }> {
    const proposal = this.load().proposals.find((p) => p.id === proposalId)
    if (!proposal) throw new Error('Proposal not found')
    if (approve && proposal.evaluation?.verdict === 'fail') throw new Error('This failed its evaluation; it cannot be approved')
    if (approve && !proposal.evaluation) throw new Error('Evaluate it first')
    let installed: string | null = null
    const skill = /^skill:([^/]+)\/([^@]+)@(.+)$/.exec(proposal.entryId)
    if (approve && skill) {
      const [, owner, repo, name] = skill
      const r = await installSkill({ owner: owner!, repo: repo!, skill: name!, ref: `${owner}/${repo}@${name}` }, this.skills, null, this.exec)
      if (!r.skillId) throw new Error(r.error ?? 'Skill install failed')
      installed = r.skillId
    }
    return { proposal: this.updateProposal(proposalId, () => ({ status: approve ? 'approved' : 'rejected', decidedAt: now })), installed }
  }
}
