/**
 * Project preparation: idea -> specification -> stack recommendation -> owner approval
 * -> skills.sh discovery -> approved skill installs -> resource registry.
 * State lives in kv (`prep:<projectId>`) so it survives restarts; the approved
 * architecture is also written into the project (docs/ventriee/) for every worker.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { analyzeIdea, applyAnswers, type ProjectSpec } from '../shared/projectSpec'
import { architectureMarkdown, plainRecommendation, recommendStack, skillQueries, type Layer, type PlainRecommendation } from '../shared/stackAdvisor'
import type { PrepState, PrepResource } from '../shared/types'
import { PRD_PATH, prdMarkdown } from '../shared/prd'
import { discoverSkills, installSkill, type SkillProvenance } from './skillsDiscovery'
import type { SkillService } from './skills'
import type { Store } from './store'

const key = (projectId: string) => `prep:${projectId}`
export const provenanceKey = (skillId: string) => `skillsrc:${skillId}`
const urlKey = (url: string) => `resurl:${url}`
const WEEK = 7 * 24 * 3600 * 1000
const MAX_INSTALLS = 8

/** Specialists worth a dedicated worker, keyed by stack layer. Base role keeps the existing machinery. */
const SPECIALISTS: Partial<Record<Layer, { title: string; base: string; focus: string }>> = {
  mobile: { title: 'Mobile engineer', base: 'frontend', focus: 'the mobile app' },
  desktop: { title: 'Desktop engineer', base: 'frontend', focus: 'the desktop shell, packaging and OS integration' },
  engine3d: { title: '3D engineer', base: 'frontend', focus: 'the 3D scene, assets and frame rate' },
  payments: { title: 'Payments engineer', base: 'backend', focus: 'checkout, subscriptions, webhooks and payouts' },
  ai: { title: 'AI engineer', base: 'backend', focus: 'model calls, prompts, tools and evaluation' },
  realtime: { title: 'Realtime engineer', base: 'backend', focus: 'live updates, chat and presence' },
  data: { title: 'Data engineer', base: 'backend', focus: 'pipelines, analytics queries and reports' },
  jobs: { title: 'Jobs engineer', base: 'backend', focus: 'scheduled and background jobs with retries' }
}

export class PrepareService {
  constructor(private store: Store, private skills: SkillService) {}

  get(projectId: string): PrepState | null {
    const raw = this.store.db.kvGet(key(projectId))
    if (!raw) return null
    try {
      return JSON.parse(raw) as PrepState
    } catch {
      return null
    }
  }

  private save(state: PrepState): PrepState {
    const next = { ...state, updatedAt: Date.now() }
    this.store.db.kvSet(key(state.projectId), JSON.stringify(next))
    return next
  }

  private recommend(spec: ProjectSpec, overrides: Partial<Record<Layer, string>>): PlainRecommendation {
    return plainRecommendation(recommendStack(spec, overrides))
  }

  analyze(projectId: string, idea: string, answers: Record<string, string> = {}): PrepState {
    const text = idea.trim()
    if (text.length < 8) throw new Error('Describe the idea in at least a sentence')
    const spec = applyAnswers(analyzeIdea(text), answers)
    return this.save({
      projectId,
      stage: 'analyzed',
      spec,
      answers,
      overrides: {},
      recommendation: this.recommend(spec, {}),
      approvedAt: null,
      skills: { queries: [], candidates: [], installed: [], errors: [] },
      resources: [],
      updatedAt: Date.now()
    })
  }

  /** Owner swaps one layer's choice; anything approved must be approved again. */
  choose(projectId: string, layer: Layer, optionId: string): PrepState {
    const state = this.require(projectId)
    const overrides = { ...state.overrides, [layer]: optionId }
    return this.save({ ...state, overrides, recommendation: this.recommend(state.spec, overrides), stage: 'analyzed', approvedAt: null })
  }

  approve(projectId: string): PrepState {
    const state = this.require(projectId)
    const project = this.store.project(projectId)
    const rec = recommendStack(state.spec, state.overrides)
    const resources: PrepResource[] = rec.layers.map((l) => ({
      title: `${l.pick.name} documentation`,
      url: l.pick.docs,
      layer: l.layer,
      kind: 'official-docs',
      relevance: l.reason,
      status: 'unchecked',
      checkedAt: null
    }))
    if (project && existsSync(project.path)) {
      const dir = join(project.path, 'docs', 'ventriee')
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'architecture.md'), architectureMarkdown(state.spec, rec), 'utf8')
      // The PRD is the owner's document after the first draft: never overwrite their edits.
      const prd = join(project.path, ...PRD_PATH)
      if (!existsSync(prd)) writeFileSync(prd, prdMarkdown(state.spec, rec), 'utf8')
      writeFileSync(join(dir, 'spec.json'), JSON.stringify({ spec: state.spec, stack: Object.fromEntries(rec.layers.map((l) => [l.layer, l.pick.id])), approvedAt: Date.now() }, null, 2), 'utf8')
    }
    return this.save({ ...state, stage: 'approved', approvedAt: Date.now(), resources, recommendation: plainRecommendation(rec) })
  }

  async discover(projectId: string, exec?: Parameters<typeof discoverSkills>[1]): Promise<PrepState> {
    const state = this.requireApproved(projectId)
    const queries = skillQueries(recommendStack(state.spec, state.overrides), state.spec)
    const installedRefs = new Set(state.skills.installed.map((i) => i.ref))
    const { candidates, errors } = await discoverSkills(queries, exec)
    return this.save({ ...state, skills: { ...state.skills, queries, errors, candidates: candidates.filter((c) => !installedRefs.has(c.ref)) } })
  }

  /** Install only refs the owner selected, and only vetted ones. */
  async install(projectId: string, refs: string[], exec?: Parameters<typeof installSkill>[3]): Promise<PrepState> {
    let state = this.requireApproved(projectId)
    const project = this.store.project(projectId)
    const wanted = state.skills.candidates.filter((c) => refs.includes(c.ref) && c.ok).slice(0, MAX_INSTALLS)
    const installed = [...state.skills.installed]
    const errors: string[] = []
    for (const c of wanted) {
      const r = await installSkill(c, this.skills, project?.path ?? null, exec)
      if (r.skillId && r.provenance) {
        this.store.db.kvSet(provenanceKey(r.skillId), JSON.stringify(r.provenance))
        installed.push({ ...r.provenance, skillId: r.skillId })
        state.resources.push({ title: `Skill ${c.ref}`, url: c.url, layer: 'skills', kind: 'skill', relevance: `Found for "${c.query}"`, status: 'unchecked', checkedAt: null })
      } else errors.push(`${c.ref}: ${r.error ?? 'failed'}`)
    }
    const done = new Set(installed.map((i) => i.ref))
    state = { ...state, stage: 'ready', skills: { ...state.skills, installed, errors: [...state.skills.errors.filter((e) => !refs.some((r) => e.startsWith(r))), ...errors], candidates: state.skills.candidates.filter((c) => !done.has(c.ref)) } }
    return this.save(state)
  }

  /** Reachability check of registry URLs; results are cached a week across projects. */
  async checkResources(projectId: string, fetcher: typeof fetch = fetch): Promise<PrepState> {
    const state = this.require(projectId)
    const resources = await Promise.all(
      state.resources.map(async (r): Promise<PrepResource> => {
        const cached = this.store.db.kvGet(urlKey(r.url))
        if (cached) {
          const c = JSON.parse(cached) as { status: PrepResource['status']; at: number }
          if (Date.now() - c.at < WEEK) return { ...r, status: c.status, checkedAt: c.at }
        }
        let status: PrepResource['status'] = 'unreachable'
        try {
          const res = await fetcher(r.url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(10_000) })
          status = res.ok ? 'ok' : 'unreachable'
        } catch {
          status = 'unreachable'
        }
        const at = Date.now()
        this.store.db.kvSet(urlKey(r.url), JSON.stringify({ status, at }))
        return { ...r, status, checkedAt: at }
      })
    )
    return this.save({ ...state, resources })
  }

  /** Context the planner gets once the architecture is approved. Empty until then. */
  planningBlock(projectId: string): string {
    const state = this.get(projectId)
    if (!state?.approvedAt) return ''
    const stack = state.recommendation.layers.map((l) => `- ${l.layer}: ${l.pick.name}`).join('\n')
    const docs = state.resources.filter((r) => r.kind === 'official-docs' && r.status !== 'unreachable').map((r) => `- ${r.title}: ${r.url}`).join('\n')
    const skills = state.skills.installed.map((s) => `- ${s.skillId} (${s.ref})`).join('\n')
    const specialists = suggestSpecialists(state).map((s) => `- ${s.title} (base role ${s.base}): ${s.focus}`).join('\n')
    return `Approved architecture (owner-approved; do not change the stack, docs/ventriee/architecture.md has the details):
${stack}

Requirements: platforms ${state.spec.platforms.join(', ')}; capabilities ${state.spec.capabilities.join(', ')}.
Security: ${state.spec.security.join('; ')}

Official documentation to follow:
${docs || '- (none)'}

Installed project skills (use these ids in "skills"):
${skills || '- (none)'}

Suggested specialists (add "specialist":{"title":"...","focus":"..."} to a task to give it a dedicated worker; the task's role is the base role):
${specialists || '- (none)'}${this.prdBlock(projectId)}`
  }

  /** The owner-editable PRD, read fresh so edits reach the next plan. Capped to keep the prompt lean. */
  private prdBlock(projectId: string): string {
    const project = this.store.project(projectId)
    const file = project ? join(project.path, ...PRD_PATH) : ''
    if (!file || !existsSync(file)) return ''
    const text = readFileSync(file, 'utf8').trim()
    return text ? `\n\nProduct requirements (docs/ventriee/prd.md, owner-editable; plan against these):\n${text.slice(0, 6000)}${text.length > 6000 ? '\n(truncated)' : ''}` : ''
  }

  private require(projectId: string): PrepState {
    const state = this.get(projectId)
    if (!state) throw new Error('Analyze the idea first')
    return state
  }

  private requireApproved(projectId: string): PrepState {
    const state = this.require(projectId)
    if (!state.approvedAt) throw new Error('Approve the architecture first')
    return state
  }
}

export function suggestSpecialists(state: Pick<PrepState, 'recommendation'>): Array<{ title: string; base: string; focus: string }> {
  return state.recommendation.layers.map((l) => SPECIALISTS[l.layer]).filter((s): s is NonNullable<typeof s> => Boolean(s))
}

export type { SkillProvenance }
