import type { Phase } from './roles'
import type { Difficulty } from '../../shared/types'
import { checkTeam, type TeamMember } from './team'
import { DESIGN_SYSTEM_PATH } from '../../shared/designResearch'

export interface PlannedTask {
  key: string
  title: string
  description: string
  acceptance: string
  role: string
  phase: Phase
  dependsOnKeys: string[]
  /** How hard the task is; routing sends low ones to cheaper models. */
  difficulty?: Difficulty
  /** Specialist skill ids for this task; unknown ids are dropped at run time. */
  skills?: string[]
  /** Someone who did not do it must check it before anything builds on it. */
  verify?: boolean
}

export interface Plan {
  /** Things the owner named that the planner listed but gave to no task; the last task was told to do them. */
  uncovered?: string[]
  /** The one task that was handed most of a long brief. */
  crowded?: string
  summary: string
  tasks: PlannedTask[]
  source: 'model' | 'heuristic'
  skipped: string[]
  /** Specialists the planner hired for this brief, beyond the ones the project already had. */
  team?: TeamMember[]
  /** Tools the Conductor thinks the IDE itself lacks. They become proposals the owner reviews; nothing is installed. */
  ideSuggestions?: Array<{ url: string; reason: string }>
}

export type ProjectCategory =
  | 'web'
  | 'saas'
  | 'desktop'
  | 'mobile'
  | 'game'
  | 'backend'
  | 'ai'
  | 'automation'
  | 'data'
  | 'design'
  | 'document'
  | 'research'
  | 'infra'
  | 'qa'
  | 'marketing'

export interface BriefProfile {
  category: ProjectCategory
  label: string
  /** Has a visual surface a browser preview can show. */
  visual: boolean
  api: boolean
  seo: boolean
  deploy: boolean
}

const CATEGORY_RULES: Array<{ category: ProjectCategory; label: string; visual: boolean; test: RegExp }> = [
  { category: 'game', label: 'game', visual: true, test: /\b(game|gaming|unity|godot|phaser|three\.?js|3d|shader|pygame)\b/i },
  { category: 'mobile', label: 'mobile app', visual: true, test: /\b(ios|android|mobile app|react native|flutter|expo|swiftui)\b/i },
  { category: 'desktop', label: 'desktop app', visual: true, test: /\b(electron|desktop app|tauri|windows app|macos app|native app)\b/i },
  { category: 'saas', label: 'SaaS product', visual: true, test: /\b(saas|subscription|multi-?tenant|billing|onboarding flow|user accounts)\b/i },
  // A site brief stays a site even when it also mentions SEO or marketing copy.
  { category: 'web', label: 'website', visual: true, test: /\b(website|web ?app|web page|landing page|portfolio|microsite|site|blog|storefront|shop)\b/i },
  { category: 'ai', label: 'AI application', visual: false, test: /\b(ai|llm|machine learning|ml model|rag|embedding|chatbot|agent|inference|fine-?tun)/i },
  { category: 'data', label: 'data project', visual: true, test: /\b(data pipeline|etl|analytics|dataset|warehouse|visuali[sz]ation|reporting|sql)\b/i },
  { category: 'automation', label: 'automation', visual: false, test: /\b(automation|automate|script|utility|converter|cron|workflow|scraper|bot|cli tool)\b/i },
  { category: 'infra', label: 'infrastructure', visual: false, test: /\b(infrastructure|devops|kubernetes|docker|terraform|ci\/cd|pipeline setup|server setup)\b/i },
  { category: 'document', label: 'document', visual: false, test: /\b(document|whitepaper|proposal|report|deck|presentation|slides|pdf|ebook|copywriting)\b/i },
  { category: 'research', label: 'research', visual: false, test: /\b(research|competitor|market study|audit report|feasibility|analysis)\b/i },
  { category: 'design', label: 'design', visual: true, test: /\b(ui kit|wireframe|prototype|design system|brand|logo|mockup)\b/i },
  { category: 'qa', label: 'testing engagement', visual: false, test: /\b(test suite|qa audit|quality assurance|regression|load test)\b/i },
  { category: 'marketing', label: 'marketing & SEO', visual: false, test: /\b(seo|aeo|geo|marketing|keyword|content strategy|growth)\b/i },
  { category: 'backend', label: 'backend service', visual: false, test: /\b(api|backend|service|database|auth|microservice|webhook|graphql)\b/i }
]

/** Classify the brief so a Python utility never gets a design system. */
export function classifyBrief(instruction: string): BriefProfile {
  const hit = CATEGORY_RULES.find((r) => r.test.test(instruction))
  const category = hit?.category ?? 'web'
  return {
    category,
    label: hit?.label ?? 'web project',
    visual: hit?.visual ?? true,
    api: /\b(api|backend|server|database|auth|login|payment|integration|persist)\b/i.test(instruction),
    seo: /\b(seo|search engine|aeo|geo|ranking|discover|marketing|content)\b/i.test(instruction),
    deploy: /\b(deploy|publish|launch|release|host|production|ship)\b/i.test(instruction)
  }
}

/** Code categories get review + QA stages; documents and research get a single review. */
const CODE_CATEGORIES = new Set<ProjectCategory>(['web', 'saas', 'desktop', 'mobile', 'game', 'backend', 'ai', 'automation', 'data', 'infra', 'qa'])
const DESIGN_CATEGORIES = new Set<ProjectCategory>(['web', 'saas', 'desktop', 'mobile', 'game', 'design', 'data'])

/** Small-edit keywords (a typo, a colour, a rename, one bug) that make a 2-task plan. */
const SMALL_BRIEF_RE = /\b(typo|spelling|colour|color|rename|rephrase|capitali[sz]e|one bug|one fix|small bug|small fix|tiny (bug|fix)|minor (bug|fix))\b/i

/** Asking for something new is never a small edit, however short ("build a color picker"). */
const NEW_WORK_RE = /\b(build|create|develop|design|generate|implement|launch|(make|need|want) (me )?(a|an))\b/i

/** A short brief that names a single small edit gets the change then one review, no qa/fixer/deploy. */
function smallBriefTasks(p: BriefProfile, instruction: string): PlannedTask[] | null {
  if (instruction.trim().length >= 100 || !SMALL_BRIEF_RE.test(instruction) || NEW_WORK_RE.test(instruction)) return null
  const role = p.category === 'web' || p.category === 'saas' ? 'frontend' : 'assistant'
  return [
    {
      key: 'change',
      title: 'Apply the requested change',
      description: `Make the requested change: ${instruction}`,
      acceptance: 'The change is applied and verified against the request.',
      role,
      phase: 'build',
      dependsOnKeys: []
    },
    {
      key: 'review',
      title: 'Review the change',
      description: 'Check the change matches the request and introduced no regressions.',
      acceptance: 'Verdict recorded; the change is correct and complete.',
      role: 'reviewer',
      phase: 'review',
      dependsOnKeys: ['change']
    }
  ]
}

/**
 * Deterministic fallback planner. Used when no model is reachable, so the
 * studio still produces a real, runnable plan instead of stalling.
 */
export function heuristicPlan(instruction: string, website = false): Plan {
  const p = classifyBrief(instruction)
  const small = website ? null : smallBriefTasks(p, instruction)
  if (small) {
    return {
      summary: `${p.label}: ${instruction}`,
      tasks: small,
      source: 'heuristic',
      skipped: ['deployment (a small edit, nothing to ship)']
    }
  }
  const tasks: PlannedTask[] = []
  const add = (t: Omit<PlannedTask, 'dependsOnKeys'> & { dependsOnKeys?: string[] }) => {
    tasks.push({ ...t, dependsOnKeys: t.dependsOnKeys ?? [] })
    return t.key
  }

  const research = add({
    key: 'research',
    title: 'Research the brief and capture requirements',
    description: `Research the domain, references and constraints for this ${p.label}: ${instruction}`,
    acceptance: 'docs/research.md exists with requirements, unknowns listed explicitly, no invented facts.',
    role: 'researcher',
    phase: 'research'
  })

  const arch = add({
    key: 'architecture',
    title: 'Define the architecture and delivery contract',
    description: 'Choose the stack, define the structure, interfaces and data model before implementation.',
    acceptance: 'docs/architecture.md exists and is concrete enough for parallel work.',
    role: 'architect',
    phase: 'architecture',
    dependsOnKeys: [research]
  })

  const deps: string[] = [arch]
  if (DESIGN_CATEGORIES.has(p.category)) {
    deps.push(add({
      key: 'design',
      title: 'Define the visual direction and component specs',
      description: 'Visual direction, tokens, layout and component specs written to docs/design-system.md.',
      acceptance: 'docs/design-system.md exists with tokens, layout rules and component specs.',
      role: 'designer',
      phase: 'design',
      dependsOnKeys: [arch]
    }))
  }

  const build: string[] = []
  if (p.category === 'web' || p.category === 'saas') {
    if ((p.api || p.category === 'saas') && website) {
      const db = add({
        key: 'database',
        title: 'Build the database schema, migrations and seed data',
        description: 'Turn the data model in docs/architecture.md into a real schema, migrations, indexes, access rules and seed data.',
        acceptance: 'Migrations apply on a clean database, seed data loads, docs/database.md records the commands and output.',
        role: 'database',
        phase: 'build',
        dependsOnKeys: deps
      })
      build.push(add({
        key: 'backend',
        title: 'Implement backend, API and persistence',
        description: 'Implement the server side of the agreed contract with validation and tests.',
        acceptance: 'API runs, tests pass, every input validated at the boundary.',
        role: 'backend',
        phase: 'build',
        dependsOnKeys: [...deps, db]
      }))
    } else if (p.api || p.category === 'saas') {
      build.push(add({
        key: 'backend',
        title: 'Implement backend, API and persistence',
        description: 'Implement the server side of the agreed contract with validation and tests.',
        acceptance: 'API runs, tests pass, every input validated at the boundary.',
        role: 'backend',
        phase: 'build',
        dependsOnKeys: deps
      }))
    }
    build.push(add({
      key: 'frontend',
      title: 'Implement the user interface against the contract',
      description: 'Build the client UI, interactions and responsive layout.',
      acceptance: 'App builds, typecheck passes, key journeys work in a browser.',
      role: 'frontend',
      phase: 'build',
      dependsOnKeys: deps
    }))
    build.push(add({
      key: 'integration',
      title: 'Integrate client, API and middleware',
      description: 'Wire auth, validation and service calls between the layers.',
      acceptance: 'Client talks to the real API; failures surface as real error states.',
      role: 'integration',
      phase: 'integration',
      dependsOnKeys: build.slice()
    }))
  } else if (p.category === 'desktop' || p.category === 'mobile' || p.category === 'game') {
    build.push(add({
      key: 'application',
      title: `Build the ${p.label}`,
      description: `Implement the application shell, screens, state and core interactions for this ${p.label}.`,
      acceptance: 'App builds and launches; the core journey works end to end.',
      role: 'frontend',
      phase: 'build',
      dependsOnKeys: deps
    }))
    build.push(add({
      key: 'integration',
      title: 'Wire platform services and packaging',
      description: 'Connect persistence, native/process APIs and the production build pipeline.',
      acceptance: 'Packaged build runs and reads/writes real data.',
      role: 'integration',
      phase: 'integration',
      dependsOnKeys: build.slice()
    }))
  } else if (p.category === 'backend' || p.category === 'infra') {
    build.push(add({
      key: 'backend',
      title: 'Implement the service and its interfaces',
      description: 'Implement business logic, endpoints, persistence, validation and configuration.',
      acceptance: 'Service runs, endpoints answer real requests, inputs validated at the boundary.',
      role: 'backend',
      phase: 'build',
      dependsOnKeys: deps
    }))
  } else if (p.category === 'ai') {
    build.push(add({
      key: 'model',
      title: 'Implement the model layer and data flow',
      description: 'Wire the model/provider, prompts, retrieval and the application flow around it.',
      acceptance: 'A real call returns a real result; failures and limits handled.',
      role: 'backend',
      phase: 'build',
      dependsOnKeys: deps
    }))
  } else if (p.category === 'automation') {
    build.push(add({
      key: 'automation',
      title: 'Implement the utility and its entry point',
      description: `Build the runnable utility for: ${instruction}. Working code, not a description.`,
      acceptance: 'The command runs from a clean shell and produces the documented output.',
      role: 'backend',
      phase: 'build',
      dependsOnKeys: deps
    }))
  } else if (p.category === 'data') {
    build.push(add({
      key: 'pipeline',
      title: 'Implement the data pipeline',
      description: 'Ingest, transform and validate the data with reproducible run commands.',
      acceptance: 'Pipeline runs on the real dataset and produces the expected output.',
      role: 'backend',
      phase: 'build',
      dependsOnKeys: deps
    }))
    build.push(add({
      key: 'visualisation',
      title: 'Build the data views',
      description: 'Present the results: tables, charts or a report backed by real data.',
      acceptance: 'Views render real values, not placeholders.',
      role: 'frontend',
      phase: 'build',
      dependsOnKeys: deps
    }))
  } else if (p.category === 'design') {
    build.push(add({
      key: 'design-build',
      title: 'Produce the design and an interactive prototype',
      description: 'Deliver the visual design, tokens and a working prototype of the key screens.',
      acceptance: 'Prototype opens in a browser and covers the agreed screens.',
      role: 'designer',
      phase: 'build',
      dependsOnKeys: deps
    }))
  } else if (p.category === 'document' || p.category === 'research') {
    build.push(add({
      key: 'document',
      title: 'Write the deliverable',
      description: `Produce the actual ${p.label} as a file in the workspace, structured and complete.`,
      acceptance: 'Deliverable file exists, is readable and covers the brief with no invented facts.',
      role: 'researcher',
      phase: 'build',
      dependsOnKeys: deps
    }))
  } else if (p.category === 'marketing') {
    build.push(add({
      key: 'marketing',
      title: 'Deliver the marketing work',
      description: 'Produce the audit, metadata, content structure and machine-readable improvements requested.',
      acceptance: 'Deliverable exists and every claim is backed by the real site or content.',
      role: 'seo',
      phase: 'seo',
      dependsOnKeys: deps
    }))
  } else if (p.category === 'qa') {
    build.push(add({
      key: 'tests',
      title: 'Build the test suite',
      description: 'Write the automated tests, run them, and report real results.',
      acceptance: 'Tests run in the workspace and the output is recorded.',
      role: 'qa',
      phase: 'qa',
      dependsOnKeys: deps
    }))
  }

  if (website && build.length && ['web', 'saas', 'backend', 'ai'].includes(p.category)) {
    build.push(add({
      key: 'security',
      title: 'Security audit and fixes',
      description: 'Audit secrets, auth, access rules, input validation, injection, headers and dependencies; fix critical and high findings.',
      acceptance: 'docs/security-review.md lists every finding with severity and location; critical and high ones are fixed and re-checked.',
      role: 'security',
      phase: 'review',
      dependsOnKeys: build.slice()
    }))
  }

  const reviewDeps = build.length ? build : [arch]
  const review = add({
    key: 'review',
    title: 'Review the delivered work',
    description: 'Check the deliverable against the requirements, conventions and the brief.',
    acceptance: 'Verdict recorded with concrete findings; blockers listed if rejected.',
    role: 'reviewer',
    phase: 'review',
    dependsOnKeys: reviewDeps
  })

  let tail = review
  if (CODE_CATEGORIES.has(p.category) || p.category === 'document') {
    const qa = add({
      key: 'qa',
      title: p.visual ? 'Test the integrated build' : 'Verify the deliverable end to end',
      description: p.visual
        ? 'Exercise the critical journeys, error paths and responsiveness on the real build.'
        : 'Run the deliverable the way a user would and record real output.',
      acceptance: 'Test evidence recorded; defects reported with reproduction steps.',
      role: 'qa',
      phase: 'qa',
      dependsOnKeys: [review]
    })
    tail = add({
      key: 'fix',
      title: 'Fix defects found in review and testing',
      description: 'Resolve every blocking defect, smallest correct fix, regression test where practical.',
      acceptance: 'Blocking defects closed and re-verified.',
      role: 'fixer',
      phase: 'fix',
      dependsOnKeys: [qa]
    })
  }

  const skipped: string[] = []
  if (p.seo) {
    tail = add({
      key: 'seo',
      title: 'Apply technical SEO and answer-engine optimisations',
      description: 'Metadata, sitemap, robots, structured data and machine-readable content.',
      acceptance: 'Metadata and structured data verified in real output.',
      role: 'seo',
      phase: 'seo',
      dependsOnKeys: [tail]
    })
    tail = add({
      key: 'aeo',
      title: 'Improve AEO and GEO discoverability',
      description: 'Entity consistency, factual structure and crawlable answer content.',
      acceptance: 'Content structure verified; no fabricated claims.',
      role: 'aeo',
      phase: 'seo',
      dependsOnKeys: [tail]
    })
  } else if (p.visual) {
    skipped.push('SEO/AEO (not requested)')
  }
  if (p.deploy) {
    tail = add({
      key: 'deploy',
      title: 'Prepare and run the production deployment',
      description: 'Preflight checks, production build, deployment and live verification.',
      acceptance: 'Live URL verified with real requests; owner approved the deploy.',
      role: 'deployment',
      phase: 'deploy',
      dependsOnKeys: [tail]
    })
  } else {
    skipped.push('deployment (no deployment implied)')
  }

  return {
    summary: `${p.label}: ${instruction}`,
    tasks,
    source: 'heuristic',
    skipped
  }
}

const ROLE_ALIASES: Record<string, string> = {
  pm: 'orchestrator',
  manager: 'orchestrator',
  orchestration: 'orchestrator',
  research: 'researcher',
  'ux': 'designer',
  'ui': 'designer',
  'ui/ux': 'designer',
  'ui-ux': 'designer',
  'design': 'designer',
  'dev': 'frontend',
  'developer': 'frontend',
  'coder': 'frontend',
  'engineer': 'frontend',
  'software engineer': 'frontend',
  'full stack': 'frontend',
  'fullstack': 'frontend',
  'front-end': 'frontend',
  'front end': 'frontend',
  'back-end': 'backend',
  'back end': 'backend',
  'middleware': 'integration',
  'integrations': 'integration',
  'code review': 'reviewer',
  'reviewer': 'reviewer',
  'bug fixer': 'fixer',
  'bug-fixer': 'fixer',
  'debugger': 'fixer',
  'tester': 'qa',
  'testing': 'qa',
  'seo/aeo': 'seo',
  modes: 'seo',
  'aeo/geo': 'aeo',
  'geo': 'aeo',
  'deploy': 'deployment',
  'devops': 'deployment',
  'ops': 'deployment',
  'monitor': 'monitoring',
  'sre': 'monitoring',
  'db': 'database',
  'dba': 'database',
  'database engineer': 'database',
  'appsec': 'security',
  'security engineer': 'security',
  'secops': 'security'
}

/** Resolve a model's role label to a real roster role. Never silently becomes the orchestrator. */
export function normalizeRole(raw: string, valid: string[]): string {
  const key = raw.trim().toLowerCase()
  if (valid.includes(key)) return key
  const alias = ROLE_ALIASES[key]
  if (alias && valid.includes(alias)) return alias
  // substring guesses: "senior backend engineer" -> backend, "frontend dev" -> frontend
  const guess = ['database', 'security', 'frontend', 'backend', 'designer', 'qa', 'reviewer', 'researcher', 'fixer', 'integration', 'seo', 'aeo', 'deployment', 'monitoring', 'architect']
  const bySubstring = guess.find((role) => valid.includes(role) && key.includes(role))
  if (bySubstring) return bySubstring
  // never hand a work task to the planner itself when any worker role exists, nor to a specialist when the general agent can take it
  return valid.includes('assistant') ? 'assistant' : valid.includes('frontend') ? 'frontend' : valid.find((role) => role !== 'orchestrator') ?? valid[0]
}

/**
 * Prepare a heuristic plan for a roster: keep security and SEO work only when
 * that role is enabled, and drop it when the owner switched it off. Other roles
 * are normalized onto the roster. AI-search work falls to the SEO agent. Whatever
 * waited for a dropped task waits for what that task was waiting for.
 */
export function applyHeuristicRoles(plan: Plan, validRoles: string[]): Plan {
  const roleOf = (role: string) => role === 'aeo' && !validRoles.includes('aeo') ? 'seo' : role
  const kept = { ...plan, tasks: [...plan.tasks] }
  dropTasks(kept, plan.tasks.filter((t) => ['security', 'seo', 'aeo'].includes(t.role) && !validRoles.includes(roleOf(t.role))))
  return { ...kept, tasks: kept.tasks.map((t) => ({ ...t, role: normalizeRole(roleOf(t.role), validRoles) })) }
}

/** Take tasks out of a plan. Whatever waited for one now waits for what that one was waiting for. */
export function dropTasks(plan: Plan, out: PlannedTask[]) {
  const dropped = new Map(out.map((t) => [t.key, t.dependsOnKeys]))
  const live = (keys: string[], seen = new Set<string>()): string[] => [...new Set(keys.flatMap((k) => {
    if (!dropped.has(k)) return [k]
    if (seen.has(k)) return []
    return live(dropped.get(k)!, new Set(seen).add(k))
  }))]
  plan.tasks = plan.tasks.filter((t) => !dropped.has(t.key)).map((t) => ({ ...t, dependsOnKeys: live(t.dependsOnKeys) }))
}

/** The planner's explicit answer that no installed skill fits a task. An empty list only means it did not say. */
export const NO_SKILL = 'none'

/** A task's skills: installed ids only, `['none']` when the planner said none fit, nothing when it gave no usable answer. */
function plannedSkills(raw: unknown, installed?: string[]): { skills?: string[] } {
  if (!Array.isArray(raw)) return {}
  const named = raw.filter((s): s is string => typeof s === 'string').map((s) => s.trim())
  const ids = named.filter((s) => s !== NO_SKILL && (!installed || installed.includes(s))).slice(0, 3)
  if (ids.length) return { skills: ids }
  return named.includes(NO_SKILL) ? { skills: [NO_SKILL] } : {}
}

/** Parse a model's JSON plan defensively: models wrap it in prose or fences. */
/**
 * A long answer from a model sometimes misses one closing bracket. Put missing ones back.
 * Null when the text stops inside a string or a list: that answer was cut off, and half a
 * plan must not pass for a whole one.
 */
function closeJson(text: string): string | null {
  const open: string[] = []
  let out = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]!
    if (quoted) {
      if (c === '\\') { out += c + (text[++i] ?? ''); continue }
      if (c === '"') quoted = false
    } else if (c === '"') quoted = true
    else if (c === '{') open.push('}')
    else if (c === '[') open.push(']')
    else if (c === '}' || c === ']') {
      if (!open.includes(c)) continue
      while (open.at(-1) !== c) out += open.pop()
      open.pop()
    }
    out += c
  }
  return quoted || open.includes(']') ? null : out + open.reverse().join('')
}

function readPlan(text: string): Record<string, unknown> {
  try { return JSON.parse(text) as Record<string, unknown> } catch (error) {
    const closed = closeJson(text)
    if (!closed) throw error
    const parsed = JSON.parse(closed) as Record<string, unknown>
    // With the bracket of "analysis" missing, everything after it lands inside it.
    return parsed.tasks ? parsed : { ...(parsed.analysis as object | undefined), ...parsed }
  }
}

/**
 * `tailorable` are catalogue roles nobody fills yet: the plan may describe its own version of them.
 */
export function parsePlanAnswer(raw: string, validRoles: string[], skillIds?: string[], tailorable: string[] = []): Plan | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw)
  const candidate = fenced?.[1] ?? raw
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) return null
  try {
    const parsed = readPlan(candidate.slice(start, end + 1)) as {
      summary?: string
      analysis?: { requirements?: unknown }
      ideSuggestions?: unknown
      /** R13: specialists this brief needs that the project does not have yet. */
      team?: unknown
      tasks?: Array<{
        title?: string
        description?: string
        acceptance?: string
        role?: string
        phase?: string
        difficulty?: string
        skills?: unknown
        verify?: unknown
        covers?: unknown
        dependsOn?: string[] | string
        dependsOnKeys?: string[] | string
      }>
    }
    if (!Array.isArray(parsed.tasks) || parsed.tasks.length === 0) return null
    // R13: the team is decided from the brief. New specialists are validated first
    // so a task can be scheduled on one that does not exist yet.
    const team = checkTeam(parsed.team, validRoles.filter((r) => !tailorable.includes(r)), skillIds ?? [])
    const roles = [...validRoles, ...team.map((t) => t.role)]
    const tasks: PlannedTask[] = []
    /** Model-provided key/title -> our generated key, so dependencies survive renaming. */
    const aliases = new Map<string, string>()
    parsed.tasks.slice(0, 24).forEach((t, index) => {
      const title = String(t.title ?? '').trim()
      if (!title) return
      const key = `t${index + 1}`
      // models emit either spelling; accept both
      const rawDeps = t.dependsOn ?? t.dependsOnKeys
      const dependsRaw = Array.isArray(rawDeps) ? rawDeps : rawDeps ? [rawDeps] : []
      const rawKey = String((t as { key?: unknown }).key ?? '').trim()
      if (rawKey) aliases.set(rawKey.toLowerCase(), key)
      aliases.set(title.toLowerCase(), key)
      const declared = String(t.role ?? 'frontend').trim().toLowerCase()
      const taskRole = roles.includes(declared) ? declared : normalizeRole(declared, validRoles)
      tasks.push({
        key,
        title: title.slice(0, 160),
        description: String(t.description ?? title).slice(0, 2000),
        acceptance: String(t.acceptance ?? 'Deliverable exists and is verifiable.').slice(0, 600),
        role: taskRole,
        phase: (String(t.phase ?? 'build').toLowerCase() as Phase) ?? 'build',
        dependsOnKeys: dependsRaw.map((d) => String(d)),
        ...(['low', 'medium', 'high'].includes(String(t.difficulty).toLowerCase()) ? { difficulty: String(t.difficulty).toLowerCase() as Difficulty } : {}),
        ...((typeof t.verify === 'boolean' ? t.verify : String(t.difficulty).toLowerCase() === 'high') ? { verify: true } : {}),
        ...plannedSkills(t.skills, skillIds)
      })
    })
    if (!tasks.length) return null
    // remap dependsOn values (model may emit keys, titles or indices)
    const byKey = new Map(tasks.map((t) => [t.key, t]))
    for (const task of tasks) {
      task.dependsOnKeys = task.dependsOnKeys
        .map((d) => {
          const ref = d.trim().toLowerCase()
          if (byKey.has(ref)) return ref
          const aliased = aliases.get(ref)
          if (aliased) return aliased
          const n = /^t(\d+)$/.exec(ref)
          if (n && byKey.has(`t${n[1]}`)) return `t${n[1]}`
          const match = tasks.find((c) => ref.length > 3 && c.title.toLowerCase().includes(ref))
          return match?.key ?? null
        })
        .filter((v): v is string => Boolean(v) && v !== task.key)
    }
    const listed = parsed.analysis?.requirements
    const covered = new Set(parsed.tasks.slice(0, 24).flatMap((t) => (Array.isArray(t.covers) ? t.covers.map(Number) : [])))
    // No numbers at all means the model skipped the field, not that nothing is built.
    const uncovered = (covered.size && Array.isArray(listed) ? listed : [])
      .flatMap((r, i) => (typeof r === 'string' && !covered.has(i + 1) ? [r.slice(0, 120)] : []))
    // The last task sees everything the others made, so it closes the gaps without another planner call.
    if (uncovered.length) tasks[tasks.length - 1].description += `\n\nAlso in the owner's brief and in no other task. Do each one, or say plainly what stops you. Where a line rules something out, check that nobody built it:\n${uncovered.map((u) => `- ${u}`).join('\n')}`
    // One agent handed most of a long brief runs out of time; the planner is asked to split it.
    const wanted = Array.isArray(listed) ? listed.length : 0
    const crowded = parsed.tasks.find((t) => wanted >= 12 && Array.isArray(t.covers) && new Set(t.covers.map(Number).filter((n) => n >= 1 && n <= wanted)).size > wanted * 2 / 3)
    const ideSuggestions = (Array.isArray(parsed.ideSuggestions) ? parsed.ideSuggestions : [])
      .filter((x): x is { url: string; reason?: unknown } => typeof x?.url === 'string' && /^https:\/\/[^\s]+$/.test(x.url))
      .slice(0, 2)
      .map((x) => ({ url: x.url.slice(0, 300), reason: String(x.reason ?? '').slice(0, 200) }))
    return {
      summary: String(parsed.summary ?? 'Planned by orchestrator').slice(0, 600),
      tasks,
      source: 'model',
      skipped: [],
      ...(team.length ? { team } : {}),
      ...(uncovered.length ? { uncovered } : {}),
      ...(crowded ? { crowded: String(crowded.title ?? '').slice(0, 160) } : {}),
      ...(ideSuggestions.length ? { ideSuggestions } : {})
    }
  } catch {
    return null
  }
}

/**
 * In a folder with no code yet, one task sets the project up and the others that write code wait
 * for it. Started together, each makes its own package.json and config, and they clash on merging.
 * Returns the task that goes first, or null when nothing had to change.
 */
export function foundationFirst(plan: Plan, writes: (role: string) => boolean): PlannedTask | null {
  const starts = plan.tasks.filter((t) => !t.dependsOnKeys.length && !isDesignRole(t.role) && writes(t.role))
  if (starts.length < 2) return null
  const base = starts.find((t) => /\b(foundation|scaffold\w*|skeleton|runnable|set ?up the (project|app|repo)|package\.json)\b/i.test(`${t.title} ${t.description}`)) ?? starts[0]
  for (const t of starts) if (t !== base) t.dependsOnKeys = [base.key]
  return base
}

const isDesignRole = (role: string) => /(^|-)design(er)?(-|$)/.test(role)

const DESIGNER: TeamMember = {
  role: 'designer',
  name: 'Designer',
  title: 'Visual Designer',
  objective: 'Decide how this brand looks before anyone builds a page.',
  instructions: `You decide the look and write it down in ${DESIGN_SYSTEM_PATH}; you do not build pages. Pick one clear idea that belongs to this business and let type, colour, spacing and layout follow from it. Name the layout of each page section, and say which stock patterns to avoid (three equal cards, a small capitals line above every heading, one centred column all the way down). Invent no facts about the business.`,
  skills: [],
  tier: 'medium',
  writesCode: true
}

/**
 * A new product people look at gets its look decided first. Left to the planner this was often
 * skipped, and the first builder made up a stock template that every later page then copied.
 * Returns true when a design task was added.
 */
export function designFirst(plan: Plan, brief: string): boolean {
  const theirs = plan.tasks.find((t) => isDesignRole(t.role))
  if (theirs) {
    const named = theirs.role
    // One name for the job, so its research, its check and its document apply whatever the planner called it.
    if (named !== 'designer' && !plan.tasks.some((t) => t.role === 'designer')) {
      for (const t of plan.tasks) if (t.role === named) t.role = 'designer'
      for (const m of plan.team ?? []) if (m.role === named) m.role = 'designer'
    }
    if (!theirs.dependsOnKeys.length) for (const t of plan.tasks) if (t !== theirs && !t.dependsOnKeys.length) t.dependsOnKeys = [theirs.key]
    return false
  }
  if (plan.source !== 'model' || !classifyBrief(brief).visual) return false
  const key = 'design-system'
  for (const t of plan.tasks) {
    if (!t.dependsOnKeys.length) t.dependsOnKeys = [key]
    // Written before the look was decided, so a task may still name colours or fonts of its own.
    t.description += `\nWhere this text and ${DESIGN_SYSTEM_PATH} differ about colours, fonts or layout, follow ${DESIGN_SYSTEM_PATH}.`
  }
  plan.tasks.unshift({
    key,
    title: 'Decide the look and write the design system',
    description: `Write ${DESIGN_SYSTEM_PATH} for this project: the visual idea, colours, type, spacing, components with their states, and how each page is laid out on a phone and on a computer. The others build from it and read all of it, so keep it under 1,800 words: give each value once, put states in one table, and describe a layout in a few lines, without finished markup or CSS beyond one block of tokens.`,
    acceptance: `${DESIGN_SYSTEM_PATH} settles colours, fonts, a spacing scale, button states (hover, focus, disabled), phone and desktop layout, and a reduced-motion rule.`,
    role: 'designer',
    phase: 'design',
    dependsOnKeys: [],
    difficulty: 'medium'
  })
  if (!plan.team?.some((m) => m.role === 'designer')) plan.team = [...(plan.team ?? []), DESIGNER]
  return true
}

/** Topological order with a stable tie-break so the UI never flickers. */
export function orderTasks<T extends { key: string; dependsOnKeys: string[] }>(tasks: T[]): T[] {
  const remaining = [...tasks]
  const done = new Set<string>()
  const out: T[] = []
  let guard = 0
  while (remaining.length && guard < 500) {
    guard += 1
    let progressed = false
    for (let i = 0; i < remaining.length; i += 1) {
      const task = remaining[i]
      if (task.dependsOnKeys.every((d) => done.has(d))) {
        out.push(task)
        done.add(task.key)
        remaining.splice(i, 1)
        progressed = true
        break
      }
    }
    if (!progressed) {
      // cycle or dangling dependency: keep the rest in declaration order
      out.push(...remaining)
      break
    }
  }
  return out
}

/**
 * Installed skills whose id or description share the most words with the brief,
 * so the planner sees a short relevant list instead of hundreds of entries.
 * shortcut: plain word overlap, upgrade to embeddings if picks get noisy.
 */
export function pickSpecialists<T extends { id: string; description: string }>(brief: string, skills: T[], limit = 20): T[] {
  const words = new Set(brief.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [])
  if (!words.size) return []
  return skills
    .map((s) => {
      const text = `${s.id} ${s.description}`.toLowerCase()
      return { s, score: [...words].filter((w) => text.includes(w)).length }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.s)
}

/** Most installed skills the planner reads; at about 35 tokens a line, this is paid once per plan. */
const SKILL_MENU = 60

/**
 * The skills the planner chooses from by meaning: those sharing words with the brief first, then
 * the rest while there is room, because "words fly in as you scroll" shares none with GSAP.
 * shortcut: past SKILL_MENU installed skills, one that shares no word with the brief may be left out; upgrade to embeddings then.
 */
export function skillMenu<T extends { id: string; description: string }>(brief: string, skills: T[], limit = SKILL_MENU): T[] {
  const matching = pickSpecialists(brief, skills, limit)
  return [...matching, ...skills.filter((s) => !matching.includes(s))].slice(0, limit)
}

export interface PlanningPromptInput {
  name: string
  path: string
  instruction: string
  /** "role (Title), ..." for every plannable role except the orchestrator. */
  roles: string
  /** "- id: description" lines for the installed skills on offer; '' for none. */
  specialists: string
  memoryBlock: string
  researchBlock?: string
  /** Which of the owner's hosting accounts are connected; '' when none. */
  hosting?: string
  website: boolean
}

/** The planner prompt. Pure, so the promptfoo evals (evals/planner) test the exact text the studio sends. */
export function planningPromptText(input: PlanningPromptInput): string {
  return `You are the Conductor of a real software project: you design the agents and their work. There is no fixed team. Respond with JSON only, no prose.

Project: ${input.name}
Workspace: ${input.path}
Brief from the owner: ${input.instruction}

Known roles (role key and title): ${input.roles}

Rules:
- Think in this order and write it down in "analysis": how complex is the brief, which separate capabilities does it need, how many agents is that. Never add an agent to have more of them.
- When one general agent can do the whole brief, plan one task with role "assistant" and leave "team" out.
- Otherwise design one agent in "team" for each capability you listed, and give every task to the agent made for it. A plan with two or more tasks never uses "assistant". Each agent gets a role key that names its job (for example "orders-api"), a title, a one-line objective, and instructions written for this project: what it always does, what it never does, the facts it needs. At most 8. When a known role is the capability you need, use its key, and still describe it in "team" for this project.
- tier: how strong a model the agent needs. writesCode: false for agents that only research or check; they cannot change files, so their answer is their deliverable. tries: 1 or 2 when repeating is pointless, otherwise leave it out.
- dependsOn lists only tasks whose files or answer this task cannot start without. Everything else runs at the same time: when the brief already fixes an interface, both sides of it start together. When the workspace has no code yet, one task sets the project up (manifest, config, app shell) and every other task that writes code depends on it. Two tasks that run at the same time never change the same file.
- Agents also see the owner's brief, but each description still names the exact files, routes, fields and names from the brief that are its part. Never rename, drop or reinvent anything the owner specified. Name no framework or package version the owner did not name.
- Pass on the look the owner asked for in their words. Never add a colour, theme, style or feature of your own: what they left open is the agent's to decide.
- Missing photos or text never mean planning placeholders: the agent makes finished drawings, patterns or type layouts that suit the client, good enough to publish.
- The task that builds the first page decides how everything looks: difficulty "high", for an agent whose instructions describe the mood the owner asked for and one idea that belongs to this client only.
- For every form, say where its answers go: a server in this plan, or a ready-written WhatsApp message or email to the owner.
- verify: true when a mistake would be costly or hard to see (money, sign-in, user data, a contract others build on, tricky logic), and always for a security task that may change code: it does not check itself. An independent reviewer then checks that task before anything builds on it. Otherwise false. Do not plan review tasks yourself.
- Every task must have testable acceptance criteria.
- When the brief leaves an interface open, one task defines it first and the agents on both sides wait for it.
- Cover the whole brief. In "analysis" list under "requirements" every module, feature, integration and safeguard the owner named. Each task's "covers" gives the numbers (1 is the first in that list) of the ones it builds. Every number is covered; a task that only designs, reviews or connects does not cover it.
- A brief can be a sales document. What it charges the client for building or maintaining the product, its commercial notes, slogans and promised benefits are not features: leave them out of the tasks and of "requirements".
- What the owner rules out ("no deployment", "not in this build") is a limit, not a requirement: keep it out of "requirements" and tell each task it touches.
- Every screen's data has a builder too: some task writes the tables, routes, permission checks and background jobs behind it, not only the contract for them.
- When the brief names many modules, the first task builds what they share: database schema, sign-in, roles and permissions, audit log, app shell and look. Each later task then builds two or three modules that share data completely, from routes to screens, small enough for one agent to finish and test. No task holds all screens or the whole server.
- Size the plan to the brief. A small edit or fix (a typo, a colour, a rename, one bug) is one task for one agent. Larger work ends with one task that runs the finished result end to end and fixes what fails. Plan deployment only when the brief asks for it.
${input.website ? '- This is a client website. Make sure the plan covers, as far as the brief needs it: facts about the client, structure and content, design direction, the pages, stored data, forms and sign-in security, and search visibility. You decide which agents do that.\n' : ''}- dependsOn uses the task "key" values you define (t1, t2, ...).
- 1 to 12 tasks. Each description is an instruction to a worker, concrete and self-contained.
- Do not include a task for the owner. Do not plan tasks that only commit, push or run tests the brief did not ask for.
- difficulty: "low" for small or mechanical work (copy, docs, simple pages, renames), "high" for architecture, tricky logic, security or review, otherwise "medium". Ordinary modules (lists, forms, records, dashboards) on a finished foundation are "medium", however many there are. Low and medium tasks may run on free or cheaper models.
- skills: for every task, the 1 to 3 ids from the skill list below whose purpose fits the work, best first. Judge by meaning, not shared words. The worker reads each one, so leave out near-duplicates. When a listed skill covers a main part of the work (screens, payments, security, animation), name it; ["none"] is only for work no listed skill covers.
- When the brief builds something new with sign-in, user data, forms, payments or a public API, plan one security task after the build. Skip it for small edits.
- ideSuggestions: optional, at most 2 {"url":"https://...","reason":"..."} for a real tool, skill or MCP server the IDE itself lacks that this brief needed. The owner reviews them. Usually [].
${input.hosting ? `\n${input.hosting}\n` : ''}
Installed skills (id: what it does):
${input.specialists || '(none installed)'}

Relevant stored memory:
${input.memoryBlock}
${input.researchBlock ? `\n${input.researchBlock}\n` : ''}
JSON shape:
{"analysis":{"complexity":"small, medium or large","capabilities":["..."],"requirements":["..."]},"summary":"one line","team":[{"role":"payments","name":"Pia","title":"Payments Engineer","objective":"card payments that cannot be taken twice","instructions":"what this specialist always does and never does","tier":"medium","writesCode":true,"skills":["stripe"]}],"tasks":[{"key":"t1","title":"...","description":"...","acceptance":"...","role":"researcher","phase":"research","difficulty":"low","verify":false,"covers":[1],"skills":["none"],"dependsOn":[]}]}
Every role in "tasks" is described in "team", except "assistant" in a plan of one task.`
}
