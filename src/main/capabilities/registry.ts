/**
 * The capability registry: one index of every agent profile, skill, workflow, rule
 * and hook from approved, pinned sources, searched by metadata. Only the few that a
 * task needs are ever read in full, so hundreds of entries cost nothing until used.
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { SOURCES, type Capability, type CapabilityCategory, type SourceRecord } from '../../shared/capabilities'
import { bm25SkillScorer } from '../skillMatch'
import { ADAPTERS, frontMatter } from './adapters'

const run = promisify(execFile)

/** Hard caps on what one brief can pull in, whatever the brief says. */
export const MAX_PROFILES = 3
export const MAX_REGISTRY_SKILLS = 4
export const MAX_WORKFLOWS = 2
/** A profile or workflow body longer than this is cut before it reaches a prompt. */
export const BODY_TOKEN_CAP = 1500

export interface Outcome { uses: number; passes: number }

export interface Selection {
  profiles: Capability[]
  skills: Capability[]
  workflows: Capability[]
  /** Skills that would fit but ship scripts: offered to the owner, never installed by themselves. */
  needsApproval: Capability[]
}

/**
 * Languages and frameworks that appear in capability names (fastapi-reviewer, react-test).
 * A capability named for a stack the brief never mentions is left out: generic words like
 * "review" or "test" would otherwise pull in a FastAPI reviewer for an Express app.
 */
const STACKS = new Set(['python', 'django', 'fastapi', 'flask', 'laravel', 'php', 'rails', 'ruby', 'java', 'spring', 'springboot', 'quarkus',
  'kotlin', 'go', 'golang', 'rust', 'cpp', 'csharp', 'dotnet', 'swift', 'swiftui', 'flutter', 'dart', 'react', 'vue', 'angular', 'svelte',
  'nextjs', 'nuxt', 'express', 'nestjs', 'android', 'ios', 'unity', 'elixir', 'scala', 'perl', 'fsharp', 'arkts', 'typescript', 'node', 'bun', 'deno', 'gradle', 'maven'])

/** Below this share of the best score in a search, a match is noise. */
const RELATIVE_FLOOR = 0.65

function offStack(cap: Capability, briefWords: Set<string>): boolean {
  return cap.name.toLowerCase().split(/[^a-z0-9]+/).some((w) => STACKS.has(w) && !briefWords.has(w))
}

/** Rank capabilities against a text. Rejected and quarantined entries never rank. Pure. */
export function searchCapabilities(text: string, caps: Capability[], opts: { categories?: CapabilityCategory[]; limit?: number; outcomes?: Record<string, Outcome> } = {}): Capability[] {
  const words = new Set(text.toLowerCase().replace(/next\.js/g, 'nextjs').replace(/c\+\+/g, 'cpp').match(/[a-z0-9]+/g) ?? [])
  const pool = caps.filter((c) => c.status !== 'rejected' && c.status !== 'quarantined' && (!opts.categories || opts.categories.includes(c.category)) && !offStack(c, words))
  if (!pool.length || !text.trim()) return []
  const scores = bm25SkillScorer.score(text, pool.map((c) => ({ id: c.id, name: c.name, description: c.description })))
  return pool
    .map((c, i) => {
      // What worked before ranks a little higher; a record of failing drops it below fresh entries.
      const o = opts.outcomes?.[c.id]
      const learned = o && o.uses >= 3 ? (o.passes / o.uses - 0.5) * 0.4 : 0
      return { c, s: scores[i] > 0 ? scores[i] * (1 + learned) : 0 }
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .filter((x, _, all) => x.s >= all[0].s * RELATIVE_FLOOR)
    .slice(0, opts.limit ?? 10)
    .map((x) => x.c)
}

/**
 * The Conductor's pick for one brief: a few expert profiles it may hire, a few skills
 * and workflows. No target count: an empty selection is a valid answer. Pure.
 */
// shortcut: BM25 on metadata only, so a tiny brief ("fix a typo") can still pull a loosely related skill; per-task matchSkills filters it out again. Upgrade to an embedding or conductor rerank if installs get noisy.
export function selectForBrief(brief: string, caps: Capability[], installedSkillNames: string[], outcomes: Record<string, Outcome> = {}): Selection {
  const installed = new Set(installedSkillNames.map((n) => n.toLowerCase()))
  const skills = searchCapabilities(brief, caps, { categories: ['skill'], limit: MAX_REGISTRY_SKILLS * 2, outcomes })
    .filter((c) => !installed.has(c.name.toLowerCase()))
  return {
    profiles: searchCapabilities(brief, caps, { categories: ['agent'], limit: MAX_PROFILES, outcomes }),
    skills: skills.filter((c) => c.securityClass !== 'executable').slice(0, MAX_REGISTRY_SKILLS),
    workflows: searchCapabilities(brief, caps, { categories: ['workflow'], limit: MAX_WORKFLOWS, outcomes }),
    needsApproval: skills.filter((c) => c.securityClass === 'executable').slice(0, MAX_REGISTRY_SKILLS)
  }
}

/**
 * The offered profile whose name shares a word with a catalogue role (Code Reviewer ->
 * code-reviewer), so a planned standard role also gets the matching playbook. Pure.
 */
export function profileForRole(role: string, title: string, offered: Capability[]): Capability | undefined {
  const words = new Set(`${role} ${title}`.toLowerCase().match(/[a-z]{3,}/g) ?? [])
  const shared = (c: Capability) => c.name.toLowerCase().split(/[^a-z]+/).filter((w) => words.has(w)).length
  return offered.filter((c) => shared(c) > 0).sort((a, b) => shared(b) - shared(a))[0]
}

/** One line of attribution that travels with any text taken from a source. */
export function attribution(cap: Capability): string {
  return `Source: ${cap.source.url} (${cap.source.path} @ ${cap.source.commit.slice(0, 12)}), license ${cap.source.license}.`
}

/** Self-expansion: what to do when the Conductor lacks a capability. Never fetches by itself. */
export function proposeExpansion(need: string, category: CapabilityCategory, caps: Capability[], fetched: string[], sources: SourceRecord[] = SOURCES):
  { kind: 'have'; matches: Capability[] } | { kind: 'fetch'; source: SourceRecord } | { kind: 'none'; why: string } {
  const matches = searchCapabilities(need, caps, { categories: [category], limit: 3 })
  if (matches.length) return { kind: 'have', matches }
  const source = sources.find((s) => s.fetch && s.status === 'integrated' && s.capabilities.includes(category) && !fetched.includes(s.id))
  if (source) return { kind: 'fetch', source }
  return { kind: 'none', why: `No approved source offers a ${category} for "${need.slice(0, 80)}". Add a reviewed source to SOURCES first.` }
}

export class CapabilityRegistry {
  private caps: Capability[] | null = null

  constructor(readonly root: string) {
    mkdirSync(root, { recursive: true })
  }

  private get indexFile() { return join(this.root, 'index.json') }
  private get outcomesFile() { return join(this.root, 'outcomes.json') }
  checkout(source: SourceRecord) { return join(this.root, 'sources', `${source.id}@${source.commit.slice(0, 12)}`) }

  all(): Capability[] {
    if (!this.caps) {
      try { this.caps = JSON.parse(readFileSync(this.indexFile, 'utf8')) as Capability[] } catch { this.caps = [] }
    }
    return this.caps
  }

  get(id: string) { return this.all().find((c) => c.id === id) }

  /** Source ids with a checkout at their pinned commit. */
  fetched(): string[] {
    return SOURCES.filter((s) => s.fetch && existsSync(this.checkout(s))).map((s) => s.id)
  }

  /**
   * Fetch exactly the pinned commit of an approved source, only the folders its adapter
   * reads, then index it. Only ever called on the owner's action. Nothing in it runs.
   */
  async fetchSource(id: string): Promise<{ count: number }> {
    const source = SOURCES.find((s) => s.id === id)
    if (!source?.fetch || !/^[0-9a-f]{40}$/.test(source.commit)) throw new Error(`${id} is not an approved, pinned source`)
    const dir = this.checkout(source)
    if (!existsSync(join(dir, '.git'))) {
      rmSync(dir, { recursive: true, force: true })
      mkdirSync(dir, { recursive: true })
      const git = (...args: string[]) => run('git', ['-C', dir, ...args], { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 })
      try {
        await git('init', '-q')
        await git('remote', 'add', 'origin', source.url)
        await git('sparse-checkout', 'set', '--no-cone', ...source.fetch.paths.map((p) => `/${p}`))
        await git('fetch', '-q', '--depth', '1', 'origin', source.commit)
        await git('checkout', '-q', 'FETCH_HEAD')
      } catch (e) {
        rmSync(dir, { recursive: true, force: true })
        throw new Error(`Could not fetch ${source.name}: ${(e as Error).message}`)
      }
    }
    return { count: this.reindex().filter((c) => c.source.id === id).length }
  }

  /** Re-run every adapter over the checkouts on disk. */
  reindex(): Capability[] {
    const caps: Capability[] = []
    for (const source of SOURCES) {
      if (!source.fetch) continue
      const dir = this.checkout(source)
      if (existsSync(dir)) caps.push(...ADAPTERS[source.fetch.adapter](dir, source))
    }
    writeFileSync(this.indexFile, JSON.stringify(caps))
    this.caps = caps
    return caps
  }

  /** The definition's text without front matter, cut to the token cap, with attribution. */
  body(cap: Capability, capTokens = BODY_TOKEN_CAP): string {
    if (cap.securityClass === 'executable' && cap.category !== 'skill') return ''
    let text = ''
    try { text = frontMatter(readFileSync(cap.file, 'utf8')).body.trim() } catch { return '' }
    const max = capTokens * 4
    if (text.length > max) text = `${text.slice(0, max)}\n[cut at ${capTokens} tokens; full text at ${cap.file}]`
    return `${text}\n\n${attribution(cap)}`
  }

  /** The skill's folder, for SkillService.installFrom (which scans it first). */
  skillDir(cap: Capability): string { return dirname(cap.file) }

  outcomes(): Record<string, Outcome> {
    try { return JSON.parse(readFileSync(this.outcomesFile, 'utf8')) } catch { return {} }
  }

  /** Record whether work that used a capability passed review, so selection learns. */
  record(id: string, passed: boolean) {
    const all = this.outcomes()
    const o = all[id] ?? { uses: 0, passes: 0 }
    all[id] = { uses: o.uses + 1, passes: o.passes + (passed ? 1 : 0) }
    writeFileSync(this.outcomesFile, JSON.stringify(all))
  }
}
