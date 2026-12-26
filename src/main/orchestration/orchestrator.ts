import { withRules } from '../core/rules'
import { spendBlock, startOfToday, headroom } from './spend'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { EventEmitter } from 'node:events'
import type { Store } from '../core/store'
import type { MemoryService } from '../knowledge/memory'
import type { Credentials } from '../core/credentials'
import { runEngine, isCliEngine, defaultEndpoint, detectProviders, connectorEnv } from '../engines/engines'
import { REVIEW_SYSTEM, buildReviewAsk, parseFollowUp, reviewNotes } from './plannerReview'
import { deliverFiles } from './deliver'
import { Mailbox, parseMessageBlocks } from './mailbox'
import type { CheckpointService } from '../core/checkpoint'
import type { TaskWorktree, WorktreeService } from './worktrees'
import { parseVerdict } from './review'
import { MANDATORY_SKILLS, WEBSITE_ROLES, type Phase } from './roles'
import { scopeToRole, DELIVERABLE_BY_ROLE } from './brief'
import { clarifyPrompt, foldClarifications, parseClarifyAnswer } from './clarify'
import { researchBriefUrls } from './urlResearch'
import { forecastPlan, type BudgetHeadroom, type PlanForecast } from './costEstimate'
import { onlyChecks, outcomeReport, ownerNeeds } from './outcome'
import { profileProject } from '../preview/artifact'
import { runBackgroundChecks } from '../checks/backgroundChecks'
import { applyHeuristicRoles, designFirst, foundationFirst, heuristicPlan, orderTasks, dropTasks, NO_SKILL, parsePlanAnswer, pickSpecialists, planningPromptText, skillMenu, type Plan } from './planner'
import { reasoningFor, type TeamMember } from './team'
import { decisionPrompt, MAX_ADDED_TASKS, MAX_DEPTH, MAX_TRIES, parseAgentRequests, parseDecision, REQUEST_HELP, REVIEWER, TIER_LIMITS, type AgentRequest, type Decision } from './lifecycle'
import { breakCycles, failureSignature, mostNeededFirst, promotable, verifiedOutput } from './queue'
import { freeHint } from './planning'
import { approvalTransition } from './approval'
import { billing, routeModel, routeModels, escalateModels, escalationReason, allowanceSpent, failureScope, type RouteChoice } from './routing'
import { newId } from '../core/store'
import { redact } from '../core/redact'
import { IntelligenceEngine } from '../knowledge/intelligence'
import { CodeGraph } from '../knowledge/codegraph'
import { checklistBlock } from '../../shared/checklists'
import { projectDocsBlock, writeBuildGuide, writeProjectDocs } from './projectDocs'
import { unbuiltPages } from '../checks/plannedPages'
import { PROMPT_SYSTEM } from './planning'
import { tickChangeSpec, writeChangeSpec } from './changeSpec'
import { scanProject } from '../checks/securityScan'
import { scanComplianceProject } from '../checks/complianceScan'
import { securityDigest, SECURITY_CHECKLIST, type SecurityReport } from '../../shared/security'
import { complianceDigest, isJurisdiction } from '../../shared/compliance'
import { readiness, verifyProject, verificationLine } from '../checks/verify'
import { gateProblems, isPublicSite, newProblems, type GateProblems } from '../checks/qualityGates'
import { designSystemGaps, readDesignSystem } from '../checks/designGate'
import { agentBrowserHelp, BROWSER_FILE, extractBrowserChecks, runAgentBrowser } from '../checks/agentBrowser'
import { moliFetch } from '../preview/moli'
import { designKitBlock } from '../../shared/designKit'
import { methodBlock } from '../../shared/methods'
import { fitPrompt, promptCharBudget } from '../../shared/promptBudget'
import { deriveProfile } from '../../shared/routing'
import { BUILD_ONLY, FRONTIER_CLI, leadCandidates, workerPool } from '../../shared/team'
import { squeezeOutput } from './squeeze'
import { designResearchBlock } from '../../shared/designResearch'
import { visualQa, type VisualQaResult, type VisualQaBrowser } from '../checks/visualQa'
import { a11yDigest, type A11yReport } from '../../shared/a11y'
import { IMPROVE_SYSTEM, improveRequirement } from './promptImprove'
import { compileContext, contextLine, type ContextCode } from './context'
import { matchSkills, MAX_TASK_SKILLS, skillBlocked } from '../extensions/skillMatch'
import { checkFailure, execCaptureTool, runChecks } from '../checks/checkGate'
import { ensurePackages } from '../checks/dependencies'
import { stopStrays } from './strays'
import type { ReviewCrash, ReviewServer } from '../preview/preview'
import { selfRepair, withGates, withPages, withVisual, type RepairPorts, type RepairReport } from './repair'
import { leanGate, leanFailure, porcelainPaths, type LeanReport } from '../checks/leanGate'
import { findModels } from '../checks/threeD'
import { threeDGuidance, wants3D } from '../../shared/threeD'
import type { AppSettings,
  AgentCharter,
  Clarification,
  Agent,
  RunProfile,
  AssignPromptInput,
  Assignment,
  CostForecastView,
  EngineKind,
  Job,
  ModelOption,
  Project,
  ProviderConfig,
  ReasoningEffort,
  RoutingMode,
  SessionRecord,
  Task
} from '../../shared/types'
import { ENGINE_LABELS, LOCAL_API_ENGINES } from '../../shared/types'

const exec = promisify(execFile)

export interface OrchestratorDeps {
  store: Store
  codeGraph?: CodeGraph
  memory: MemoryService
  creds: Credentials
  emit: EventEmitter
  notify: () => void
  /** Discovered models, used only when the owner turned routing on. */
  models: () => ModelOption[]
  providerConfigs: () => ProviderConfig[]
  /** Pre-run snapshots; optional so tests can run without Git. */
  checkpoints?: CheckpointService
  /** Per-task Git worktrees for parallel code tasks; optional so tests can run without Git. */
  worktrees?: WorktreeService
  /** Path of the MCP servers file for Claude Code workers, or '' when none are enabled. */
  mcpConfig?: (filter?: string[]) => string
  /** The project's running preview URL, if any, so browser-capable workers can test it. */
  previewUrl?: (projectId: string) => string | null
  /** Approved architecture, docs and installed skills for the planner; '' when none approved. */
  prepBlock?: (projectId: string) => string
  /** Add built-in-list skills the work calls for; returns the ids added. */
  findSkills?: (projectId: string, instruction: string) => Promise<string[]>
  /** Record a tool the Conductor suggests for the IDE itself, as a proposal the owner reviews. */
  proposeTool?: (url: string, reason: string) => void
  /** Serve the project when it is a plain static site; does nothing for anything that must run code. */
  openStatic?: (project: Project) => Promise<void>
  /** Run a task's own copy of the app while its pages are reviewed, or say why it cannot be shown. */
  openForReview?: (root: string) => Promise<ReviewServer | ReviewCrash | string>
  /** What award-level sites in this niche are built from; '' when it cannot be read. */
  studyDesign?: (idea: string) => Promise<string>
  /** Sandboxed browser for the visual QA loop; optional so tests can run without Electron. */
  browser?: VisualQaBrowser
  /** Runtime accessibility audit of the rendered preview; optional for the same reason. */
  a11yAudit?: (projectId: string, url?: string) => Promise<A11yReport>
}

const STAR = '*'

/** Worker output cap, the larger cap a continuation gets, and how many are allowed. */
const WORKER_MAX_TOKENS = 16000
/** Specialists are marked in their persisted instructions, so no schema change is needed. */
const SPECIALIST_MARK = "\n\nYou are the project's "
export const isSpecialist = (a: Pick<Agent, 'instructions'>) => a.instructions.includes(SPECIALIST_MARK)
const WORKER_RETRY_TOKENS = 32000
/** Browser steps a terminal agent left in its scratch folder, as the block an answer would hold. */
const readSteps = (cwd: string) => {
  try { return `=== BROWSER ===\n${readFileSync(join(cwd, BROWSER_FILE), 'utf8').trim()}\n=== END BROWSER ===` } catch { return null }
}

/**
 * The last try may run on the owner's own plan, where every tool step sends the whole conversation
 * again. Work that already landed needs a short repair; work that never landed gets room to be done.
 * shortcut: Codex and Claude Code are stopped at the limit; Gemini is only told it, its command has no such option.
 */
const lastTryLimit = (landed: boolean) => landed ? 12 : 30
const lastTryNote = (landed: boolean) => `## This is the last try, and it is short
You have ${lastTryLimit(landed)} tool steps, then the session ends and your files are checked as they are.
${landed ? 'Earlier attempts did most of this task and their work is in this folder. Fix only what the review or the failed check above names; do not rebuild, restyle or re-check the rest.' : 'Earlier attempts were not accepted, so their work is not in this folder. Build what the task asks and nothing more.'}
Read the files you need in one command, make the edits, run one quick check. Declared packages are installed, and Ventriee runs the build itself afterwards.`
const WORKER_CONTINUATIONS = 2

/**
 * Ask for the rest of an answer that ran out of room. Repeating the original prompt
 * hits the same wall at the same place: run #20 retried a designer at 16000 then
 * 32000 and both attempts were cut off, because the answer is longer than one reply.
 *
 * The continuation resumes at the exact character where the answer stopped instead of
 * re-sending the open file. Run #21 showed why re-sending cannot work: a single file
 * bigger than one reply restarts from its first line every round, so the answer grew
 * to 112k characters and was still unfinished, because each round had to pay for the
 * whole file again before adding anything. Appending only the new part is additive.
 *
 * shortcut: a break that lands mid-line loses that line's leading whitespace, because
 * replies are trimmed (engines.ts returns text.trim()). Fine for CSS/TS/JSON/HTML,
 * where indentation is cosmetic; if a Python worker ever matters, re-send the marker
 * line approach instead.
 */
function continuePrompt(base: string, sofar: string): string {
  return `${base}

## Continue the same answer, do not start over

Your previous reply was cut off by the output limit, mid-answer. These are its last characters (the studio already has everything before them):

--- BEGIN YOUR LAST WORDS ---
${sofar.slice(-1200)}
--- END YOUR LAST WORDS ---

Resume exactly where it stopped. Do not repeat text from before the cut. If you are continuing a line that had leading whitespace (indentation), reproduce that exact whitespace before your first character.

Resume at exactly the point where that text ends:
- Your reply begins with the characters that come immediately after those last words. Continue the same sentence, line or file.
- Never repeat, re-send or re-open anything you already wrote. Do not print a === FILE: === header for a file that is already open.
- Then finish the file and send any files you had not started yet.
- No preamble, no apology, no summary.`
}

/**
 * Join a continuation onto the answer so far. Two things a model does when told to
 * resume: it continues exactly (append), or it re-echoes the tail it was shown
 * (append, minus the overlap). A model that ignores the instruction and restarts the
 * open file from its header gets the old replace behaviour, so a second `=== FILE: ===`
 * header never ends up buried in a body.
 */
function mergeAnswer(sofar: string, next: string): string {
  const headers = [...sofar.matchAll(/^=+\s*FILE:/gim)].map((m) => m.index ?? 0)
  const ends = [...sofar.matchAll(/^=+\s*END FILE/gim)].map((m) => m.index ?? 0)
  const openAt = headers.length > ends.length ? headers[headers.length - 1] : -1
  const restarts = /^\s*=+\s*FILE:/im.test(next)
  if (openAt >= 0 && restarts) return sofar.slice(0, openAt) + next
  // Drop a repeated tail: the longest suffix of the answer that also opens the
  // continuation. A continuation normally starts with shown text of any length, so
  // the floor is low; it only guards against eating a one- or two-word coincidence.
  const max = Math.min(400, sofar.length, next.length)
  for (let n = max; n >= 8; n--) {
    if (sofar.endsWith(next.slice(0, n))) return sofar + next.slice(n)
  }
  return sofar + next
}

/**
 * Top-level directories each role owns. Two writers may run at once only when
 * their claims share no top-level path; a '*' claim (fixer, deploy) is exclusive.
 * Top-level granularity is deliberate: package.json, tsconfig and lockfiles are
 * shared by everything inside the repo root.
 */
const WRITE_SCOPE: Record<string, string[]> = {
  architect: ['docs'],
  designer: ['docs', 'public', 'styles', 'assets'],
  frontend: ['client', 'web', 'src', 'app', 'pages', 'components', 'public', 'index.html'],
  integration: ['client', 'web', 'src', 'middleware', 'config'],
  backend: ['server', 'api', 'db', 'prisma', 'migrations', 'worker'],
  qa: ['tests', 'e2e', 'test'],
  seo: ['public', 'docs'],
  aeo: ['public', 'docs'],
  fixer: [STAR],
  deployment: [STAR]
}

const scopeFor = (role: string): string[] => WRITE_SCOPE[role] ?? [STAR]
const OWNED_FOLDERS = new Set(Object.values(WRITE_SCOPE).flat())

/** Pipeline phase a role naturally belongs to, for manual assignment. */
const ROLE_PHASE: Record<string, string> = {
  researcher: 'research',
  architect: 'architecture',
  designer: 'design',
  frontend: 'build',
  backend: 'build',
  integration: 'integration',
  reviewer: 'review',
  qa: 'qa',
  fixer: 'fix',
  seo: 'seo',
  aeo: 'seo',
  deployment: 'deploy',
  monitoring: 'monitor',
  orchestrator: 'build'
}

const phaseForRole = (role: string): string => ROLE_PHASE[role] ?? 'build'

/** Longest one plan call may take. */
/** Anything in the folder beyond notes and hidden files. A folder that cannot be read counts as code, so its plan stays as made. */
function hasCode(root: string): boolean {
  try { return readdirSync(root).some((n) => !/^\.|^(docs|node_modules|graphify-out)$|\.(md|txt|pdf)$/i.test(n)) } catch { return true }
}
const PLAN_TIMEOUT_MS = 4 * 60 * 1000

/** One line naming the specialists the plan hired, so a team change is never silent. */
const teamLine = (plan: Plan): string =>
  plan.team?.length
    ? `\nAgents made for this brief:${plan.team.map((m) => `\n- ${m.name}, ${m.title}${m.objective ? `: ${m.objective}` : ''}`).join('')}\n They were made for this job and leave when their work is done.`
    : ''

const topLevel = (p: string) => p.split('/')[0].toLowerCase()

/** Tasks the run could not finish; the same pair decides every job's status. */
/** The owner's cost and privacy rules, as the router takes them. */
const routeLimits = (s: AppSettings) => ({ freeOnly: !s.allowPaidModels, privateOnly: !s.allowTrainingModels })

const needsAttention = (t: Task) => t.status === 'failed' || t.status === 'rework'

const pathsOverlap = (a: string[], b: string[]) =>
  a.some((x) => b.some((y) => x === STAR || y === STAR || topLevel(x) === topLevel(y)))


/** How long a provider or model that failed for good is left out of routing. */
const UNUSABLE_FOR_MS = 30 * 60_000

/** Groq's strongest open model with JSON support; it plans and asks the questions, other models do the work. */
export const GROQ_CONDUCTOR_MODEL = 'openai/gpt-oss-120b'

/** One plain, actionable line for why Groq could not plan; never the key or the raw response. */
function groqFailureLine(err: string): string {
  const status = /HTTP (\d{3})/.exec(err)?.[1]
  if (status === '429') return 'Groq was not used: it reached its rate limit (HTTP 429). Wait a moment before the next run.'
  if (status === '401' || status === '403') return `Groq was not used: it refused your API key (HTTP ${status}). Add a new key in Settings, Engines.`
  if (status) return `Groq was not used: it answered with an error (HTTP ${status}). Try again later.`
  return 'Groq was not used: it could not be reached. Check your internet connection.'
}

const PLAYBOOK_CHARS = 5000
/**
 * The best-fitting skill's own text, for a model that cannot open files: a path is no use to it.
 * Headings are lowered so the skill stays inside its section of the prompt.
 */
export function playbook(skills: Array<{ name: string; path: string }>): string {
  const mandatory: readonly string[] = MANDATORY_SKILLS
  const best = skills.find((s) => !mandatory.includes(s.name))
  if (!best) return ''
  let text: string
  try { text = readFileSync(join(best.path, 'SKILL.md'), 'utf8').replace(/^---[\s\S]*?\n---\r?\n?/, '').replace(/^#+ /gm, '### ').trim() } catch { return '' }
  return text ? `\n\nYou cannot open files, so here is ${best.name}. Follow it where it fits this task:\n${text.slice(0, PLAYBOOK_CHARS)}${text.length > PLAYBOOK_CHARS ? '\n[The skill is cut here.]' : ''}` : ''
}

const BRIEF_CHARS = 6000
/** Plans with this many tasks are big enough for project docs. */
const BIG_PLAN = 4
/** The brief as a prompt shows it: a long one is cut, and says so and where the whole text is, so nobody works from half of it. */
export function cutBrief(brief: string, file: string | null): string {
  if (brief.length <= BRIEF_CHARS) return brief
  return `${brief.slice(0, BRIEF_CHARS)}\n\n[The brief is cut here: it is ${brief.length} characters in all.${file ? ` Read the whole of it in ${file} before you start.` : ''}]`
}

export class Orchestrator {
  // shortcut: a run's images live in memory (one active run per project); a retry after an app restart runs without them.
  private images = new Map<string, string[]>()
  private profiles = new Map<string, RunProfile | undefined>()
  /** Live abort handles for the workers and reviewers currently running, keyed by agent id. */
  private runners = new Map<string, AbortController>()
  private paused = new Set<string>()
  private stopping = new Set<string>()
  private mailboxes = new Map<string, Mailbox>()

  private mailbox(project: Project): Mailbox {
    const box = this.mailboxes.get(project.id) ?? new Mailbox(project.path)
    this.mailboxes.set(project.id, box)
    return box
  }

  /** Worker-to-worker mail: from mailbox files (live) or MESSAGE TO blocks (on finish). */
  private relayMail(project: Project, mails: Array<{ to: string; from: string; text: string }>, taskId: string | null = null) {
    if (!mails.length) return
    const team = this.deps.store.agents(project.id)
    const find = (name: string) => team.find((a) => a.name.toLowerCase() === name.toLowerCase() || a.name.replace(/[^A-Za-z0-9_-]/g, '_').toLowerCase() === name.toLowerCase())
    for (const mail of mails.slice(0, 20)) {
      const to = find(mail.to)
      const from = find(mail.from)
      const content = this.safe(mail.text).slice(0, 2000)
      this.deps.store.addMessage({ projectId: project.id, taskId, sender: from?.id ?? mail.from, recipient: to?.id ?? mail.to, type: 'note', content, status: 'unread' })
      this.log(project.id, from?.id ?? null, taskId, 'mail', `${from?.name ?? mail.from} → ${to?.name ?? mail.to}: ${content.slice(0, 160)}`)
    }
  }
  /** Decrypting every stored key on every streamed chunk would be wasteful. */
  private secretCache: { at: number; values: string[] } | null = null

  /** Incremental code index + retrieval; stateless across projects, keyed by project path. */
  private intel = new IntelligenceEngine()
  private codeGraph: CodeGraph
  /**
   * Providers (key "provider") and models (key "provider::model") that just failed in a way
   * a retry cannot fix (see failureScope): routing skips them for a while instead of paying
   * for the same failure on every task.
   */
  private unusable = new Map<string, number>()
  /**
   * Rest what a failure reaches: one model or the whole provider. A spent free allowance rests only its
   * own model: tried by hand, five of OpenCode's eight free models were spent while two others still worked.
   */
  private markUnusable(provider: string, model: string, scope: 'provider' | 'model') {
    this.unusable.set(scope === 'provider' ? provider : `${provider}::${model}`, Date.now())
  }

  private isUnusable(m: { provider: string; model: string }): boolean {
    const fresh = (key: string) => {
      const at = this.unusable.get(key)
      return at !== undefined && Date.now() - at < UNUSABLE_FOR_MS
    }
    return fresh(m.provider) || fresh(`${m.provider}::${m.model}`)
  }
  /** Tasks that had another writer in the same folder while they ran, so a change there may not be theirs. */
  private sharing = new Set<string>()
  /** Paths git already showed as changed or untracked when a task first started: not that task's work. */
  private dirtyAtStart = new Map<string, string[]>()
  /** Kept in the database too, so a studio restart mid-task does not count earlier attempts' files as the owner's. */
  private startBaseline(taskId: string, git?: string): string[] {
    const key = `dirtyAtStart:${taskId}`
    if (!this.dirtyAtStart.has(taskId)) {
      let saved: string[] | null = null
      try { saved = JSON.parse(this.deps.store.db.kvGet(key) ?? 'null') } catch { saved = null }
      if (saved) this.dirtyAtStart.set(taskId, saved)
      else if (git !== undefined) { this.dirtyAtStart.set(taskId, porcelainPaths(git)); try { this.deps.store.db.kvSet(key, JSON.stringify(this.dirtyAtStart.get(taskId))) } catch { /* memory still has it */ } }
    }
    return this.dirtyAtStart.get(taskId) ?? []
  }
  /** Models ("provider::model") whose free allowance ran out, and when. A subset of `unusable` that waiting fixes. */
  private spent = new Map<string, number>()
  /** Tasks with no model left until an allowance comes back, and when to look again. */
  private resting = new Map<string, number>()
  /** Until when the owner already knows this project waits, so they are told once. */
  private restNotice = new Map<string, number>()

  /** Null when waiting would not help; otherwise when the first spent model that fits this work is due back. */
  private allowanceBack(input: Parameters<typeof routeModels>[0]): number | null {
    try {
      const back = routeModels({ ...input, models: this.deps.models() })
        .map((c) => (this.spent.get(`${c.option.provider}::${c.option.model}`) ?? 0) + UNUSABLE_FOR_MS)
        .filter((at) => at > Date.now())
      return back.length ? Math.min(...back) : null
    } catch {
      return null
    }
  }

  /** The free models are out and the owner has not said their own plan may build instead: that is theirs to decide. */
  private planNeedsOk(settings: AppSettings): boolean {
    return !settings.planWhenFreeOut && settings.workerEngines?.length !== 0 &&
      this.deps.models().some((m) => billing(m, settings.modelProfiles) === 'free' && this.spent.has(`${m.provider}::${m.model}`) && this.isUnusable(m))
  }

  /** The owner said go on (with their plan, or a new engine): look at every waiting task now. */
  wakeResting() {
    this.resting.clear()
    this.restNotice.clear()
  }

  /** Put a task back as it was, without spending one of its tries: nothing was wrong with the work. */
  private rest(project: Project, task: Task, agent: Agent, until: number) {
    this.runners.delete(agent.id)
    this.resting.set(task.id, until)
    this.deps.store.updateTask(task.id, { status: task.status === 'rework' ? 'rework' : 'ready', attempts: task.attempts, review: task.review })
    this.deps.store.updateAgent(agent.id, { status: 'idle', currentTaskId: null, lastError: null })
    this.log(project.id, agent.id, task.id, 'note', until ? `"${task.title}" waits: every model that may do it has used up its allowance` : `The models tried so far have used up their allowance, so "${task.title}" goes on with the next one`)
    if (until && (this.restNotice.get(project.id) ?? 0) < Date.now()) {
      this.restNotice.set(project.id, until)
      const at = new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      this.deps.store.addMessage({
        projectId: project.id, taskId: null, sender: 'orchestrator', recipient: 'owner', type: 'note', status: 'read',
        content: `Waiting for free models. Every model I may use has reached its free limit for now. Nothing is lost: I try again at ${at} and keep trying while the app is open. To go on now, turn on "Build with my own plan when free models run out" in Settings, Workers. Or add another free engine there, then stop and resume this run.`
      })
    }
    this.deps.notify()
  }

  /** Tasks out of tries, waiting for the Conductor; and the ones it already helped once. */
  private stuck = new Set<string>()
  private recovered = new Set<string>()
  /** The last failure of each unfinished task and how often it came back unchanged. */
  private repeats = new Map<string, { model: string; signature: string; count: number }>()
  /** Tasks with work already merged into the project, and the app copies open for a review, per task. */
  private landed = new Set<string>()
  private reviewing = new Map<string, ReviewServer>()
  /** Tasks holding the review browser, with the call that hands it on. */
  private turns = new Map<string, () => void>()
  /** One compliance screen per run: the reviewer sees it, and it is not recomputed per task. */
  private compliance = new Map<string, string>()
  /** R21: one read-only security scan per folder per run; the reviewer and the post-run report share it. */
  private security = new Map<string, Promise<SecurityReport>>()

  private securityFor(root: string): Promise<SecurityReport> {
    let hit = this.security.get(root)
    if (!hit) {
      hit = scanProject(root)
      this.security.set(root, hit)
    }
    return hit
  }

  /**
   * R21: the checks that run behind a finished run report into the chat outcome,
   * not on a new screen. Never a pass when a stage did not run.
   */
  private async backgroundChecks(project: Project): Promise<string> {
    // The reviewer's scan is from before the repairs; the owner is told about the project as it is now.
    this.security.delete(project.path)
    const hasPreview = Boolean(this.deps.previewUrl?.(project.id) && this.deps.a11yAudit)
    return runBackgroundChecks({
      security: () => this.securityFor(project.path),
      compliance: () => scanComplianceProject(project.path, isJurisdiction(project.jurisdiction) ? project.jurisdiction : null),
      accessibility: hasPreview ? () => this.deps.a11yAudit!(project.id) : undefined
    })
  }

  constructor(private deps: OrchestratorDeps) {
    this.codeGraph = deps.codeGraph ?? new CodeGraph()
  }

  private secrets(): string[] {
    const now = Date.now()
    if (!this.secretCache || now - this.secretCache.at > 60_000) {
      this.secretCache = { at: now, values: this.deps.creds.secretValues() }
    }
    return this.secretCache.values
  }

  /** Everything a worker produces passes through here before it is shown or stored. */
  private safe(text: string): string {
    // CLI tools colour their output; those escapes were landing in stored verdicts.
    return redact(text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, ''), this.secrets())
  }

  /** A new project starts with the orchestrator only; everyone else is hired when a task needs them. */
  ensureRoster(project: Project): Agent[] {
    const existing = this.deps.store.agents(project.id)
    if (existing.length) return existing
    const orchestrator = this.hire(project, 'orchestrator', existing)
    return orchestrator ? [orchestrator] : []
  }

  /** A role's catalogue template (built-in or the owner's own), enabled or not. */
  private template(role: string) {
    return this.deps.store.agentCatalogue().templates.find((t) => t.role === role)
  }

  private writesCode(role: string, projectId: string): boolean {
    return this.template(role)?.writesCode ?? this.hiredWrites(role, projectId)
  }

  /**
   * Whether a role the plan hired (no catalogue template) writes code. Kept per
   * project in the key-value store, so the answer survives a restart. A role the
   * app knows nothing about is assumed to write code: that is the safe default,
   * because a writer's work is checked for evidence before it counts as done.
   */
  private hiredWrites(role: string, projectId: string): boolean {
    const raw = this.deps.store.db.kvGet(`hiredWrites:${projectId}`)
    if (!raw) return true
    try {
      return (JSON.parse(raw) as Record<string, boolean>)[role] !== false
    } catch {
      return true
    }
  }

  private rememberHired(projectId: string, member: TeamMember) {
    const raw = this.deps.store.db.kvGet(`hiredWrites:${projectId}`)
    let all: Record<string, boolean> = {}
    try { all = raw ? (JSON.parse(raw) as Record<string, boolean>) : {} } catch { all = {} }
    all[member.role] = member.writesCode
    this.deps.store.db.kvSet(`hiredWrites:${projectId}`, JSON.stringify(all))
  }

  /** Roles the planner may schedule: enabled workers plus any enabled catalogue template the owner has not switched off in this project. */
  private plannableRoles(roster: Agent[], website = false): string[] {
    const disabled = new Set(roster.filter((a) => !a.enabled && !a.retiredAt).map((a) => a.role))
    // Someone who already worked here knows the project: a retired agent can be called back.
    const enabled = new Set(roster.filter((a) => a.enabled || a.retiredAt).map((a) => a.role))
    const hireable = this.deps.store.agentCatalogue().templates.filter((t) => t.enabled).map((t) => t.role).filter((role) => (website || !WEBSITE_ROLES.has(role)) && (!disabled.has(role) || enabled.has(role)))
    return [...new Set([...enabled, ...hireable])]
  }

  /** Catalogue roles nobody fills here yet: a plan may write its own version of them for the project. */
  private tailorable(roster: Agent[]): string[] {
    return this.deps.store.agentCatalogue().templates.map((t) => t.role).filter((role) => role !== 'assistant' && role !== 'orchestrator' && !roster.some((a) => a.role === role))
  }

  /** Create a worker for a template role, on the engine and model the owner configured in Settings. */
  private hire(project: Project, role: string, roster: Agent[]): Agent | null {
    const tpl = this.template(role)
    if (!tpl?.enabled) return null
    const settings = this.deps.store.settings()
    const agent: Agent = {
      id: newId('agt'),
      projectId: project.id,
      role: tpl.role,
      name: tpl.name,
      title: tpl.title,
      engine: tpl.engine || settings.orchestratorEngine,
      model: tpl.engine ? tpl.model : settings.orchestratorModel,
      endpoint: '',
      instructions: tpl.instructions,
      autonomy: tpl.requiresApproval ? 'ask' : 'scoped',
      reasoning: 'auto',
      skills: [...new Set([...tpl.skills, ...MANDATORY_SKILLS])],
      mcpServers: tpl.mcpServers,
      concurrency: 1,
      budgetUsd: tpl.budgetUsd,
      color: tpl.color,
      desk: roster.reduce((max, a) => Math.max(max, a.desk + 1), 0),
      enabled: true,
      status: 'idle',
      currentTaskId: null,
      lastError: null,
      createdAt: Date.now()
    }
    this.deps.store.insertAgent(agent)
    this.deps.memory.bootstrapAgent(agent, project)
    this.log(project.id, agent.id, null, 'plan', `Hired ${agent.name} (${agent.title}) for this run`)
    return agent
  }

  /**
   * The worker for a role: one already here, one who was here before, or a new one made from
   * the Conductor's own description or the catalogue. None when the owner switched the role off.
   */
  private agentFor(project: Project, role: string, roster: Agent[], team: TeamMember[], why: Pick<AgentCharter, 'origin' | 'requestedBy'>): Agent | undefined {
    const own = roster.filter((a) => a.role === role)
    const here = own.find((a) => a.enabled)
    if (here) return here
    const gone = own.find((a) => a.retiredAt)
    if (gone) return this.rehire(gone)
    if (own.length) return undefined
    const member = team.find((m) => m.role === role)
    const agent = member ? this.hireMember(project, member, roster, why) : this.hire(project, role, roster)
    if (agent) roster.push(agent)
    return agent ?? undefined
  }

  private rehire(agent: Agent): Agent {
    this.deps.store.updateAgent(agent.id, { enabled: true, status: 'idle', lastError: null })
    this.log(agent.projectId, agent.id, null, 'plan', `${agent.name} (${agent.title}) is back, there is new work for them`)
    return Object.assign(agent, { enabled: true, status: 'idle' as const, lastError: null, retiredAt: null })
  }

  /** Let go of agents the Conductor made whose work is done. `all` also ends the reviewer, at the end of a run. */
  private retireDone(project: Project, all = false) {
    const open = this.deps.store.tasks(project.id).filter((t) => t.status !== 'done')
    for (const agent of this.deps.store.agents(project.id)) {
      if (!agent.charter || !agent.enabled || this.busy(agent) || agent.status === 'waiting') continue
      if (agent.charter.origin === 'review' ? !all || open.length : open.some((t) => t.agentId === agent.id)) continue
      this.deps.store.updateAgent(agent.id, { enabled: false, status: 'idle', currentTaskId: null, retiredAt: Date.now() })
      this.log(project.id, agent.id, null, 'plan', `${agent.name} (${agent.title}) finished and left the team`)
    }
  }

  /**
   * Make an agent for this job. The owner's catalogue stays untouched: the worker exists in
   * this project only, so a one-off need does not turn into a permanent agent the owner
   * never asked for.
   */
  private hireMember(project: Project, member: TeamMember, roster: Agent[], why: Pick<AgentCharter, 'origin' | 'requestedBy'>): Agent | null {
    // A known role made for this project keeps the owner's standards, engine and budget for it.
    const tpl = this.template(member.role)
    if (tpl && !tpl.enabled) return null
    const settings = this.deps.store.settings()
    this.rememberHired(project.id, member)
    const agent: Agent = {
      id: newId('agt'),
      projectId: project.id,
      role: member.role,
      name: member.name,
      title: member.title,
      engine: tpl?.engine || settings.orchestratorEngine,
      // Hybrid routing picks only for agents without a model of their own.
      model: tpl?.engine ? tpl.model : settings.routingMode === 'hybrid' ? '' : settings.orchestratorModel,
      endpoint: '',
      instructions: tpl ? `${member.instructions}\n\nStandards for this role:\n${tpl.instructions}` : member.instructions,
      autonomy: tpl?.requiresApproval ? 'ask' : 'scoped',
      reasoning: reasoningFor(member.tier),
      skills: [...new Set([...member.skills, ...(tpl?.skills ?? [])])],
      mcpServers: tpl?.mcpServers ?? [],
      concurrency: 1,
      budgetUsd: tpl?.budgetUsd ?? TIER_LIMITS[member.tier].budgetUsd,
      color: '#94a3b8',
      desk: roster.reduce((max, a) => Math.max(max, a.desk + 1), 0),
      enabled: true,
      status: 'idle',
      currentTaskId: null,
      lastError: null,
      charter: { ...why, objective: member.objective ?? member.title, writes: this.writesCode(member.role, project.id), maxTries: member.tries ?? MAX_TRIES, maxMinutes: TIER_LIMITS[member.tier].maxMinutes },
      createdAt: Date.now()
    }
    this.deps.store.insertAgent(agent)
    this.deps.memory.bootstrapAgent(agent, project)
    this.log(project.id, agent.id, null, 'plan', `Made ${agent.name} (${agent.title}): ${agent.charter!.objective}`)
    return agent
  }

  // ------------------------------------------------------------------ planning
  private planningPrompt(project: Project, instruction: string, roster: Agent[], memoryBlock: string, researchBlock = '', short = false) {
    const website = this.profiles.get(project.id) === 'website'
    const roles = this.plannableRoles(roster, website).filter((role) => role !== 'orchestrator')
      .map((role) => `${role} (${roster.find((a) => a.role === role)?.title ?? this.template(role)?.title ?? role})`).join(', ')
    const mandatory: readonly string[] = MANDATORY_SKILLS
    const usable = this.deps.store.skills().filter((s) => !skillBlocked(s) && !mandatory.includes(s.id))
    const specialists = (short ? pickSpecialists(instruction, usable) : skillMenu(instruction, usable))
      .map((s) => `- ${s.id}: ${s.description.slice(0, 140)}`).join('\n')
    return planningPromptText({ name: project.name, path: project.path, instruction, roles, specialists, memoryBlock, researchBlock: [researchBlock, projectDocsBlock(project.path, true).trim(), this.deps.prepBlock?.(project.id) ?? ''].filter(Boolean).join('\n\n'), hosting: this.hostingLine(), website })
  }

  private async makePlan(project: Project, instruction: string, roster: Agent[]): Promise<Plan> {
    const orchestrator = roster.find((a) => a.role === 'orchestrator' && a.enabled)
    const website = this.profiles.get(project.id) === 'website'
    const validRoles = this.plannableRoles(roster, website)
    const settings = this.deps.store.settings()
    const fallback = settings.plannerFallback
    const noPlan = (reason: string): Plan => {
      // the fallback names the classic squad's roles; map each onto a role this studio actually has
      if (fallback) {
        const content = 'No model gave a usable plan (the run log says why), so this run uses a generic plan that was not made for your brief. Stop it and start again to have it planned properly.'
        this.deps.store.addMessage({ projectId: project.id, taskId: null, sender: 'orchestrator', recipient: 'owner', type: 'note', content, status: 'unread' })
        this.log(project.id, null, null, 'plan', content)
        return applyHeuristicRoles(heuristicPlan(instruction, website), validRoles)
      }
      throw new Error(
        `${reason}. The fallback planner is switched off, so nothing was queued. Turn "Fallback planner" on in Settings to let the deterministic planner take over.`
      )
    }
    if (!orchestrator) return noPlan('No enabled orchestrator to plan with')
    const planners = await this.planners(orchestrator)
    if (!planners.length) {
      this.log(project.id, orchestrator.id, null, 'plan', `Orchestrator engine ${orchestrator.engine} unavailable`)
      return noPlan(`Orchestrator engine ${orchestrator.engine} is unavailable`)
    }
    if (settings.autoSkills !== false) {
      const added = await this.deps.findSkills?.(project.id, instruction).catch(() => []) ?? []
      if (added.length) this.log(project.id, orchestrator.id, null, 'plan', `Found and added ${added.length === 1 ? 'a skill' : `${added.length} skills`} for this work: ${added.join(', ')}`)
    }
    const memoryDocs = await this.deps.memory.retrieveRanked(project.id, instruction, 5, {
      key: settings.connectors.jevKey,
      redact: (s) => this.safe(s),
      onError: (message) => this.log(project.id, orchestrator.id, null, 'error', `Jev reranking skipped: ${message}`)
    })
    const research = this.deps.store.settings().researchUrls
      ? await researchBriefUrls(instruction, fetch, (url) => moliFetch(url))
      : { block: '', note: '' }
    if (research.note) this.log(project.id, orchestrator.id, null, 'plan', research.note)
    const codeMap = this.deps.store.settings().codeGraph !== false ? await this.codeGraph.context(project.path, instruction).catch(() => '') : ''
    const prompt = this.planningPrompt(project, instruction, roster, this.deps.memory.promptBlock(memoryDocs), [research.block, codeMap].filter(Boolean).join('\n\n'))
    // Groq's free tier allows 8,000 tokens a minute for prompt and answer together, so a long
    // prompt goes without the memory and code map to leave room for the plan itself.
    const groqPrompt = prompt.length > 10_000 ? this.planningPrompt(project, instruction, roster, '(left out to save space)', research.block, true) : prompt
    let failure = ''
    let groqFailure = ''
    // Asked once more when the answer cannot be used: a generic plan costs the owner far more than one more try.
    let again = ''
    let spare: { plan: Plan; engine: string } | null = null
    const accept = (parsed: Plan, engine: string) => {
      this.log(project.id, orchestrator.id, null, 'plan', `Plan created by ${engine} with ${parsed.tasks.length} tasks`)
      if (parsed.uncovered) this.log(project.id, orchestrator.id, null, 'plan', `In the brief but in no task, so the last task gets them: ${parsed.uncovered.join('; ')}`)
      const first = hasCode(project.path) ? null : foundationFirst(parsed, (role) => parsed.team?.find((m) => m.role === role)?.writesCode ?? this.writesCode(role, project.id))
      if (!hasCode(project.path) && designFirst(parsed, instruction)) this.log(project.id, orchestrator.id, null, 'plan', 'Added a design step first: the plan had nobody deciding the look')
      if (first) this.log(project.id, orchestrator.id, null, 'plan', `"${first.title}" goes first: it sets up the project the other tasks build on`)
      if (groqFailure) this.noteGroqFailure(project.id, groqFailure)
      for (const s of parsed.ideSuggestions ?? []) {
        try {
          this.deps.proposeTool?.(s.url, s.reason)
          this.log(project.id, orchestrator.id, null, 'plan', `Suggested for the IDE (review it under Resources, Proposals): ${s.url}`)
        } catch { /* a bad suggestion never blocks the plan */ }
      }
      return parsed
    }
    const queue = [...planners]
    for (const [at, planner] of queue.entries()) {
      const groq = planner.engine === 'api-groq'
      const reasoning = orchestrator.reasoning ?? 'auto'
      const result = await runEngine(
        {
          ...planner,
          system: withRules(orchestrator.instructions, project.path),
          prompt: (groq ? groqPrompt : prompt) + again,
          images: this.images.get(project.id),
          cwd: project.path,
          // thinking counts against this too: at 3000 a ten-task plan was cut off mid-JSON
          maxTokens: 6000,
          timeoutMs: PLAN_TIMEOUT_MS,
          // a CLI prints nothing while it writes one long plan; the default stall limit killed big briefs after a minute
          stallMs: PLAN_TIMEOUT_MS,
          reasoning: groq && reasoning === 'auto' ? 'low' : reasoning
        },
        this.deps.creds
      )
      if (result.ok) {
        const parsed = parsePlanAnswer(result.text, validRoles, this.deps.store.skills().filter((s) => s.enabled).map((s) => s.id), this.tailorable(roster))
        if (parsed && parsed.tasks.length) {
          if (!parsed.crowded || again) return accept(parsed, planner.engine)
          this.log(project.id, orchestrator.id, null, 'plan', `The plan gave most of the brief to one task ("${parsed.crowded}"), so ${planner.engine} is asked to split it`)
          again = `\n\nYour last plan was not used: the task "${parsed.crowded}" covers most of the brief, more than one agent can finish and test in one session. Plan again: first the shared foundation, then one task per area that builds on it. Return the whole plan.`
          spare = { plan: parsed, engine: planner.engine }
          queue.splice(at + 1, 0, planner)
          continue
        }
        this.log(project.id, orchestrator.id, null, 'plan', `Model plan from ${planner.engine} was unusable`)
        if (groq) groqFailure = result.truncated ? 'Groq was not used: its plan was cut off by the token limit. A shorter brief helps.' : 'Groq was not used: its answer was not a usable plan.'
        failure = 'The planner answered, but its reply was not a usable plan'
        if (!again && !groq) {
          again = '\n\nYour last answer could not be read as JSON. Return the whole plan again as one valid JSON object, every bracket closed, and nothing else.'
          queue.splice(at + 1, 0, planner)
        }
      } else {
        if (groq) groqFailure = groqFailureLine(result.error ?? '')
        this.log(project.id, orchestrator.id, null, 'plan', `Planner ${planner.engine} failed (${this.safe(result.error ?? 'unknown')})`)
        failure = `The planner failed (${result.error ?? 'unknown error'})`
      }
      if (this.stopping.has(project.id)) break
    }
    if (spare) return accept(spare.plan, spare.engine)
    if (groqFailure) this.noteGroqFailure(project.id, groqFailure)
    return noPlan(failure)
  }

  /** A plain chat line that the run was planned without Groq, and why. */
  private noteGroqFailure(projectId: string, content: string) {
    this.deps.store.addMessage({ projectId, taskId: null, sender: 'orchestrator', recipient: 'owner', type: 'note', content, status: 'read' })
    this.log(projectId, null, null, 'plan', content)
  }

  /**
   * Who plans, best first: Groq when its key is saved (fast, and it has a free tier), then
   * the planner's own engine, so a Groq rate limit never stops a run. An owner who plans on
   * a local model keeps their briefs on this computer.
   */
  private async planners(orchestrator: Agent): Promise<Array<Pick<Agent, 'engine' | 'model' | 'endpoint'>>> {
    const out: Array<Pick<Agent, 'engine' | 'model' | 'endpoint'>> = []
    const local = orchestrator.engine === 'cli-ollama' || LOCAL_API_ENGINES.includes(orchestrator.engine)
    const providers = await detectProviders(this.deps.creds)
    // A frontier model leads: it plans and hands out the tasks. Each is tried in turn, so a
    // signed-out CLI falls through to the next. Briefs planned on this computer stay on it.
    if (!local) {
      const s = this.deps.store.settings()
      for (const lead of leadCandidates({ lead: s.leadEngine, leadModel: s.leadModel ?? '', allowPaid: s.allowPaidModels || (s.leadEngine !== undefined && s.leadEngine !== 'auto'), available: (e) => providers.some((p) => p.engine === e && p.configured) })) {
        out.push({ engine: lead.engine, model: lead.model, endpoint: defaultEndpoint(lead.engine) })
      }
    }
    if (!local && orchestrator.engine !== 'api-groq' && this.deps.store.settings().groqConductor === true && this.deps.creds.configured('api-groq')) {
      out.push({ engine: 'api-groq', model: GROQ_CONDUCTOR_MODEL, endpoint: '' })
    }
    const provider = providers.find((p) => p.engine === orchestrator.engine)
    const own = { engine: orchestrator.engine, model: orchestrator.model, endpoint: orchestrator.endpoint }
    const settings = this.deps.store.settings()
    const models = this.deps.models()
    const known = models.find((m) => m.provider === own.engine && m.model === own.model)
    // A model the owner named is theirs to pay for. Standing in for Groq, or running on
    // whatever OpenCode has as its default, is not a choice they made: stay free there.
    const chosen = !out.length && Boolean(own.model.trim())
    if (provider?.configured && (settings.allowPaidModels || chosen || billing(known ?? { provider: own.engine, providerLabel: '', model: own.model, free: freeHint(own.model, undefined, own.engine), configured: true }, settings.modelProfiles) !== 'metered')) out.push(own)
    if (local) return out // briefs planned on this computer stay on it
    // Last resort: a free model plans better than the fixed plan, for example when a sign-in has expired.
    try {
      const free = routeModel({ role: 'architect', models: models.filter((m) => m.provider !== 'api-groq' && !BUILD_ONLY.includes(m.provider as EngineKind) && !this.isUnusable(m)), costPreference: settings.costPreference, ...routeLimits(settings), profiles: settings.modelProfiles })
      const config = free && this.deps.providerConfigs().find((p) => p.id === free.option.provider)
      if (free && !out.some((p) => p.model === free.option.model)) out.push({ engine: (config?.engine ?? free.option.provider) as EngineKind, model: free.option.model, endpoint: config?.baseUrl ?? '' })
      // Nothing is known yet (models are still being listed): OpenCode's default beats not planning.
      else if (!out.length && provider?.configured) out.push(own)
    } catch (error) {
      this.log(orchestrator.projectId, orchestrator.id, null, 'plan', `Planning without a paid model: ${(error as Error).message}`)
    }
    return out
  }

  /** What the planner may rely on for hosting and data: only accounts the owner connected in Settings. */
  private hostingLine(): string {
    let ids: string[] = []
    try { ids = JSON.parse(this.deps.store.db.kvGet('hostingConnected') ?? '[]') as string[] } catch { /* none saved */ }
    if (!ids.length) return ''
    return `Accounts the owner has connected on this computer: ${ids.join(', ')}. When the brief needs a database or sign-in, prefer a connected Supabase or Convex account through its own CLI, in a new project made for this brief; never change or delete an existing one, and ask the owner before anything that costs money.${ids.includes('vercel') ? ' The studio puts the prototype on Vercel itself, so do not plan a deployment task for that.' : ''}`
  }

  /**
   * Questions the planner wants answered before it plans. Never blocks a run: off,
   * no usable orchestrator (the heuristic planner would plan) or any failure means [].
   */
  async clarify(projectId: string, brief: string): Promise<Clarification[]> {
    const project = this.deps.store.project(projectId)
    if (!project || !brief.trim() || !this.deps.store.settings().clarifyBrief) return []
    const orchestrator = this.ensureRoster(project).find((a) => a.role === 'orchestrator' && a.enabled)
    if (!orchestrator) return []
    try {
      for (const planner of await this.planners(orchestrator)) {
        const result = await runEngine(
          {
            ...planner,
            system: withRules(orchestrator.instructions, project.path),
            prompt: clarifyPrompt(brief),
            cwd: project.path,
            maxTokens: 800,
            timeoutMs: 90 * 1000,
            reasoning: orchestrator.reasoning ?? 'auto'
          },
          this.deps.creds
        )
        if (result.ok) return parseClarifyAnswer(result.text)
      }
      return []
    } catch {
      return []
    }
  }

  // ------------------------------------------------------------------ run
  async startRun(projectId: string, instruction: string, images: string[] = [], profile?: RunProfile): Promise<string> {
    const project = this.deps.store.project(projectId)
    if (!project) throw new Error('Project not found')
    if (this.deps.store.runningJob(projectId)) throw new Error('A run is already active for this project')
    if (!existsSync(project.path)) throw new Error(`Project workspace does not exist: ${project.path}`)
    // Stopping belongs to one run. A stop that lands while nothing is active (or
    // just after the previous queue drained) must not poison the next run: run #23
    // left the flag set and the following assignment queued work that never started.
    this.stopping.delete(projectId)
    this.images.set(projectId, images)
    this.profiles.set(projectId, profile)

    const roster = this.ensureRoster(project)
    const job: Job = {
      id: newId('job'),
      projectId,
      instruction,
      status: 'running',
      planSource: 'heuristic',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      error: null
    }
    this.deps.store.insertJob(job)
    this.deps.notify()
    void this.executeJob(job, project, roster, instruction)
    return job.id
  }

  private async executeJob(job: Job, project: Project, roster: Agent[], instruction: string) {
    try {
      // Nothing is written before the plan is ready, so both can look at the project at once.
      const [plan] = await Promise.all([this.makePlan(project, instruction, roster), this.rememberGates(project, instruction)])
      this.deps.store.updateJob(job.id, { planSource: plan.source })
      // R11: forecast before dispatch, and do not queue a plan that cannot fit in
      // what is left of today's budget. A refusal is a recorded stop, not a crash.
      const forecast = this.forecast(plan.tasks, project.id)
      if (forecast.refusal) {
        this.refuseRun(job, project, plan.summary, forecast)
        return
      }
      await this.documentBuild(project, instruction, plan, roster)
      const assigned = this.persistPlan(project, plan, roster)
      const change = await this.recordChange(project, instruction, plan)
      this.deps.store.addMessage({
        projectId: project.id,
        taskId: null,
        sender: 'orchestrator',
        recipient: 'owner',
        type: 'note',
        content: `${plan.summary}\n\n${assigned} tasks queued (${plan.source} plan).${plan.skipped.length ? `\nSkipped: ${plan.skipped.join('; ')}` : ''}${teamLine(plan)}\n\n${forecast.text}`.trimEnd(),
        status: 'read'
      })
      const ended = await this.runQueue(job, project)
      const allTasks = this.deps.store.tasks(project.id)
      if (change) await this.closeChange(project, change, allTasks)
      const failed = allTasks.filter(needsAttention)
      // R18: repair the delivered project before reporting it finished.
      const repair = failed.length || ended !== 'done' ? null : await this.repairProject(job, project)
      const afterRepair = this.deps.store.tasks(project.id)
      const stillFailed = afterRepair.filter(needsAttention)
      this.deps.store.updateJob(job.id, {
        status: this.stopping.has(project.id)
          ? 'stopped'
          : stillFailed.length
            ? 'failed'
            : ended === 'paused'
              ? 'paused'
              : 'done',
        error: stillFailed.length ? `${stillFailed.length} task(s) need attention` : ended === 'paused' ? 'Remaining tasks belong to paused workers' : null
      })
      if (!stillFailed.length && ended !== 'paused' && this.deps.store.settings().autoExtractLessons) this.extractLessons(project)
      const preview = await this.rendered(project)
      // R21: the background checks report here, in the chat, instead of asking the owner to open a page.
      const checks = await this.backgroundChecks(project)
      const verified = await this.verified(project, preview)
      this.deps.store.addMessage({
        projectId: project.id,
        taskId: null,
        sender: 'orchestrator',
        recipient: 'owner',
        type: 'note',
        content: outcomeReport({
          ended: this.stopping.has(project.id) ? 'stopped' : ended,
          failed,
          done: allTasks.filter((t) => t.status === 'done'),
          skipped: plan.skipped,
          where: this.whereToSee(project, preview),
          needs: this.needsFromOwner(project.id, job.createdAt),
          forecast: this.forecastVsActual(forecast, allTasks),
          repair: repair?.summary ?? null,
          stillFailing: repair?.stillFailing,
          ready: verified.ready,
          checks
        }) + (verified.line ? `\n\n${verified.line}` : ''),
        status: 'read'
      })
    } catch (error) {
      this.deps.store.updateJob(job.id, { status: 'failed', error: (error as Error).message })
      this.log(job.projectId, null, null, 'error', `Run failed: ${(error as Error).message}`)
    } finally {
      this.compliance.delete(project.id)
      this.security.clear()
      this.stopping.delete(project.id)
      for (const agent of this.deps.store.agents(project.id)) {
        if (agent.status === 'working') this.deps.store.updateAgent(agent.id, { status: 'idle', currentTaskId: null })
      }
      this.retireDone(project, true)
      this.deps.notify()
    }
  }

  /**
   * R18: after a run, run the project's own checks (typecheck, build, test) and
   * visual QA in the project folder itself, then turn every failure into a fix
   * task and dispatch it through the normal queue. Bounded, budget-gated and
   * never silent: the report says what was fixed and what still fails.
   */
  private async repairProject(job: Job, project: Project): Promise<RepairReport | null> {
    const settings = this.deps.store.settings()
    if (settings.selfRepair === false) return null
    // A team made for the job may have left already, so a fix can go to anyone who can be called.
    const roster = () => this.plannableRoles(this.deps.store.agents(project.id)).filter((r) => r !== 'orchestrator' && this.writesCode(r, project.id))
    const ports: RepairPorts = {
      check: async () => {
        const found = await this.gates(project, job.instruction)
        const outcome = withGates(withPages(await runChecks(project.path, undefined, 300_000, 'repair'), unbuiltPages(project.path)), found ? newProblems(found, this.gatesBefore(project.id)) : { security: [], site: [] })
        // Visual QA joins the same fold, but only when there is a rendered app to look at
        // and the command checks have nothing left to report. One failing check is enough
        // to know the project is not finished.
        const url = await this.rendered(project)
        if ((outcome.ran && !outcome.ok) || !url || !this.deps.browser) return outcome
        try {
          await this.takeBrowser(project.id)
          const visual = await visualQa(this.deps.browser, url, '').finally(() => this.releaseBrowser(project.id))
          return withVisual(outcome, visual.ran && !visual.ok ? visual.problems : [])
        } catch { return outcome }
      },
      fix: async (tasks) => {
        const rosterNow = this.deps.store.agents(project.id)
        const planned = tasks.map((t) => ({
          key: t.key, title: t.title, description: t.description, acceptance: t.acceptance,
          role: t.role, phase: t.phase as Phase, dependsOnKeys: [] as string[]
        }))
        const plan: Plan = { summary: `Self-repair: ${tasks.length} failing check${tasks.length === 1 ? '' : 's'}`, tasks: planned, source: 'heuristic', skipped: [] }
        const queued = this.persistPlan(project, plan, rosterNow)
        this.log(project.id, null, null, 'plan', plan.summary)
        await this.runQueue(job, project)
        return queued
      },
      roles: roster,
      stopped: () => this.stopping.has(project.id)
    }
    try {
      const report = await selfRepair(ports, settings.selfRepairRounds)
      this.log(project.id, null, null, report.ok ? 'task' : 'error', report.summary)
      return report
    } catch (error) {
      this.log(project.id, null, null, 'error', `Self-repair could not run: ${(error as Error).message}`)
      return null
    }
  }

  private async gates(project: Project, brief: string): Promise<GateProblems | null> {
    try { return await gateProblems(project.path, isPublicSite(brief)) } catch (error) {
      this.log(project.id, null, null, 'error', `Security and quality gates could not run: ${(error as Error).message}`)
      return null
    }
  }

  /** What was already wrong before this run, kept in the database so a resumed run still knows. */
  private gatesBefore(projectId: string): string[] {
    try { return JSON.parse(this.deps.store.db.kvGet(`gatesBefore:${projectId}`) ?? '[]') as string[] } catch { return [] }
  }

  private async rememberGates(project: Project, brief: string) {
    if (this.deps.store.settings().selfRepair === false) return
    const found = hasCode(project.path) ? await this.gates(project, brief) : null
    this.deps.store.db.kvSet(`gatesBefore:${project.id}`, JSON.stringify(found ? [...found.security, ...found.site] : []))
  }

  /** The finished project, checked again by tools after every repair: what the owner is told comes from here. */
  private async verified(project: Project, preview: string | null): Promise<{ line: string; ready: boolean }> {
    if (this.stopping.has(project.id) || !this.deps.store.tasks(project.id).some((t) => t.status === 'done')) return { line: '', ready: true }
    try {
      await this.takeBrowser(project.id)
      const checks = await verifyProject(project.path, { browser: this.deps.browser, previewUrl: preview }).finally(() => this.releaseBrowser(project.id))
      const verdict = readiness(checks)
      return { line: `${verdict.line}\n${verificationLine(checks)}`, ready: verdict.ready }
    } catch (error) {
      this.log(project.id, null, null, 'error', `Verification skipped: ${(error as Error).message}`)
      return { line: `The finished project could not be checked: ${(error as Error).message}`, ready: false }
    }
  }

  /** What is left of today's caps, in the shape the forecast reads. */
  private headroom(projectId: string): BudgetHeadroom {
    return headroom(this.deps.store.settings(), (projectId?: string) => this.deps.store.spendSince(startOfToday(), projectId), projectId)
  }

  /** Pre-dispatch forecast for the plan card: one role per task, no network, no writes. */
  costForecast(projectId: string, roles: string[]): CostForecastView {
    const f = this.forecast(roles.map((role) => ({ role })), projectId)
    return { estimatedUsd: f.estimatedUsd, samples: f.samples, unknownRoles: f.unknownRoles, text: f.text, refusal: f.refusal }
  }

  private forecast(tasks: ReadonlyArray<{ role: string }>, projectId: string): PlanForecast {
    return forecastPlan(tasks, this.deps.store.roleCostStats(), this.headroom(projectId))
  }

  /** The plan was blocked by its own forecast: record why, queue nothing. */
  private refuseRun(job: Job, project: Project, summary: string, forecast: PlanForecast) {
    const why = forecast.refusal ?? 'The plan does not fit the remaining budget'
    this.deps.store.updateJob(job.id, { status: 'failed', error: why })
    this.deps.store.addMessage({
      projectId: project.id,
      taskId: null,
      sender: 'orchestrator',
      recipient: 'owner',
      type: 'blocker',
      content: `${summary ? `${summary}\n\n` : ''}Nothing was started. ${why}${forecast.text ? `\n\n${forecast.text}` : ''}`,
      status: 'unread'
    })
    this.log(project.id, null, null, 'error', why)
  }

  /** Forecast against what the run actually cost, so the estimate is checkable. */
  private forecastVsActual(forecast: PlanForecast, tasks: Task[]): string | null {
    if (forecast.estimatedUsd === null) return null
    const actual = tasks.reduce((n, t) => n + this.deps.store.taskCost(t.id), 0)
    const money = (v: number) => `$${v.toFixed(2)}`
    return `Cost: forecast ~${money(forecast.estimatedUsd)}, actual ${money(actual)}${actual > 0 ? '' : ' (no engine reported a cost, so actual is unknown rather than zero)'}.`
  }

  /**
   * Work on a project that already had a run gets a change record in docs/changes.
   * A first build has the project docs instead. Never blocks the run.
   */
  private async recordChange(project: Project, instruction: string, plan: Plan): Promise<string | null> {
    if (this.deps.store.settings().projectDocs === false || this.deps.store.jobs(project.id).length < 2 || !plan.tasks.length) return null
    try {
      const rel = writeChangeSpec(project.path, instruction, plan.tasks, plan.summary)
      if (rel) {
        this.log(project.id, null, null, 'plan', `Recorded this change in ${rel}`)
        await this.commitOwn(project, [rel], 'Record the planned change')
      }
      return rel
    } catch (error) {
      this.log(project.id, null, null, 'note', `Change record skipped: ${(error as Error).message}`)
      return null
    }
  }

  private async closeChange(project: Project, rel: string, tasks: Task[]) {
    tickChangeSpec(project.path, rel, tasks)
    await this.commitOwn(project, [rel], 'Update the change record')
  }

  /** Commit what the studio wrote itself, so it does not look like the owner's unfinished work. Best effort. */
  private async commitOwn(project: Project, files: string[], message: string) {
    if (!files.length || !this.deps.worktrees) return
    try { await this.deps.worktrees.record(project.path, files, message) } catch (error) {
      this.log(project.id, null, null, 'note', `Left uncommitted: ${files.join(', ')} (${this.safe((error as Error).message).split('\n')[0]})`)
    }
  }

  /**
   * The first build of something big gets its docs before any agent starts: agents working side by
   * side otherwise each invent their own tables, roles and routes. One call to the planner, after
   * the plan so both use the same names. Never blocks the run.
   */
  private async documentBuild(project: Project, instruction: string, plan: Plan, roster: Agent[]) {
    const orchestrator = roster.find((a) => a.role === 'orchestrator' && a.enabled)
    if (this.deps.store.settings().projectDocs === false || !orchestrator || plan.source !== 'model' || plan.tasks.length < BIG_PLAN || this.deps.store.tasks(project.id).length) return
    try {
      // A brief already in the docs' own sections needs no model.
      let written = writeProjectDocs(project.path, instruction)
      if (!written.length && !projectDocsBlock(project.path, true)) {
        const tasks = plan.tasks.map((t) => `- ${t.title}: ${t.description}`).join('\n')
        for (const planner of await this.planners(orchestrator)) {
          if (this.stopping.has(project.id)) return
          const result = await runEngine({
            ...planner, system: PROMPT_SYSTEM, cwd: project.path, maxTokens: 14_000, timeoutMs: 2 * PLAN_TIMEOUT_MS, stallMs: 2 * PLAN_TIMEOUT_MS, reasoning: orchestrator.reasoning ?? 'auto',
            prompt: `The owner's brief:\n\n${instruction}\n\nThe approved plan. Keep its names, routes and files:\n${tasks}\n\nWrite the development brief for the whole product. The agents build at the same time from this document alone, so settle what they share: every table with its columns and links, what each role may see and change in each module, every route, and the rules and states of each workflow. For an outside service without an account yet, say what stands in for it. Begin every choice the owner's brief does not settle with "Assumed:". Every agent pays to read this, so stay under 4,000 words: tables and short lines, nothing said twice.`
          }, this.deps.creds)
          if (result.ok && !result.truncated) written = writeProjectDocs(project.path, this.safe(result.text))
          if (written.length) break
          this.log(project.id, orchestrator.id, null, 'plan', `No project docs from ${planner.engine}: ${this.safe(result.error ?? (result.truncated ? 'the answer was cut off' : 'too few sections were answered'))}`)
        }
      }
      // An approved prompt has its docs by now; only the plan's part is missing.
      if (projectDocsBlock(project.path, true)) written.push(...writeBuildGuide(project.path, project.name, plan.summary, orderTasks(plan.tasks)))
      if (!written.length) return
      this.log(project.id, null, null, 'plan', `Wrote ${written.length} project docs: ${written.join(', ')}`)
      await this.commitOwn(project, written, 'Add project docs')
    } catch (error) {
      this.log(project.id, null, null, 'note', `Project docs skipped: ${this.safe((error as Error).message)}`)
    }
  }

  /** `added` links work that joins a running plan: to the task it came from, and to what it waits for. */
  private persistPlan(project: Project, plan: Plan, roster: Agent[], added?: { parent: string; after: string[]; origin: AgentCharter['origin']; ids: string[] }): number {
    for (const [task, waitsFor] of breakCycles(plan.tasks)) {
      const name = (key: string) => plan.tasks.find((t) => t.key === key)?.title ?? key
      this.log(project.id, null, null, 'plan', `The plan went in a circle: "${name(task)}" no longer waits for "${name(waitsFor)}"`)
    }
    const ordered = orderTasks(plan.tasks)
    const why = { origin: added?.origin ?? 'plan' as const, ...(added ? { requestedBy: added.parent } : {}) }
    const keyToId = new Map<string, string>()
    for (const planned of ordered) {
      const agent = this.agentFor(project, planned.role, roster, plan.team ?? [], why)
      const id = newId('tsk')
      keyToId.set(planned.key, id)
      added?.ids.push(id)
      this.deps.store.insertTask({
        id,
        projectId: project.id,
        parentId: added?.parent ?? null,
        title: planned.title,
        description: planned.description,
        acceptance: planned.acceptance,
        role: planned.role,
        agentId: agent?.id ?? null,
        status: planned.dependsOnKeys.length && this.deps.store.settings().runMode !== 'parallel' ? 'blocked' : 'ready',
        dependsOn: [],
        output: '',
        review: '',
        attempts: 0,
        phase: planned.phase ?? 'build',
        engine: null,
        model: null,
        endpoint: null,
        routedBy: null,
        difficulty: planned.difficulty ?? null,
        skills: planned.skills ?? [],
        verify: planned.verify,
        createdAt: Date.now(),
        updatedAt: Date.now()
      })
    }
    for (const planned of ordered) {
      const id = keyToId.get(planned.key)
      if (!id) continue
      const deps = planned.dependsOnKeys.map((k) => keyToId.get(k)).filter((v): v is string => Boolean(v))
      if (!deps.length && added) deps.push(...added.after)
      this.deps.store.updateTask(id, {
        dependsOn: deps,
        status: deps.length ? 'blocked' : 'ready'
      })
    }
    return ordered.length
  }

  /** Put a question about the running project to the Conductor's model. Null when none answered. */
  private async consult(project: Project, prompt: string): Promise<string | null> {
    const orchestrator = this.deps.store.agents(project.id).find((a) => a.role === 'orchestrator' && a.enabled)
    if (!orchestrator) return null
    for (const planner of await this.planners(orchestrator)) {
      const result = await runEngine(
        {
          ...planner, system: withRules(orchestrator.instructions, project.path), prompt, cwd: project.path, maxTokens: 3000, timeoutMs: 3 * 60 * 1000,
          reasoning: planner.engine === 'api-groq' && (orchestrator.reasoning ?? 'auto') === 'auto' ? 'low' : orchestrator.reasoning ?? 'auto'
        },
        this.deps.creds
      ).catch((error: Error) => ({ ok: false, text: '', error: error.message }))
      if (result.ok && result.text.includes('{')) return result.text
      this.log(project.id, orchestrator.id, null, 'plan', `${planner.engine} gave no decision (${this.safe(result.error ?? 'unusable answer').slice(0, 160)})`)
      if (this.stopping.has(project.id)) return null
    }
    return null
  }

  /** Ask the Conductor what to do about a task that needs help. Null when nothing may or could be decided. */
  private async decide(project: Project, task: Task, report: string, requests: AgentRequest[]): Promise<Decision | null> {
    const tasks = this.deps.store.tasks(project.id)
    const job = this.deps.store.runningJob(project.id)
    const room = Math.max(0, MAX_ADDED_TASKS - tasks.filter((t) => t.parentId && t.createdAt >= (job?.createdAt ?? 0)).length)
    let depth = 0
    for (let t: Task | undefined = task; t?.parentId && depth <= MAX_DEPTH; t = tasks.find((x) => x.id === t!.parentId)) depth++
    if (requests.length && (!room || depth >= MAX_DEPTH)) {
      const reason = room ? 'it was itself added on request, and that chain stops here' : `this run already added ${MAX_ADDED_TASKS} tasks`
      return { approve: false, reason, plan: null, team: [], role: '', instruction: '' }
    }
    const agents = this.deps.store.agents(project.id)
    const roles = this.plannableRoles(agents, this.profiles.get(project.id) === 'website').filter((r) => r !== 'orchestrator' && r !== 'reviewer')
    const line = (role: string) => {
      const own = agents.filter((a) => a.role === role)
      const doing = own.some((a) => a.status === 'working') ? 'working' : own.some((a) => a.enabled) ? 'free' : own.length ? 'left, can come back' : 'not started'
      return `- ${role} (${own[0]?.title ?? this.template(role)?.title ?? role}): ${doing}${this.writesCode(role, project.id) ? '' : ', read-only'}`
    }
    const answer = await this.consult(project, decisionPrompt({
      brief: this.ownerBrief(project.id) || project.description, team: roles.map(line).join('\n'), tasks: tasks.slice(-30).map((t) => `- [${t.status}] ${t.title} (${t.role})`).join('\n'),
      task, report: this.safe(report), requests, room
    }))
    if (!answer) return null
    const decision = parseDecision(answer, roles, this.deps.store.skills().filter((s) => s.enabled).map((s) => s.id), this.tailorable(agents))
    if (decision?.plan) dropTasks(decision.plan, decision.plan.tasks.slice(room))
    const broke = decision?.plan?.tasks.length ? this.forecast(decision.plan.tasks, project.id).refusal : null
    return broke ? { ...decision!, approve: false, plan: null, reason: broke } : decision
  }

  /** Add the decided tasks, and make their agents. Returns the new task ids. */
  private grow(project: Project, task: Task, plan: Plan | null, origin: 'request' | 'recovery', after: string[]): string[] {
    if (!plan?.tasks.length) return []
    const added = { parent: task.id, after, origin, ids: [] as string[] }
    this.persistPlan(project, plan, this.deps.store.agents(project.id), added)
    return added.ids
  }

  /** Tell the owner, in the chat, that the team changed and why. */
  private announce(project: Project, task: Task, content: string) {
    this.log(project.id, null, task.id, 'plan', content)
    this.deps.store.addMessage({ projectId: project.id, taskId: task.id, sender: 'orchestrator', recipient: 'owner', type: 'note', content: this.safe(content), status: 'read' })
  }

  private describe(ids: string[]): string {
    return ids.map((id) => this.deps.store.task(id)).filter((t): t is Task => Boolean(t))
      .map((t) => `\n- ${t.title}: ${(t.agentId && this.deps.store.agent(t.agentId)?.title) || t.role}`).join('')
  }

  /**
   * A worker asked for more agents. Returns true when its own task now waits for them, because
   * it could not deliver without. One answer per task: a retry does not ask again.
   */
  private async considerRequests(project: Project, task: Task, agent: Agent, requests: AgentRequest[], delivered: boolean, report: string): Promise<boolean> {
    if (this.deps.store.tasks(project.id).some((t) => t.parentId === task.id) || this.recovered.has(`ask:${task.id}`)) return false
    this.recovered.add(`ask:${task.id}`)
    const wanted = requests.map((r) => r.title).join(', ')
    this.log(project.id, agent.id, task.id, 'plan', `${agent.name} asks for: ${wanted}`)
    const decision = await this.decide(project, task, report, requests)
    if (this.stopping.has(project.id)) return false
    const ids = decision?.approve ? this.grow(project, task, decision.plan, 'request', delivered ? [task.id] : []) : []
    if (!ids.length) {
      this.announce(project, task, `${agent.name} asked for ${wanted}. Not added: ${decision ? decision.reason : 'the Conductor could not be reached'}.`)
      return false
    }
    // Whatever was going to build on this task builds on the added work too.
    for (const t of this.deps.store.tasks(project.id)) {
      if (t.status === 'blocked' && !ids.includes(t.id) && t.dependsOn.includes(task.id)) this.deps.store.updateTask(t.id, { dependsOn: [...t.dependsOn, ...ids] })
    }
    this.announce(project, task, `${agent.name} asked for ${wanted}. Added: ${decision!.reason}${this.describe(ids)}`)
    if (delivered) return false
    this.deps.store.updateTask(task.id, { status: 'blocked', attempts: 0, dependsOn: [...task.dependsOn, ...ids], review: `Waits for the agents it asked for: ${wanted}` })
    return true
  }

  /** A task is out of tries. Once, the Conductor may give it to someone else, change the approach or add work it needs first. */
  private async recover(project: Project, taskId: string) {
    const task = this.deps.store.task(taskId)
    if (!task || task.status !== 'failed') return
    const decision = await this.decide(project, task, task.review, [])
    const now = this.deps.store.task(taskId)
    if (!decision || this.stopping.has(project.id) || now?.status !== 'failed') return
    if (!decision.approve) {
      this.announce(project, task, `"${task.title}" failed and was not tried again: ${decision.reason}`)
      return
    }
    const ids = this.grow(project, task, decision.plan, 'recovery', [])
    const roster = this.deps.store.agents(project.id)
    // A task that must deliver files stays with someone who may write them, or it would pass without any.
    const writes = this.writesCode(task.role, project.id)
    const fits = (role: string) => (decision.team.find((m) => m.role === role)?.writesCode ?? this.writesCode(role, project.id)) === writes
    const next = decision.role && decision.role !== task.role && fits(decision.role)
      ? this.agentFor(project, decision.role, roster, decision.team, { origin: 'recovery', requestedBy: task.id }) : undefined
    this.repeats.delete(taskId)
    this.deps.store.updateTask(taskId, {
      ...(next ? { role: next.role, agentId: next.id } : {}), attempts: 0, status: ids.length ? 'blocked' : 'ready', dependsOn: [...task.dependsOn, ...ids],
      description: `${task.description}\n\nEarlier tries failed: ${task.review.slice(0, 600)}${decision.instruction ? `\nDo this differently now: ${decision.instruction}` : ''}`
    })
    this.announce(project, task, `"${task.title}" failed, so the Conductor changed the approach${next ? ` and gave it to ${next.name} (${next.title})` : ''}: ${decision.reason}${this.describe(ids)}`)
  }

  private async runQueue(job: Job, project: Project): Promise<'done' | 'paused'> {
    // Snapshot the folder before any worker touches it, once per run, so the owner can undo the run.
    const checkpoints = this.deps.checkpoints
    if (checkpoints) {
      try {
        if (!(await checkpoints.has(project.id, project.path, job.id))) {
          await checkpoints.create(project.id, project.path, job.id, `Before run: ${job.instruction.slice(0, 120)}`)
          this.log(project.id, null, null, 'checkpoint', 'Saved a checkpoint of the project; this run can be undone from Runs')
        }
      } catch (error) {
        this.log(project.id, null, null, 'error', `Could not save a checkpoint, so this run cannot be undone automatically: ${(error as Error).message}`)
      }
    }
    const settings = this.deps.store.settings()
    // Sequential runs one task at a time in plan order; the other modes share the session limit.
    const maxSessions = settings.runMode === 'sequential' ? 1 : Math.max(1, settings.maxConcurrentSessions)
    const inflight = new Map<string, Promise<void>>()
    /** Path claims of the writers currently running; an isolated writer works in its own worktree. */
    const claims: Array<{ taskId: string; scope: string[]; isolated: boolean }> = []
    // Writers in their own worktrees can run at once whatever they touch; without one they share the folder and wait on path claims.
    let isolate = false
    if (this.deps.worktrees && settings.isolateCodeTasks && maxSessions > 1) {
      const why = await this.deps.worktrees.unavailable(project.path).catch((error: Error) => error.message)
      isolate = !why
      this.log(project.id, null, null, 'note', why ? `Code tasks share the project folder and run one at a time where they overlap: ${why}` : 'Parallel code tasks each run in their own Git worktree and merge back once they pass')
    }
    let outcome: 'done' | 'paused' = 'done'

    for (;;) {
      if (this.stopping.has(project.id)) break
      try { this.relayMail(project, this.mailbox(project).collect()) } catch { /* mail is best effort; the run goes on */ }
      const tasks = this.deps.store.tasks(project.id)
      const charters = new Map(this.deps.store.agents(project.id).map((a) => [a.id, a.charter]))
      const tries = (t: Task) => charters.get(t.agentId ?? '')?.maxTries ?? MAX_TRIES

      // Promote satisfied dependencies before reading the queue: a task whose
      // deps just finished must be schedulable in this same pass, otherwise a
      // chain ends when its first task completes.
      for (const task of promotable(tasks)) {
        this.deps.store.updateTask(task.id, { status: 'ready' })
        task.status = 'ready'
        this.deps.notify()
      }

      const pending = tasks.filter(
        (t) =>
          (t.status === 'ready' || t.status === 'todo' || t.status === 'rework') &&
          t.attempts < tries(t) &&
          (this.resting.get(t.id) ?? 0) < Date.now() &&
          // brief cooldown so a failing engine is not retried in a tight loop
          (t.status !== 'rework' || Date.now() - t.updatedAt > 4000)
      )
      const exhausted = tasks.filter((t) => t.status === 'rework' && t.attempts >= tries(t))
      for (const task of exhausted) {
        this.deps.store.updateTask(task.id, { status: 'failed', review: `Retry limit reached. ${task.review}` })
        this.log(project.id, task.agentId, task.id, 'error', `"${task.title}" hit the retry limit and needs the owner`)
        this.deps.memory.appendKnownIssue(project.id, `"${task.title}" failed after 3 attempts: ${task.review.replace(/\s+/g, ' ').slice(0, 300)}`)
        this.deps.memory.appendGlobalLesson(`${task.role}: "${task.title}" failed after ${task.attempts} attempts, so avoid repeating: ${task.review.slice(0, 250)}`, [task.role])
        this.stuck.add(task.id)
      }
      for (const { id } of tasks) {
        if (!this.stuck.has(id) || inflight.has(id)) continue
        this.stuck.delete(id)
        if (this.recovered.has(id)) continue
        this.recovered.add(id)
        inflight.set(id, this.recover(project, id)
          .catch((error) => this.log(project.id, null, id, 'error', `The Conductor could not help: ${(error as Error).message}`))
          .finally(() => { inflight.delete(id); this.deps.notify() }))
      }
      this.retireDone(project)
      const active = tasks.filter((t) => ['running', 'review', 'approval'].includes(t.status))

      // A rework still in its cooldown is not finished: without this a lone conflict rework ended the run instead of retrying.
      const cooling = tasks.some((t) => (t.status === 'rework' && t.attempts < tries(t)) || (t.status === 'ready' && (this.resting.get(t.id) ?? 0) >= Date.now()))
      if (!pending.length && !active.length && !cooling && inflight.size === 0) break

      // Sequential keeps the plan's own order.
      for (const task of settings.runMode === 'sequential' ? pending : mostNeededFirst(pending, tasks)) {
        if (inflight.size >= maxSessions) break
        if (inflight.has(task.id)) continue
        let agent = task.agentId ? this.deps.store.agent(task.agentId) : null
        if (agent?.retiredAt) agent = this.rehire(agent)
        if (!agent || !agent.enabled) {
          this.deps.store.updateTask(task.id, {
            status: 'failed',
            review: agent ? 'Assigned worker is disabled' : 'No worker available for this role'
          })
          this.log(project.id, null, task.id, 'error', `No enabled worker for role "${task.role}"`)
          continue
        }
        if (this.paused.has(agent.id)) continue
        if (this.busy(agent)) {
          // Independent work does not wait for one pair of hands. Writers without a worktree would
          // collide in the project folder, so they still take turns.
          const free = !isolate && this.writesCode(agent.role, project.id) ? null : this.freeColleague(project, agent, maxSessions)
          if (!free) continue
          agent = free
          this.deps.store.updateTask(task.id, { agentId: agent.id })
        }
        const cap = spendBlock((p) => this.deps.store.spendSince(startOfToday(), p), this.deps.store.settings(), project.id)
        if (cap) {
          this.deps.store.updateTask(task.id, { status: 'failed', review: cap })
          this.log(project.id, agent.id, task.id, 'error', cap)
          continue
        }
        // Budget is a hard stop on reported spend. Engines that do not report
        // cost leave it at 0, so this gates Claude/OpenAI-style runs only.
        if (agent.budgetUsd > 0) {
          // A role's colleagues share its budget, or a second worker would double it.
          const role = agent.role
          const spent = this.deps.store.agents(project.id).filter((a) => a.role === role).reduce((sum, a) => sum + this.deps.store.agentSpend(a.id), 0)
          if (spent >= agent.budgetUsd) {
            this.deps.store.updateTask(task.id, {
              status: 'failed',
              review: `Budget reached: $${spent.toFixed(2)} of $${agent.budgetUsd.toFixed(2)} spent by ${agent.name}. Raise the budget or reassign.`
            })
            this.deps.store.updateAgent(agent.id, {
              status: 'error',
              lastError: `Budget of $${agent.budgetUsd.toFixed(2)} reached`
            })
            this.log(project.id, agent.id, task.id, 'error', `${agent.name} hit its $${agent.budgetUsd.toFixed(2)} budget`)
            continue
          }
        }
        const scope = scopeFor(agent.role)
        const writes = this.writesCode(agent.role, project.id)
        let workspace: TaskWorktree | null = null
        if (writes && isolate) {
          try {
            // The worktree links the project's packages, so they have to be there first.
            const installed = await ensurePackages(project.path, execCaptureTool)
            if (installed) this.log(project.id, agent.id, task.id, installed.ok ? 'note' : 'error', installed.ok ? `Ran ${installed.label} in the project folder: declared packages were missing` : `${installed.label} failed in the project folder: ${installed.detail.slice(-300)}`)
            workspace = await this.deps.worktrees!.create(project.id, project.path, task.id)
          } catch (error) {
            isolate = false
            this.log(project.id, agent.id, task.id, 'error', `Could not create a worktree, so the remaining code tasks run in the project folder: ${(error as Error).message}`)
          }
        }
        // An in-place writer would dirty the folder isolated work merges into, so it waits for those too.
        if (writes && !workspace && claims.some((c) => c.isolated || pathsOverlap(c.scope, scope))) continue
        // Non-writing roles still read the whole tree; they never block a writer.
        const claim = writes ? { taskId: task.id, scope, isolated: Boolean(workspace) } : null
        this.sharing.delete(task.id)
        if (claim && !claim.isolated && claims.length) for (const id of [task.id, ...claims.map((c) => c.taskId)]) this.sharing.add(id)
        if (claim) claims.push(claim)
        const depTasks = task.dependsOn.map((d) => this.deps.store.task(d)).filter((t): t is Task => Boolean(t))
        const context = depTasks.map(verifiedOutput).join('\n')
        const promise = this.runTask(project, task, agent, context, workspace)
          .catch((error) => {
            this.deps.store.updateTask(task.id, { status: 'failed', review: (error as Error).message })
            this.log(project.id, agent.id, task.id, 'error', (error as Error).message)
          })
          .finally(async () => {
            this.releaseBrowser(task.id)
            this.noteRepeat(task.id)
            if (workspace) await this.releaseWorktree(project, workspace)
            inflight.delete(task.id)
            const index = claims.findIndex((c) => c.taskId === task.id)
            if (index >= 0) claims.splice(index, 1)
            this.deps.notify()
          })
        inflight.set(task.id, promise)
      }

      if (!inflight.size && pending.length) {
        // nothing schedulable and nothing running: prevent a silent stall
        const stillReady = this.deps.store.tasks(project.id).filter((t) => ['ready', 'rework', 'todo'].includes(t.status))
        if (stillReady.length) {
          const pausedOnly = stillReady.every((t) => (t.agentId ? this.paused.has(t.agentId) : false))
          if (pausedOnly) {
            outcome = 'paused'
            break
          }
        }
      }
      await Promise.race([...inflight.values(), delay(400)])
    }

    await Promise.allSettled([...inflight.values()])
    if (outcome === 'done' && !this.stopping.has(project.id)) this.reportStranded(project)
    return outcome
  }

  private busy(agent: Agent): boolean {
    return agent.status === 'working' || this.runners.has(agent.id)
  }

  /** An idle worker of the same role, or a new one with the same setup while the role has fewer than `most`. */
  private freeColleague(project: Project, agent: Agent, most: number): Agent | null {
    const all = this.deps.store.agents(project.id)
    const same = all.filter((a) => a.role === agent.role && a.enabled && !this.paused.has(a.id))
    const idle = same.find((a) => !this.busy(a))
    if (idle || same.length >= most) return idle ?? null
    const gone = all.find((a) => a.role === agent.role && a.retiredAt)
    if (gone) return this.rehire(gone)
    const copy: Agent = {
      ...agent, id: newId('agt'), name: `${agent.name.replace(/ \d+$/, '')} ${same.length + 1}`, desk: Math.max(...all.map((a) => a.desk)) + 1,
      status: 'idle', currentTaskId: null, lastError: null, createdAt: Date.now(),
      charter: { objective: agent.title, writes: this.writesCode(agent.role, project.id), maxTries: MAX_TRIES, maxMinutes: TIER_LIMITS.high.maxMinutes, ...agent.charter, origin: agent.charter?.origin === 'review' ? 'review' : 'parallel' }
    }
    this.deps.store.insertAgent(copy)
    this.log(project.id, copy.id, null, 'plan', `${copy.name} joined so independent ${agent.title} work can run at the same time`)
    return copy
  }

  private noteRepeat(taskId: string) {
    if ((this.resting.get(taskId) ?? 0) > Date.now()) return // it waits for a model; the work did not fail again
    const task = this.deps.store.task(taskId)
    const signature = task?.status === 'rework' ? failureSignature(task.review) : null
    if (!task || !signature) { this.repeats.delete(taskId); return }
    const last = this.deps.store.sessions().filter((s) => s.taskId === taskId).sort((a, b) => b.startedAt - a.startedAt)[0]
    const model = `${last?.engine ?? ''} ${last?.model ?? ''}`
    const past = this.repeats.get(taskId)
    this.repeats.set(taskId, { model, signature, count: past?.model === model && past.signature === signature ? past.count + 1 : 1 })
  }

  /** Work that can never start must not end a run looking finished. */
  private reportStranded(project: Project) {
    const tasks = this.deps.store.tasks(project.id)
    const blocked = tasks.filter((t) => t.status === 'blocked')
    if (!blocked.length) return
    const waiting = blocked.map((t) => t.title).slice(0, 6).join(', ')
    // A failed task explains the wait, and its retry starts them again, so they stay blocked.
    if (tasks.some(needsAttention)) {
      this.log(project.id, null, null, 'note', `${blocked.length} task(s) did not start because an earlier one failed: ${waiting}`)
      return
    }
    for (const task of blocked) this.deps.store.updateTask(task.id, { status: 'failed', review: 'Waits for work that will never finish. Retry it to start it anyway.', dependsOn: [] })
    this.log(project.id, null, null, 'error', `${blocked.length} task(s) were waiting for each other and never started: ${waiting}`)
  }

  /** Start a task's own copy of the app for its review, or say why it cannot be shown. */
  private async openReview(taskId: string, root: string): Promise<{ url: string | null; why: string; crashed: boolean }> {
    const opened = await this.deps.openForReview?.(root) ?? 'no running preview'
    if (typeof opened === 'string') return { url: null, why: opened, crashed: false }
    if ('crash' in opened) return { url: null, why: opened.crash, crashed: true }
    this.reviewing.set(taskId, opened)
    return { url: opened.url, why: '', crashed: false }
  }

  private async takeBrowser(id: string) {
    if (this.deps.browser?.turn && !this.turns.has(id)) this.turns.set(id, await this.deps.browser.turn())
  }

  private releaseBrowser(id: string) {
    this.turns.get(id)?.()
    this.turns.delete(id)
  }

  private async closeReview(taskId: string) {
    await this.reviewing.get(taskId)?.close()
    this.reviewing.delete(taskId)
  }

  /** Relay mail a worker left in its worktree, then delete the worktree (and its branch unless kept). */
  private async releaseWorktree(project: Project, workspace: TaskWorktree) {
    await this.closeReview(workspace.taskId)
    try { this.relayMail(project, new Mailbox(workspace.path).collect(), workspace.taskId) } catch { /* mail is best effort */ }
    try { await this.deps.worktrees!.save(project.path, workspace) } catch (error) {
      // Better a leftover branch than a lost delivery.
      workspace.keepBranch = true
      this.log(project.id, null, workspace.taskId, 'error', `Could not keep this attempt for the next one: ${(error as Error).message}`)
    }
    try {
      await this.deps.worktrees!.remove(project.path, workspace)
      this.log(project.id, null, workspace.taskId, 'note', workspace.keepBranch ? `Removed worktree; the work stays on branch ${workspace.branch}` : `Removed worktree and branch ${workspace.branch}`)
    } catch (error) {
      this.log(project.id, null, workspace.taskId, 'error', `Could not remove worktree ${workspace.path}: ${(error as Error).message}`)
    }
  }

  // ------------------------------------------------------------------ task execution
  private async runTask(project: Project, task: Task, agent: Agent, dependencyContext: string, workspace: TaskWorktree | null = null) {
    // Where this task's worker reads and writes: its own worktree, or the project folder.
    const cwd = workspace?.path ?? project.path
    if (workspace) this.log(project.id, agent.id, task.id, 'note', `"${task.title}" runs in worktree ${workspace.path} on branch ${workspace.branch}`)
    if (workspace?.restored) {
      const { conflicts } = workspace.restored
      this.log(project.id, agent.id, task.id, 'note', `"${task.title}" continues from its last attempt${conflicts.length ? `; conflicts to resolve in ${conflicts.join(', ')}` : ''}`)
      dependencyContext = `- Your own work from the last attempt is already in this folder. Fix what was wrong with it; do not start again.${conflicts.length ? ` Newer project work changed the same lines in ${conflicts.join(', ')}: keep what both sides need and remove every conflict marker (<<<<<<<, =======, >>>>>>>).` : ''}\n${dependencyContext}`
    }
    this.deps.store.updateTask(task.id, {
      status: 'running',
      agentId: agent.id,
      attempts: task.attempts + 1
    })
    this.deps.store.updateAgent(agent.id, { status: 'working', currentTaskId: task.id, lastError: null })
    this.deps.notify()

    const settings = this.deps.store.settings()
    const writes = this.writesCode(agent.role, project.id)
    const tries = agent.charter?.maxTries ?? MAX_TRIES
    const memoryDocs = await this.deps.memory.retrieveRanked(project.id, `${task.title} ${task.description}`, 6, {
      key: settings.connectors.jevKey,
      redact: (s) => this.safe(s),
      onError: (message) => this.log(project.id, agent.id, task.id, 'error', `Jev reranking skipped: ${message}`)
    })
    if (this.stopping.has(project.id)) return // stopRun parked the task; the run's end frees the agent
    // Project Intelligence: index the workspace and gather the minimum relevant code.
    // The context compiler below turns memory, skills and this code into one package.
    let code: ContextCode[] = []
    try {
      this.intel.sync(project.path)
      code = this.intel.gather(project.path, `${task.title} ${task.description} ${task.acceptance}`)
    } catch (error) {
      // Retrieval is an enhancement, never a gate: a worker still runs on memory alone.
      this.log(project.id, agent.id, task.id, 'error', `Code retrieval skipped: ${(error as Error).message}`)
    }
    const team = this.deps.store.agents(project.id).filter((a) => a.enabled && a.id !== agent.id)
    const inbox = this.deps.store.messages(project.id).filter((m) => m.recipient === agent.id && m.status === 'unread').slice(-8)
    // R20: only the skills that match this task. The worker's own binding and the
    // role template say what it *may* use; the planner's pick, or else the task text, decides. A
    // blocked or switched-off skill is never offered, and the token budget still cuts.
    const taskText = `${task.title} ${task.description} ${task.acceptance}`
    const matched = matchSkills({
      task: taskText,
      title: task.title,
      skills: this.deps.store.skills(),
      mandatory: MANDATORY_SKILLS,
      bound: agent.skills.length ? agent.skills : this.template(agent.role)?.skills ?? [],
      chosen: task.skills,
      noneFit: task.skills?.includes(NO_SKILL),
      limit: MAX_TASK_SKILLS
    })
    const skills = matched.picked
    if (matched.blocked.length) this.log(project.id, agent.id, task.id, 'note', `Skills refused by the scan or the owner, not offered: ${matched.blocked.join(', ')}`)
    if (skills.length) this.log(project.id, agent.id, task.id, 'note', `Skills picked by ${matched.scorer}, best first: ${skills.map((s) => s.name).join(', ')}`)
    if (matched.unmatched.length) this.log(project.id, agent.id, task.id, 'note', `${matched.unmatched.length} installed skill(s) did not match this task and were not offered: ${matched.unmatched.slice(0, 6).join(', ')}${matched.unmatched.length > 6 ? ' and more' : ''}`)
    // R15: one package, one budget. The task text is counted, decisions and memory
    // first, then skills, then code, because that is the order a worker needs them.
    const context = compileContext({
      task: `${task.title}\n${task.description}\n${task.acceptance}`,
      memory: memoryDocs,
      skills: skills.map((s) => ({ name: s.name, description: s.description, path: s.path })),
      code,
      budget: settings.contextBudget
    })
    let contextText = context.text
    // The graphify code map rides after the compiled context: it is small and names files the worker should open.
    if (settings.codeGraph !== false) {
      const map = await this.codeGraph.context(project.path, `${task.title} ${task.description}`, 2500).catch(() => '')
      if (map) contextText = `${contextText}\n\n${map}`
    }
    this.log(project.id, agent.id, task.id, 'plan', contextLine(context))
    const before = await this.evidenceDigest(cwd)
    this.startBaseline(task.id, before.git)
    const sessionId = newId('ses')
    const controller = new AbortController()
    this.runners.set(agent.id, controller)

    // Automatic routing picks per task, so an easy task can run on a cheaper model than a hard one.
    const run = { engine: agent.engine, model: agent.model, endpoint: agent.endpoint }
    // Which custom provider row this run uses, for per-provider key resolution.
    let runProviderId: string | null = null
    // The ranked candidate chain; the run loop below escalates to the next entry when a model fails.
    const runFromChoice = (choice: RouteChoice) => {
      const config = this.deps.providerConfigs().find((p) => p.id === choice.option.provider)
      runProviderId = config?.id ?? null
      return { engine: (config?.engine ?? choice.option.provider) as EngineKind, model: choice.option.model, endpoint: config?.baseUrl ?? '' }
    }
    let chain: RouteChoice[] = []
    let rescue = false
    if (workspace && await this.deps.worktrees!.landed(project.path, task.id)) this.landed.add(task.id)
    const landed = !workspace || this.landed.has(task.id)
    if (settings.routingMode === 'automatic' || (settings.routingMode === 'hybrid' && !agent.model.trim())) {
      const routeInput = { role: task.role, writesCode: this.writesCode(task.role, project.id), models: this.deps.models().filter((m) => !this.isUnusable(m)), costPreference: settings.costPreference, ...routeLimits(settings), profiles: settings.modelProfiles, outcomes: this.deps.store.modelOutcomeStats() }
      // R19: a retry after two failed verifications, or after a review that was unsure,
      // goes one cost/capability tier up instead of to the same model again.
      const trigger = escalationReason(task.attempts, task.reviewConfidence)
      const failedModel = (task.model ?? '').trim() || agent.model.trim()
      // Without this the task would run on a model known to be spent, or on an engine's own, perhaps billed, default.
      const back = routeInput.models.length < this.deps.models().length ? this.allowanceBack(routeInput) : null
      // Build work goes to the worker engines (OpenCode, local models) when any is available.
      // The last try after free workers failed may use every allowed model, the lead's included:
      // a third free model in a row only fails the task and blocks what depends on it.
      const lastTry = Boolean(trigger) && task.attempts >= (agent.charter?.maxTries ?? MAX_TRIES) - 1
      // Free workers failed: the owner's plan may take the last try, but as a short repair, not a new build.
      rescue = lastTry
      if (this.planNeedsOk(settings)) routeInput.models = routeInput.models.filter((m) => billing(m, settings.modelProfiles) !== 'plan' || settings.workerEngines?.includes(m.provider as EngineKind))
      if (!lastTry) routeInput.models = workerPool(routeInput.models, settings.workerEngines, routeInput.writesCode)
      else this.log(project.id, agent.id, task.id, 'note', `Last try after ${task.attempts} failed attempts: stronger models than the free workers may take it`)
      try {
        if (trigger && failedModel) {
          const escalated = escalateModels({ ...routeInput, from: failedModel, trigger, difficulty: task.difficulty })
          chain = escalated.chain
          this.log(project.id, agent.id, task.id, 'escalation', escalated.escalation.text)
        } else {
          // After two failed attempts, stop hoping a cheap model will do: route for strength.
          chain = routeModels({ ...routeInput, difficulty: task.attempts >= 2 ? 'high' : task.difficulty })
        }
        if (!chain.length && back) return this.rest(project, task, agent, back)
      } catch (err) {
        if (back) return this.rest(project, task, agent, back)
        // Fail fast: burning three retries on a model that cannot code helps nobody.
        // 'failed' (not 'blocked'): promotable would re-promote a dependency-free
        // blocked task and spin the queue forever.
        const message = err instanceof Error ? err.message : 'Routing failed'
        this.runners.delete(agent.id)
        this.deps.store.updateTask(task.id, { status: 'failed', review: message })
        this.deps.store.updateAgent(agent.id, { status: 'idle', currentTaskId: null, lastError: message })
        this.log(project.id, agent.id, task.id, 'error', message)
        this.deps.notify()
        return
      }
      if (!chain[0] && !settings.allowPaidModels && !run.model.trim()) this.log(project.id, agent.id, task.id, 'note', `No model list yet, so this runs on ${run.engine}'s own default model, which may be billed by its provider`)
      if (chain[0]) {
        Object.assign(run, runFromChoice(chain[0]))
        this.deps.store.updateTask(task.id, { ...run, routedBy: settings.routingMode })
        // The model is the Conductor's choice for its own agents, so show the real one on the agent.
        if (agent.charter && settings.routingMode === 'automatic') this.deps.store.updateAgent(agent.id, run)
        this.log(project.id, agent.id, task.id, 'plan', `Routed "${task.title}" to ${run.model || ENGINE_LABELS[run.engine]}: ${chain[0].reason}${chain.length > 1 ? ` (+${chain.length - 1} fallback${chain.length > 2 ? 's' : ''})` : ''}`)
      }
    }

    // Manually assigned agents record their provider row; resolve its key even though
    // automatic routing skipped the per-choice lookup above.
    if (!runProviderId && agent.providerId) runProviderId = agent.providerId

    // Two identical failures from one model: a third try costs the same and ends the same.
    const past = this.repeats.get(task.id)
    if (past && past.count >= 2 && past.model === `${run.engine} ${run.model}`) {
      this.repeats.delete(task.id)
      this.runners.delete(agent.id)
      this.deps.store.updateTask(task.id, { status: 'failed', review: `Stopped early: ${past.model.trim()} failed the same way twice. Give this task another model, or change it. ${task.review}` })
      this.deps.store.updateAgent(agent.id, { status: 'idle', currentTaskId: null })
      this.log(project.id, agent.id, task.id, 'error', `"${task.title}" made no progress in two tries, so it was not tried a third time`)
      this.stuck.add(task.id)
      this.deps.notify()
      return
    }

    const session: SessionRecord = {
      id: sessionId,
      projectId: project.id,
      agentId: agent.id,
      taskId: task.id,
      engine: run.engine,
      model: run.model,
      cwd,
      reasoning: agent.reasoning ?? 'auto',
      status: 'running',
      exitCode: null,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      externalId: null,
      command: '',
      startedAt: Date.now(),
      endedAt: null
    }
    this.deps.store.insertSession(session)
    this.deps.notify()

    const timeoutMs = Math.min(Math.max(2, this.deps.store.settings().sessionTimeoutMinutes), agent.charter?.maxMinutes ?? Infinity) * 60 * 1000
    // Security workers get real scanner findings, so they verify patterns instead of guessing.
    let securityBlock = ''
    if (agent.role === 'security') {
      try {
        securityBlock = `## Read-only security scan (already run for you)\n${securityDigest(await this.securityFor(cwd))}\n\nVerify each finding, fix the real ones, and extend this list with what patterns cannot catch. Do not treat an empty list as proof the project is secure.\n\n${SECURITY_CHECKLIST}\n\n`
      } catch (error) {
        this.log(project.id, agent.id, task.id, 'error', `Security scan skipped: ${(error as Error).message}`)
        securityBlock = `${SECURITY_CHECKLIST}\n\n`
      }
    }
    // Ventriee reads the reference sites itself, so a designer on a model without web access sees them too.
    if (agent.role === 'designer') {
      const study = this.deps.store.settings().researchUrls ? await this.deps.studyDesign?.(`${project.name} ${project.description} ${task.description}`).catch(() => '') ?? '' : ''
      if (study) this.log(project.id, agent.id, task.id, 'note', 'Studied award-level sites in this field for the designer')
      securityBlock += study
    }
    const improved = await this.improveTaskPrompt(project, task, agent)
    if (improved) this.log(project.id, agent.id, task.id, 'note', improved.summary)
    // R24: a 3D task gets the models that really exist and the budget they must fit,
    // so a worker never invents a GLB path or ships a 40 MB model unnoticed.
    let threeDBlock = ''
    if (this.writesCode(agent.role, project.id) && wants3D(taskText)) {
      const models = findModels(project.path)
      threeDBlock = threeDGuidance(models)
      this.log(project.id, agent.id, task.id, 'note', models.length
        ? `3D guidance attached: ${models.length} model(s) in the project`
        : '3D guidance attached: no GLB model in the project yet')
    }
    let prompt = this.taskPrompt(
      { ...project, path: cwd },
      task,
      { ...agent, ...run },
      team,
      contextText,
      dependencyContext,
      inbox,
      context.skills,
      securityBlock,
      improved?.text,
      threeDBlock
    )
    const url = this.deps.previewUrl?.(project.id)
    if (url && run.engine === 'cli-claude' && this.deps.store.settings().mcpServers.some((m) => m.name === 'playwright' && m.enabled)) {
      prompt += `\n\nThe app is running at ${url}. If you change anything visible, open it with the Playwright browser tools, click through what you changed, and take a screenshot of the result before you finish.`

    } else if (this.deps.browser && (url || (workspace && this.deps.openForReview)) && (['frontend', 'designer', 'qa'].includes(agent.role) || (writes && !this.template(agent.role)))) {
      // Agents the plan hired build whole modules, screens included, so they get it too.
      prompt += agentBrowserHelp(url ?? null, isCliEngine(run.engine))
    }
    {
      const window = deriveProfile({ provider: run.engine, providerLabel: '', model: run.model || run.engine, free: null, configured: true }).contextWindow
      const fitted = fitPrompt(prompt, promptCharBudget(window))
      if (fitted.dropped.length || fitted.cut.length) {
        prompt = fitted.text
        this.log(project.id, agent.id, task.id, 'note', `Prompt trimmed to fit ${run.model || run.engine} (${Math.round(window / 1000)}k context): ${[...fitted.dropped.map((d) => `left out ${d}`), ...fitted.cut.map((c) => `shortened ${c}`)].join(', ')}`)
      }
    }

    const effort = agent.reasoning ?? 'auto'
    // The cap the last attempt actually ran with, for the failure messages below.
    let capUsed = WORKER_MAX_TOKENS
    // One attempt per session row, so a retry is visible in history instead of hidden.
    const runOnce = async (runSessionId: string, reasoning: ReasoningEffort, cap: number, ask = prompt) => {
      capUsed = cap
      const outcome = await runEngine(
        {
          engine: run.engine,
          model: run.model,
          endpoint: run.endpoint,
          providerId: runProviderId,
          mcpConfig: run.engine === 'cli-claude' ? this.deps.mcpConfig?.(agent.mcpServers?.length ? agent.mcpServers : undefined) || undefined : undefined,
          env: connectorEnv(this.deps.store.settings().connectors),
          system: withRules(agent.instructions, project.path),
          prompt: rescue && FRONTIER_CLI.includes(run.engine) ? `${ask}\n\n${lastTryNote(landed)}` : ask,
          maxSteps: rescue ? lastTryLimit(landed) : undefined,
          images: this.images.get(project.id),
          cwd,
          // An agent that only researches or checks gets no right to change files.
          writes,
          // Room for a thinking model to plan before it writes, and for a
          // file-heavy deliverable to finish. Probes: 8000 produced nothing on a
          // full brief; 16000 is enough for a light one but a design system still
          // exhausts it. Treat as headroom, not a fix. Re-probe before changing.
          maxTokens: cap,
          timeoutMs,
          reasoning,
          signal: controller.signal,
          onChunk: (chunk) => {
            this.deps.emit.emit('output', { sessionId: runSessionId, agentId: agent.id, taskId: task.id, chunk: this.safe(chunk) })
          }
        },
        this.deps.creds
      )
      this.deps.store.updateSession(runSessionId, {
        // A reasoning-only reply is a plan, not a delivery: never record it as done.
        // A truncated reply is half a file: also not a delivery.
        status:
          outcome.ok && !outcome.reasoningOnly && !outcome.truncated
            ? 'done'
            : controller.signal.aborted
              ? 'stopped'
              : 'failed',
        exitCode: outcome.ok && !outcome.reasoningOnly && !outcome.truncated ? 0 : 1,
        inputTokens: outcome.inputTokens,
        outputTokens: outcome.outputTokens,
        costUsd: outcome.costUsd,
        externalId: outcome.externalId,
        command: this.safe(outcome.command),
        endedAt: Date.now()
      })
      return outcome
    }

    // Try the routed candidates in order, escalating to the next only when a model
    // hard-fails (engine error, model unavailable). The reasoning-off and truncation
    // retries below stay per-model, so one model is never retried more than before.
    let result!: Awaited<ReturnType<typeof runOnce>>
    let whole = ''
    const attemptedModels: string[] = []
    const attempts = Math.max(chain.length, 1)
    for (let ci = 0; ci < attempts; ci++) {
      let attemptSessionId = sessionId
      if (ci > 0) {
        if (this.isUnusable(chain[ci]!.option)) continue
        Object.assign(run, runFromChoice(chain[ci]!))
        attemptSessionId = newId('ses')
        this.deps.store.insertSession({ ...session, id: attemptSessionId, engine: run.engine, model: run.model, startedAt: Date.now() })
        this.deps.store.updateTask(task.id, { ...run, routedBy: settings.routingMode })
        this.log(project.id, agent.id, task.id, 'plan', `Escalated "${task.title}" to fallback ${run.model}: ${chain[ci]!.reason}`)
      }

      attemptedModels.push(run.model)
      result = await runOnce(attemptSessionId, effort, WORKER_MAX_TOKENS)
      // Probes on Deploy: 'none' delivers files in seconds, while low/minimal/absent all
      // burn the whole budget thinking. Some models keep thinking even with it off (a
      // probe of Deploy's GLM 5.3 flash: 50 of 53 tokens were reasoning), so the one
      // automatic retry also gets twice the output room: the thinking fits and the answer
      // still comes after it. It runs even when the worker is already set to Off. CLI
      // engines are skipped: they manage their own loop and the flag differs per tool.
      if (result.ok && result.reasoningOnly && !isCliEngine(run.engine)) {
        const retryId = newId('ses')
        this.deps.store.insertSession({ ...session, id: retryId, engine: run.engine, model: run.model, reasoning: 'none', startedAt: Date.now() })
        this.log(
          project.id,
          agent.id,
          task.id,
          'note',
          `${agent.name}'s model spent its budget reasoning; retrying once with thinking off and ${WORKER_RETRY_TOKENS} tokens of room`
        )
        this.deps.store.addMessage({
          projectId: project.id,
          taskId: task.id,
          sender: agent.id,
          recipient: 'orchestrator',
          type: 'note',
          content: `${agent.name}'s first attempt produced only reasoning. Retried with thinking off and a ${WORKER_RETRY_TOKENS}-token output limit.${effort === 'none' ? ' This model thinks even when told not to; a model without built-in thinking avoids the extra session.' : ' Set "Off" on this worker in Settings to avoid the extra session.'}`,
          status: 'read'
        })
        result = await runOnce(retryId, 'none', WORKER_RETRY_TOKENS)
      }
      // A reply cut off at the cap is half a deliverable. Repeating the prompt just hits
      // the same wall, and a bigger budget only moves it: run #20 retried a designer at
      // 16000 then 32000 and both were cut off. So ask for the remainder instead and
      // stitch the parts together, keeping every finished file. CLI engines run their own
      // loop and their own budget.
      whole = result.text
      for (
        let part = 0;
        result.ok && result.truncated && !result.reasoningOnly && !isCliEngine(run.engine) && part < WORKER_CONTINUATIONS;
        part++
      ) {
        const retryId = newId('ses')
        this.deps.store.insertSession({ ...session, id: retryId, engine: run.engine, model: run.model, reasoning: effort, startedAt: Date.now() })
        this.log(
          project.id,
          agent.id,
          task.id,
          'note',
          `${agent.name}'s reply was cut off; asking for the rest (${part + 1} of ${WORKER_CONTINUATIONS})`
        )
        this.deps.store.addMessage({
          projectId: project.id,
          taskId: task.id,
          sender: agent.id,
          recipient: 'orchestrator',
          type: 'note',
          content: `${agent.name}'s reply was cut off at the ${capUsed}-token output limit. Asked it to continue from where it stopped, keeping the ${whole.length} characters already produced.`,
          status: 'read'
        })
        result = await runOnce(retryId, effort, WORKER_RETRY_TOKENS, continuePrompt(prompt, whole))
        if (!result.reasoningOnly) whole = mergeAnswer(whole, result.text)
      }

      // A coding agent that ran out of time after writing files did real work: check and
      // review what it left instead of throwing it away and starting over on the next model.
      if (!result.ok && writes && isCliEngine(run.engine) && /exceeded its \d+ minute limit|reached its \d+ step limit|did not finish within \d+ minutes/.test(result.error ?? '')) {
        const now = await this.evidenceDigest(cwd)
        const changed = [...now.files].filter(([f, t]) => before.files.get(f) !== t).length
        if (changed) {
          this.log(project.id, agent.id, task.id, 'note', `${agent.name} hit the ${/step limit/.test(result.error ?? '') ? 'step' : 'time'} limit after changing ${changed} file(s); checking that work instead of starting over`)
          result = { ...result, ok: true, error: undefined, text: `${result.text}\n\n(The session hit its limit; the files it wrote are checked as they are.)` }
          whole = result.text
        }
      }
      const usedUp = !result.ok && allowanceSpent(result.error ?? '')
      if (usedUp && chain[ci]) {
        const key = `${chain[ci]!.option.provider}::${chain[ci]!.option.model}`
        this.spent.set(key, Date.now())
        this.unusable.set(key, Date.now())
      }
      // A clean run, or no fallback left: stop here and let the handling below decide.
      if (result.ok || ci >= attempts - 1) break
      if (!controller.signal.aborted && !usedUp) this.deps.store.recordModelOutcome(task.id, agent.id, 'failed')
      const scope = chain[ci] ? failureScope(result.error ?? '') : null
      if (scope) this.markUnusable(chain[ci]!.option.provider, chain[ci]!.option.model, scope)
      this.log(project.id, agent.id, task.id, 'note', `${agent.name}'s model ${run.model} failed (${this.safe(result.error ?? 'engine error')}); escalating to the next routed model`)
    }
    // Redact once: everything downstream (task output, mail, review) reads this.
    // A continued answer is only whole when its parts are joined: the last reply is
    // the remainder, not the deliverable.
    const text = this.safe(whole)
    // HTTP models never touched disk; the studio did, so record what it wrote.
    // Reasoning text is a plan and a truncated reply is half a file: never write either.
    const written =
      writes && result.ok && !result.reasoningOnly && !result.truncated && !isCliEngine(run.engine)
        ? deliverFiles(cwd, text)
        : []

    this.runners.delete(agent.id)
    if (workspace && isCliEngine(run.engine)) {
      const stopped = await stopStrays(cwd)
      if (stopped.length) this.log(project.id, agent.id, task.id, 'note', `Stopped what ${agent.name} left running: ${stopped.join(', ')}`)
    }

    if (!result.ok && !controller.signal.aborted && allowanceSpent(result.error ?? '')) {
      // Due now while another free model is left (a chain holds only a few of them), or with the owner's OK
      // their plan. Routing skips what is spent, and waits by itself when nothing that is left fits the work.
      const left = (kind: string) => this.deps.models().some((m) => m.configured && billing(m, settings.modelProfiles) === kind && !this.isUnusable(m))
      const onward = chain.length > 0 && (left('free') || (settings.planWhenFreeOut && left('plan')))
      return this.rest(project, task, agent, onward ? 0 : Date.now() + UNUSABLE_FOR_MS)
    }
    if (!result.ok) {
      const error = this.safe(result.error ?? 'Session failed')
      this.deps.store.updateAgent(agent.id, { status: 'error', lastError: error, currentTaskId: null })
      this.deps.store.updateTask(task.id, {
        status: 'rework',
        // A stop says nothing about the work: keep what the last review asked for, for when the run goes on.
        review: controller.signal.aborted && task.review ? task.review : `Worker reported failure: ${error}. ${squeezeOutput(text, 800)}`
      })
      if (!controller.signal.aborted) this.deps.store.recordModelOutcome(task.id, agent.id, 'failed')
      this.deps.store.addMessage({
        projectId: project.id,
        taskId: task.id,
        sender: agent.id,
        recipient: 'orchestrator',
        type: 'blocker',
        content: `Task "${task.title}" failed: ${error}. Output: ${squeezeOutput(text, 500)}`,
        status: 'unread'
      })
      this.log(project.id, agent.id, task.id, 'error', `${agent.name} failed: ${error}`)
      this.deps.notify()
      return
    }

    // A thinking model that spent its whole budget planning produced no deliverable.
    // Retrying the same config just burns another session, so fail with the cause.
    if (result.reasoningOnly) {
      const why = `${agent.name}'s model spent its whole ${capUsed}-token output budget reasoning and never produced an answer. Pick a model without extended thinking for worker roles, or split the brief into smaller tasks.`
      this.deps.store.updateAgent(agent.id, { status: 'error', lastError: why, currentTaskId: null })
      this.deps.store.updateTask(task.id, { status: 'failed', review: `No answer: ${why}` })
      this.deps.store.recordModelOutcome(task.id, agent.id, 'failed')
      this.deps.store.addMessage({
        projectId: project.id,
        taskId: task.id,
        sender: agent.id,
        recipient: 'orchestrator',
        type: 'blocker',
        content: `Task "${task.title}" got no answer. ${why}`,
        status: 'unread'
      })
      this.log(project.id, agent.id, task.id, 'error', `${agent.name} produced reasoning but no answer`)
      this.stuck.add(task.id)
      this.deps.notify()
      return
    }

    // A reply that stopped at the output cap is half a deliverable. Writing it would
    // put a syntactically broken file in the workspace and call it done (a real run
    // shipped a 1061-byte styles.css with an unterminated `:root {`), so fail here.
    if (result.truncated) {
      const why = `${agent.name}'s model stopped at its ${capUsed}-token output limit, so its reply is incomplete and was not written. Split the task into smaller pieces.`
      this.deps.store.updateAgent(agent.id, { status: 'error', lastError: why, currentTaskId: null })
      this.deps.store.updateTask(task.id, { status: 'failed', review: `Incomplete answer: ${why}` })
      this.deps.store.recordModelOutcome(task.id, agent.id, 'failed')
      this.deps.store.addMessage({
        projectId: project.id,
        taskId: task.id,
        sender: agent.id,
        recipient: 'orchestrator',
        type: 'blocker',
        content: `Task "${task.title}" was cut off mid-answer. ${why}`,
        status: 'unread'
      })
      this.log(project.id, agent.id, task.id, 'error', `${agent.name} hit the output limit mid-answer`)
      this.stuck.add(task.id)
      this.deps.notify()
      return
    }

    const after = await this.evidenceDigest(cwd)
    const evidence = this.checkEvidence(task, before, after, text, written, !this.sharing.has(task.id))
    const outgoing = parseMessageBlocks(text).map((m) => ({ ...m, from: agent.name }))
    this.relayMail(project, outgoing, task.id)
    for (const mail of outgoing) { try { this.mailbox(project).deliver(mail) } catch { /* the Mail tab still has it */ } }
    if (written.length) {
      evidence.summary = `${evidence.summary} (studio wrote ${written.slice(0, 5).join(', ')})`
    }

    this.deps.store.updateTask(task.id, {
      output: text.slice(-6000),
      changedFiles: [...evidence.changed.map((path) => ({ path, removed: false })), ...evidence.removed.map((path) => ({ path, removed: true }))]
        .slice(0, 500).map((f) => ({ ...f, path: f.path.replace(/\\/g, '/') }))
    })
    this.deps.store.addMessage({
      projectId: project.id,
      taskId: task.id,
      sender: agent.id,
      recipient: 'orchestrator',
      type: 'handover',
      // The owner's to-dos go first: the answer is cut to its end, and the final report reads them here.
      content: `Delivered "${task.title}".\nEvidence: ${evidence.summary}\n${ownerNeeds(text).map((need) => `OWNER MUST: ${need}\n`).join('')}\n${text.slice(-1200)}`,
      status: 'unread'
    })

    for (const msg of inbox) this.deps.store.db.run('UPDATE messages SET status = ? WHERE id = ?', 'read', msg.id)

    this.deps.store.updateAgent(agent.id, { status: 'idle', currentTaskId: null })
    this.log(project.id, agent.id, task.id, 'task', `${agent.name} delivered "${task.title}" (${evidence.summary})`)

    const requests = parseAgentRequests(text)
    if (requests.length && await this.considerRequests(project, task, agent, requests, evidence.passed, text.slice(-1500))) return

    if (this.writesCode(agent.role, project.id) && !evidence.passed) {
      const how = isCliEngine(run.engine)
        ? `Produce the actual deliverable in ${cwd}, then report back.`
        : 'Reply with the deliverable as === FILE: … === blocks and nothing else outside them.'
      // The planner reads the failed attempt and writes a specific instruction,
      // so the retry fixes what was wrong instead of repeating the brief.
      // At the last attempt no retry happens; don't make the owner wait on a review.
      const followUp = task.attempts + 1 < tries ? await this.plannerFollowUp(project, task, evidence, text) : null
      this.deps.store.updateTask(task.id, { status: 'rework', review: followUp ? `Planner follow-up: ${followUp}\n\nEvidence: ${evidence.summary}` : `Evidence check failed: ${evidence.summary}` })
      this.deps.store.recordModelOutcome(task.id, agent.id, 'rework')
      this.deps.store.addMessage({
        projectId: project.id,
        taskId: task.id,
        sender: 'orchestrator',
        recipient: agent.id,
        type: 'request',
        content: followUp
          ? `Your last attempt did not deliver: ${evidence.summary}.\n\nFollow this instruction on the next attempt:\n${followUp}\n\n${how}`
          : `Evidence check failed: ${evidence.summary}. ${how}`,
        status: 'unread'
      })
      return
    }

    // Everyone after the designer builds from this document, so an incomplete one goes back once, by name.
    if (agent.role === 'designer' && task.attempts === 0 && tries > 1) {
      const gaps = designSystemGaps(readDesignSystem(cwd))
      if (gaps.length) {
        const review = `Design system check failed:\n${gaps.map((g) => `- ${g}`).join('\n')}`
        this.log(project.id, agent.id, task.id, 'review', review)
        this.deps.store.updateTask(task.id, { status: 'rework', review: `${review}\nKeep what is there and add what is missing.` })
        return
      }
    }

    // R17: lean-code gate. Deterministic bloat checks (copied logic, dead declarations,
    // an unmentioned new dependency, an oversized change) run on the diff before merge.
    // Advisory findings go to the reviewer; blocking ones come back for rework.
    let lean: LeanReport | null = null
    if (this.writesCode(agent.role, project.id)) {
      try {
        lean = await leanGate(cwd, { difficulty: task.difficulty ?? null, task: `${task.title}\n${task.description}\n${task.acceptance}`, preexisting: this.startBaseline(task.id) })
        this.log(project.id, agent.id, task.id, lean.ok ? 'review' : 'error', lean.summary)
        if (!lean.ok) {
          const findings = leanFailure(lean)
          const followUp = task.attempts + 1 < tries ? await this.plannerFollowUp(project, task, { summary: `Lean-code gate failed: ${findings}`, changed: evidence.changed }, text) : null
          this.deps.store.updateTask(task.id, { status: 'rework', review: followUp ? `Planner follow-up: ${followUp}\n\nLean-code gate failed:\n${findings}` : `Lean-code gate failed; nothing was merged:\n${findings}` })
          this.deps.store.recordModelOutcome(task.id, agent.id, 'rework')
          this.deps.store.addMessage({
            projectId: project.id, taskId: task.id, sender: 'orchestrator', recipient: agent.id, type: 'request',
            content: `Your work was not merged because it carries avoidable bloat:\n${findings}\n\n${followUp ? `Follow this instruction on the next attempt:\n${followUp}\n\n` : ''}Remove the duplication or the unused code, or justify it, then deliver again.`, status: 'unread'
          })
          return
        }
      } catch (error) {
        this.log(project.id, agent.id, task.id, 'error', `Lean-code gate skipped: ${(error as Error).message}`)
      }
    }

    // Merge before deploy approval, visual QA and review: the preview, the reviewer and the owner all look at the project folder.
    let checked = ''
    if (workspace) {
      // The project's own checks run in the worktree first, so work that breaks the
      // build is never merged into the folder the owner and the preview use.
      const checks = await runChecks(workspace.path)
      this.log(project.id, agent.id, task.id, checks.ok ? 'review' : 'error', `Integration check: ${checks.ok ? checks.reason : checkFailure(checks).slice(0, 400)}`)
      if (!checks.ok) {
        const findings = checkFailure(checks)
        const followUp = task.attempts + 1 < tries ? await this.plannerFollowUp(project, task, { summary: `Integration check failed: ${findings.slice(0, 500)}`, changed: evidence.changed }, text) : null
        this.deps.store.updateTask(task.id, { status: 'rework', review: followUp ? `Planner follow-up: ${followUp}\n\nIntegration check failed:\n${findings}` : `Integration check failed; nothing was merged:\n${findings}` })
        this.deps.store.recordModelOutcome(task.id, agent.id, 'rework')
        this.deps.store.addMessage({ projectId: project.id, taskId: task.id, sender: 'orchestrator', recipient: agent.id, type: 'request',
          content: `Your work was not merged because ${checks.reason} in the project's own checks. Output:\n${findings}\n\nFix this in the workspace and deliver again.`, status: 'unread' })
        return
      }
      checked = `Project checks: ${checks.reason}.`
      const merge = await this.deps.worktrees!.integrate(project.path, workspace, task.title)
      this.log(project.id, agent.id, task.id, merge.ok ? 'task' : 'error', `Worktree ${workspace.branch}: ${merge.detail}`)
      if (merge.ok && merge.merged) this.landed.add(task.id)
      if (!merge.ok) {
        const review = merge.conflicts.length
          ? `Merge conflict with work already integrated, in ${merge.conflicts.join(', ')}. Nothing was forced; the next attempt has your work on top of the latest project with both versions marked, so resolve those files.`
          : `Not merged: ${merge.detail}`
        this.deps.store.updateTask(task.id, { status: merge.conflicts.length ? 'rework' : 'failed', review })
        this.deps.store.addMessage({ projectId: project.id, taskId: task.id, sender: 'orchestrator', recipient: merge.conflicts.length ? agent.id : 'owner', type: 'request', content: review, status: 'unread' })
        return
      }
    }

    const approval = task.phase === 'deploy' && this.deps.store.settings().requireDeployApproval
    if (approval || this.template(agent.role)?.requiresApproval) {
      this.deps.store.updateTask(task.id, { status: 'approval', review: `Awaiting owner approval. ${evidence.summary}` })
      this.log(project.id, agent.id, task.id, 'approval', approval ? `Deployment staged, waiting for owner approval` : `${agent.name}'s work is waiting for owner approval`)
      return
    }

    // The worker's own browser checks (BROWSER block): a failed step sends the task back with the result.
    let browserDigest = ''
    const steps = readSteps(cwd) ?? text
    let checkUrl = this.deps.previewUrl?.(project.id) ?? null
    let notShown = ''
    // An app that ends with an error on start goes back once. Once only: it may need a key that just the
    // owner has, and then the reviewer judges it knowing that it never ran.
    const crashed = (why: string): boolean => {
      if (task.attempts > 0 || tries < 2) return false
      this.deps.store.updateTask(task.id, { status: 'rework', review: `The app does not start.\n${why}` })
      this.deps.store.recordModelOutcome(task.id, agent.id, 'rework')
      this.deps.store.addMessage({ projectId: project.id, taskId: task.id, sender: 'orchestrator', recipient: agent.id, type: 'request',
        content: `The app ended with an error when it was started for the review:\n${why}\n\nStart it the same way, fix the cause and deliver again. If it needs a value only the owner has, make it start without it and say what is missing.`, status: 'unread' })
      return true
    }
    if (!checkUrl && workspace && this.deps.browser && extractBrowserChecks(steps)) {
      const opened = await this.openReview(task.id, workspace.path)
      checkUrl = opened.url
      if (opened.why) this.log(project.id, agent.id, task.id, 'review', `Browser check skipped: ${notShown = opened.why}`)
      if (opened.crashed && crashed(opened.why)) return
    }
    if (checkUrl && this.deps.browser) {
      try {
        if (extractBrowserChecks(steps)) await this.takeBrowser(task.id)
        const looked = await runAgentBrowser(this.deps.browser, checkUrl, steps)
        if (looked) {
          browserDigest = looked.digest
          this.log(project.id, agent.id, task.id, 'review', looked.ran ? `Browser check ${looked.ok ? 'passed' : 'failed'}:\n${looked.digest}` : `Browser check ${looked.digest}`)
          if (!looked.ok && task.attempts < 3) {
            this.deps.store.updateTask(task.id, { status: 'rework', review: `Browser check failed.\n${looked.digest}` })
            this.deps.store.recordModelOutcome(task.id, agent.id, 'rework')
            this.deps.store.addMessage({
              projectId: project.id,
              taskId: task.id,
              sender: 'orchestrator',
              recipient: agent.id,
              type: 'request',
              content: `Your browser check failed on the running app:\n${looked.digest}\n\nFix the cause in the workspace (or the check, if it was wrong) and deliver again.`,
              status: 'unread'
            })
            return
          }
        }
      } catch (error) {
        this.log(project.id, agent.id, task.id, 'error', `Browser check skipped: ${(error as Error).message}`)
      }
    }

    // Visual QA: frontend deliverables are judged on the rendered app, not the diff.
    let visual: VisualQaResult | null = null
    const rendersPages = agent.role === 'frontend' || evidence.changed.some((file) => /\.(html|css|jsx|tsx|vue|svelte|astro)$/i.test(file))
    if (rendersPages) {
      let url = this.reviewing.get(task.id)?.url ?? await this.rendered(project)
      let why = 'no running preview, so the look was not checked. Press Start preview on this project and reviews will check the rendered page.'
      if (!url && workspace && this.deps.browser && this.deps.openForReview) {
        const opened = notShown ? { url: null, why: notShown, crashed: false } : await this.openReview(task.id, workspace.path)
        url = opened.url
        notShown = opened.why
        if (opened.why) why = `${opened.why}. The look was not checked.`
        if (opened.crashed && crashed(opened.why)) {
          this.log(project.id, agent.id, task.id, 'review', `Visual QA skipped: ${why}`)
          return
        }
      }
      if (url && this.deps.browser) {
        try {
          await this.takeBrowser(task.id)
          const unfinished = this.deps.store.tasks(project.id).some((t) => t.id !== task.id && t.status !== 'done' && t.status !== 'failed')
          visual = await visualQa(this.deps.browser, url, '', unfinished)
          this.log(project.id, agent.id, task.id, 'review', `Visual QA: ${visual.summary}`)
          if (!visual.ok) {
            this.releaseBrowser(task.id)
            const detail = visual.problems.slice(0, 4).join(' | ')
            // The planner turns the visual problems into a concrete fix list for the retry.
            // At the last attempt no retry happens; don't make the owner wait on a review.
            const followUp = task.attempts + 1 < tries ? await this.plannerFollowUp(project, task, { summary: `Visual QA failed: ${detail}. ${evidence.summary}`, changed: evidence.changed }, text) : null
            this.deps.store.updateTask(task.id, { status: 'rework', review: followUp ? `Planner follow-up: ${followUp}\n\nVisual QA failed: ${detail}. ${evidence.summary}` : `Visual QA failed: ${detail}. ${evidence.summary}` })
            this.deps.store.recordModelOutcome(task.id, agent.id, 'rework')
            this.deps.store.addMessage({
              projectId: project.id,
              taskId: task.id,
              sender: 'orchestrator',
              recipient: agent.id,
              type: 'request',
              content: followUp
                ? `The rendered app has problems: ${detail}.\n\nFollow this instruction on the next attempt:\n${followUp}\n\nFix them in the workspace and deliver again.`
                : `The rendered app has problems: ${detail}. Fix them in the workspace and deliver again.`,
              status: 'unread'
            })
            return
          }
        } catch (error) {
          this.log(project.id, agent.id, task.id, 'error', `Visual QA skipped: ${(error as Error).message}`)
        }
      } else {
        this.log(project.id, agent.id, task.id, 'review', `Visual QA skipped: ${why}`)
      }
    }

    // Runtime accessibility: the source screen cannot see what JavaScript built,
    // so frontend deliverables also get their rendered DOM audited. Evidence for
    // the reviewer, not a gate: an audit pass is not conformance.
    let a11y = ''
    if (rendersPages && this.deps.a11yAudit) {
      try {
        await this.takeBrowser(task.id)
        const report: A11yReport = await this.deps.a11yAudit(project.id, this.reviewing.get(task.id)?.url)
        a11y = a11yDigest(report)
        this.log(project.id, agent.id, task.id, 'review', `Accessibility: ${a11y.split('\n')[0]}`)
      } catch (error) {
        this.log(project.id, agent.id, task.id, 'error', `Accessibility audit skipped: ${(error as Error).message}`)
      }
    }

    this.releaseBrowser(task.id)
    await this.closeReview(task.id)
    this.deps.store.updateTask(task.id, { status: 'review', review: visual?.ok ? `Visual QA passed: ${visual.summary}` : undefined })
    // Advisory lean findings are for the reviewer to judge, not to remove: a helper that
    // looks unused inside this diff may be called from a file the diff did not touch.
    const leanNote = lean && lean.findings.length ? lean.summary : ''
    await this.reviewTask(project, task.id, agent, {
      ...evidence,
      // The reviewer judges the rendered app too, not just the diff.
      summary: [visual?.ran ? `${evidence.summary} Visual QA: ${visual.summary}` : evidence.summary, checked, a11y, leanNote, browserDigest ? `Browser check: ${browserDigest.replace(/\n/g, ' | ')}` : '', notShown ? `The app was not seen running: ${notShown}` : ''].filter(Boolean).join(' ')
    })
    this.deps.notify()
  }

  private whereToSee(project: Project, preview: string | null): string {
    if (preview) return `open ${preview}`
    return profileProject(project.path).runCommand ? 'press Start in the preview panel (it runs the project\'s own server)' : 'the result is in the project folder'
  }

  private needsFromOwner(projectId: string, since: number): string[] {
    const handovers = this.deps.store.messages(projectId).filter((m) => m.type === 'handover' && m.createdAt >= since)
    return ownerNeeds(handovers.map((m) => m.content).join('\n'))
  }

  /** The address of the rendered project, opening it first when it only needs its files served. */
  private async rendered(project: Project): Promise<string | null> {
    try {
      await this.deps.openStatic?.(project)
    } catch (error) {
      this.log(project.id, null, null, 'error', `The site could not be opened: ${(error as Error).message}`)
    }
    return this.deps.previewUrl?.(project.id) ?? null
  }

  /** Ask the planner to write a specific follow-up for the retry; null when it cannot. */
  private async plannerFollowUp(
    project: Project,
    task: Task,
    evidence: { summary: string; changed: string[] },
    outputTail: string
  ): Promise<string | null> {
    try {
      const settings = this.deps.store.settings()
      const result = await runEngine(
        {
          engine: settings.plannerEngine,
          model: settings.plannerModel,
          endpoint: settings.plannerEndpoint || defaultEndpoint(settings.plannerEngine),
          system: REVIEW_SYSTEM,
          prompt: buildReviewAsk({
            title: task.title,
            acceptance: task.acceptance,
            evidence: evidence.summary,
            outputTail,
            changedFiles: evidence.changed
          }),
          cwd: project.path,
          maxTokens: 600,
          timeoutMs: 120_000
        },
        this.deps.creds
      )
      if (!result.ok) return null
      return parseFollowUp(result.text)
    } catch {
      return null
    }
  }

  /** What the owner asked for in this run, in their own words. A retry of one task keeps the brief of the run it came from. */
  private ownerBrief(projectId: string): string {
    const jobs = this.deps.store.jobs(projectId).sort((a, b) => b.createdAt - a.createdAt)
    return jobs.find((j) => !j.instruction.startsWith('Retry: '))?.instruction.trim() ?? ''
  }

  /**
   * The plan retells the brief, and a retelling loses names and numbers: workers once invented
   * their own routes and the review had nothing to compare them with. Everyone gets the original.
   */
  private briefBlock(projectId: string): string {
    const brief = this.ownerBrief(projectId)
    if (!brief) return ''
    let file: string | null = null
    const root = this.deps.store.project(projectId)?.path
    if (root && brief.length > BRIEF_CHARS) {
      try { file = join(root, '.ventriee', 'owner-brief.md'); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, brief) } catch { file = null }
    }
    const shown = cutBrief(brief, file)
    return `## What the owner asked for, in their words\n${shown}\n\nYour task is one part of this; others do the rest. Where the task text and the owner's words differ, the owner's words win.\n\n`
  }

  private taskPrompt(
    project: Project,
    task: Task,
    agent: Agent,
    team: Agent[],
    memoryBlock: string,
    dependencyContext: string,
    inbox: Array<{ sender: string; content: string }>,
    skills: Array<{ name: string; description: string; path: string }>,
    securityBlock = '',
    improved = '',
    threeDBlock = ''
  ) {
    const roster = team.map((a) => `- ${a.name} (${a.role}, ${a.title})`).join('\n')
    // A CLI session edits the workspace itself; an HTTP model cannot reach disk,
    // so its deliverable is the file-block contract and the studio writes the files.
    // Saying "create files" to an HTTP model produced prose about files and no files.
    const cli = isCliEngine(agent.engine)
    const writes = this.writesCode(agent.role, project.id)
    const rules = !writes
      ? `1. You are read-only: do not create, change or delete files. Your final answer is the deliverable, so put everything the next worker needs in it.
2. ${cli ? `Read what you need inside ${project.path}, and nothing outside it.` : 'You cannot run commands or open files: work from what is in this message and say what you could not check.'}
3. State facts with where you found them. Say plainly what you do not know.
4. Never include secrets.`
      : cli
      ? `1. Work inside ${project.path}. Do not touch anything outside it.
2. Actually create or modify files. Do not describe what you would do. Add a package by running the package manager without a version (npm install <name>), so you get the current release: a version from memory is old and may have known security holes.
3. Verify your own work by running the project's typecheck, build or tests when they exist. Stop every server or watcher you start before you finish.
4. Never print, log or commit secrets. Never run destructive commands (rm -rf, format, force push).
5. When finished, answer with: what you changed (file paths), how you verified it, and anything the next worker needs.`
      : `1. You cannot run commands or touch disk. The studio writes your files for you.
2. Deliver every file as a block in this exact form, and nothing else inside the block:
=== FILE: path/relative/to/workspace ===
<complete file content>
=== END FILE ===
3. Emit the complete file, never a diff, an excerpt or a description of it.
4. Use only relative paths inside ${project.path}. Never absolute paths, never ..
5. Never include secrets. Never propose destructive operations.
6. Do not expand the task. Deliver the file named in the acceptance criteria and what it directly needs, then stop.
7. After the blocks, state what each file is for and anything the next worker needs.`
    const job = this.deps.store.jobs(project.id).sort((a, b) => b.createdAt - a.createdAt)[0]
    const told = job ? this.needsFromOwner(project.id, job.createdAt) : []
    const mailPath = (name: string) => `.ventriee/mail/${name.replace(/[^A-Za-z0-9_-]/g, '_')}.md`
    const talking = cli && writes
      ? `Teammates may be working at the same time as you. Your mailbox is ${mailPath(agent.name)}: read it before you start and again between steps, and act on what it says. To tell a teammate something they need (a changed contract, a file you own, a question), append one line to their mailbox, for example ${mailPath(team[0]?.name ?? 'Kai')}, in exactly this form:
- from ${agent.name}: <one-line message>
Only message when it changes their work. Never edit anything else under .ventriee.`
      : `To tell a teammate something they need, add this block after your files (they get it when you finish):
=== MESSAGE TO: <teammate name> ===
<message>
=== END MESSAGE ===
Only message when it changes their work.`

    return `# Task: ${task.title}

You are ${agent.name}, ${agent.title} at Ventriee, working on the project "${project.name}" inside ${project.path}.

${
  improved ||
  `## Task
${task.description}

## Acceptance criteria
${task.acceptance}`
}
${reviewNotes(task.status, task.review)}
## Phase
${task.phase}

${this.briefBlock(project.id)}${projectDocsBlock(project.path, cli)}## Prior deliverables
${dependencyContext || '(this is the first task in the chain)'}

## Teammates (use them instead of guessing)
${roster || '(none)'}

## Talking to teammates
${team.length ? talking : '(you are working alone)'}

## Asking for another agent
${REQUEST_HELP}

## Available skills
${skills.length ? skills.map((s) => `- ${s.name}: ${s.description} (${s.path})`).join('\n') + (cli ? '\n\nRead a skill\'s SKILL.md before you rely on it. It holds the rules and examples; this line is only a pointer.' : playbook(skills)) : '(none installed)'}

${designKitBlock(agent.role)}
${designResearchBlock(this.template(agent.role) || agent.role === 'designer' || !this.writesCode(agent.role, project.id) ? agent.role : 'frontend', `${project.name} ${project.description} ${task.description}`)}
${methodBlock({ role: agent.role, status: task.status, text: `${task.title} ${task.description}`, writes })}
${writes && agent.role !== 'security' ? checklistBlock(`${task.title}. ${task.description}`) : ''}## Context for this task
${memoryBlock || '(nothing stored is relevant to this task)'}

## Unread messages addressed to you
${inbox.length ? inbox.map((m) => `- from ${m.sender}: ${m.content.slice(0, 600)}`).join('\n') : '(none)'}

${securityBlock}${threeDBlock ? `${threeDBlock}\n\n` : ''}## Rules
${rules}
${writes ? `
## Nothing may pretend to work
- A form, button or message must do what it says. Never tell a person something was sent, saved, booked or paid unless it really was.
- With no server to send to, open a ready-written WhatsApp message or email to the owner's own number or address, and word the button that way.
- When a key or an account is missing, use that message or say openly that it could not be sent. Quietly keeping it in a file is not sending. A server that could not deliver answers with an error, never with success and a note, so the page can take that other way.
- A phone number, email, address, opening time or price the owner did not give is never made up to look real. Show an obvious sample that reaches nobody (00000 00000, hello@example.com) and ask for the real one below.
- What the owner still has to supply never goes on a page visitors see. Leave out what a teammate will do. Put each item on its own line of your final answer, in plain words, and the owner gets it in the final report. The owner is not a programmer and answers in the chat, so name the thing (your phone number), never a file or a setting:
OWNER MUST: <what to get, where it goes, and what does not work until then>
${told.length ? `The owner has already been told the following. Do not say any of it again in other words:\n${told.map((need) => `- ${need}`).join('\n')}\n` : ''}
## Nothing internal in what gets published
- Reviews, findings and notes for the owner or a teammate go in your final answer, never in a file among the site's own files, where visitors could open them. Write such a file only when the task names it.
- When the task asks you to check and you find nothing to fix, change nothing and say what you checked.
` : ''}`
  }

  /**
   * R14: the dispatch hop. One rewrite on the configured optimizer model when there
   * is one, then the constraint pass that keeps the owner's text verbatim. Any
   * failure falls back to the local pass: a prompt hop must never block the work.
   */
  private async improveTaskPrompt(project: Project, task: Task, agent: Agent) {
    const s = this.deps.store.settings()
    if (s.promptImprove === false) return null
    let improved: string | null = null
    let note = ''
    const choice = s.optimizerModel
      ? { engine: s.optimizerEngine, model: s.optimizerModel, endpoint: s.optimizerEndpoint || defaultEndpoint(s.optimizerEngine) }
      : null
    if (choice && (isCliEngine(choice.engine) || this.deps.creds.configured(choice.engine))) {
      try {
        const result = await runEngine(
          {
            engine: choice.engine,
            model: choice.model,
            endpoint: choice.endpoint,
            system: IMPROVE_SYSTEM,
            prompt: `Task: ${task.title}\n\nRequirement as written:\n${task.description}\n\nAcceptance criteria:\n${task.acceptance}`,
            cwd: project.path,
            maxTokens: 900,
            timeoutMs: 90_000,
            stallMs: 45_000
          },
          this.deps.creds
        )
        if (result.ok && result.text.trim()) improved = result.text
        else note = result.error ?? 'the model returned nothing'
      } catch (error) {
        note = (error as Error).message
      }
    } else {
      note = s.optimizerModel ? `optimizer engine ${s.optimizerEngine} is not configured` : 'no optimizer model set'
    }
    try {
      return improveRequirement({
        title: task.title,
        description: task.description,
        acceptance: task.acceptance,
        improved,
        note,
        maxTokens: s.promptImproveBudget
      })
    } catch (error) {
      // Never let the hop stop the task: the unimproved text is still a valid prompt.
      this.log(project.id, agent.id, task.id, 'error', `Prompt improvement skipped: ${(error as Error).message}`)
      return null
    }
  }

  // ------------------------------------------------------------------ evidence
  private async evidenceDigest(root: string): Promise<{ files: Map<string, number>; git: string; repo?: boolean }> {
    const files = new Map<string, number>()
    const walk = (dir: string, depth: number) => {
      if (depth > 6) return
      let entries: string[]
      try {
        entries = readdirSync(dir)
      } catch {
        return
      }
      for (const entry of entries) {
        if (entry === 'node_modules' || entry === '.git' || entry === '.ventriee' || entry === 'dist' || entry === 'build' || entry === '.next' || entry === 'graphify-out') continue
        const full = join(dir, entry)
        try {
          const stat = statSync(full)
          if (stat.isDirectory()) walk(full, depth + 1)
          else files.set(relative(root, full), stat.mtimeMs)
        } catch {
          /* unreadable entries are not evidence */
        }
      }
    }
    if (existsSync(root)) walk(root, 0)
    let git = ''
    let repo = false
    try {
      const { stdout } = await exec('git', ['status', '--porcelain'], { cwd: root, timeout: 8000 })
      git = stdout.trim()
      repo = true
    } catch {
      git = ''
    }
    return { files, git, repo }
  }

  private checkEvidence(
    task: Task,
    before: { files: Map<string, number>; git: string },
    after: { files: Map<string, number>; git: string; repo?: boolean },
    output: string,
    written: string[] = [],
    alone = false
  ): { passed: boolean; summary: string; changed: string[]; removed: string[] } {
    // Files the studio wrote from this task's own answer are this task's, whatever folder they are in.
    const own = new Set(written.map((w) => w.replace(/\\/g, '/')))
    const changedAll: string[] = []
    for (const [file, mtime] of after.files) {
      const prev = before.files.get(file)
      if (!prev || prev !== mtime) changedAll.push(file.replace(/\\/g, '/'))
    }
    const removedAll = [...before.files.keys()].filter((f) => !after.files.has(f)).map((f) => f.replace(/\\/g, '/'))
    if (after.repo) {
      // In git, a touched file git ignores (a build cache such as .wrangler) is not the task's work,
      // and files an earlier attempt of this task changed still are: a retry often has nothing left to edit.
      // shortcut: porcelain paths are repo-relative, so this assumes the workspace is the repo root; fine for projects and worktrees.
      const dirty = porcelainPaths(after.git)
      const known = (f: string) => dirty.some((p) => p.endsWith('/') ? f.startsWith(p) : f === p)
      const kept = changedAll.filter(known)
      const atStart = this.startBaseline(task.id)
      for (const p of dirty) if (!atStart.includes(p) && !kept.includes(p) && !p.endsWith('/') && after.files.has(p.replace(/\//g, sep))) kept.push(p)
      changedAll.splice(0, changedAll.length, ...kept)
    }
    const writes = this.writesCode(task.role, task.projectId)
    // With concurrent writers on disjoint scopes, the workspace changes during this
    // task's window include other workers' files. Count only files this role owns,
    // plus root-level shared files (package.json, tsconfig, lockfiles) and folders no role
    // owns: a site's rooms/ or about/ once counted as "no files changed" and was built twice.
    // With nobody else writing, every change is this task's.
    const scope = scopeFor(task.role)
    const inScope = (file: string) => {
      if (alone || scope.includes(STAR) || own.has(file.replace(/\\/g, '/'))) return true
      const sepIdx = file.search(/[\\/]/)
      if (sepIdx < 0) return true
      const folder = file.slice(0, sepIdx)
      return scope.includes(folder) || !OWNED_FOLDERS.has(folder)
    }
    const changed = writes ? changedAll.filter(inScope) : changedAll
    const removed = writes ? removedAll.filter(inScope) : removedAll
    if (output.trim().length < 40) {
      return { passed: false, summary: 'Worker produced no meaningful output', changed, removed }
    }
    if (!writes) {
      return {
        passed: true,
        summary: `Analysis delivered (${output.length} chars, ${changed.length} file(s) touched)`,
        changed,
        removed
      }
    }
    if (!changed.length && !removed.length && before.git === after.git) {
      if (onlyChecks(task)) return { passed: true, summary: `Checked, nothing changed (report of ${output.length} chars)`, changed, removed }
      // Its work is merged already and it found nothing left to fix: the review decides if that is right.
      if (this.landed.has(task.id)) return { passed: true, summary: 'Nothing changed on this try; the work of earlier tries is already in the project', changed, removed }
      return { passed: false, summary: 'No files changed in the workspace', changed, removed }
    }
    const shown = changed.slice(0, 5).join(', ')
    return {
      passed: true,
      summary: `${changed.length} file(s) changed${removed.length ? `, ${removed.length} removed` : ''}${shown ? `: ${shown}` : ''}`,
      changed,
      removed
    }
  }

  // ------------------------------------------------------------------ review
  /**
   * Who checks this task. A reviewer the owner has checks everything; otherwise one is made
   * only for tasks the Conductor marked, on another model than the one that did the work.
   */
  private reviewerFor(project: Project, task: Task, tried: string[] = []): Agent | null {
    const roster = this.deps.store.agents(project.id)
    const own = roster.find((a) => a.role === 'reviewer' && a.enabled && !a.charter)
    if (own) return own
    if (!task.verify || !this.writesCode(task.role, project.id)) return null
    const found = this.agentFor(project, 'reviewer', roster, this.template('reviewer') ? [] : [REVIEWER], { origin: 'review', requestedBy: task.id })
    if (!found?.charter) return found ?? null
    const settings = this.deps.store.settings()
    const reviewer = this.busy(found) ? this.freeColleague(project, found, Math.max(1, settings.maxConcurrentSessions)) ?? found : found
    if (settings.routingMode === 'manual') return reviewer
    try {
      const ranked = routeModels({
        role: 'reviewer', writesCode: true, difficulty: 'high', models: this.deps.models().filter((m) => !this.isUnusable(m) && !BUILD_ONLY.includes(m.provider as EngineKind) && !tried.includes(`${m.provider}::${m.model}`)),
        costPreference: settings.costPreference, ...routeLimits(settings), profiles: settings.modelProfiles
      })
      const pays = (c: RouteChoice) => billing(c.option, settings.modelProfiles)
      const pick = ranked.find((c) => c.option.model !== task.model && pays(c) === pays(ranked[0])) ?? ranked[0]
      if (!pick) return reviewer
      const config = this.deps.providerConfigs().find((p) => p.id === pick.option.provider)
      const seat = { engine: (config?.engine ?? pick.option.provider) as EngineKind, model: pick.option.model, endpoint: config?.baseUrl ?? '', providerId: config?.id ?? null }
      this.deps.store.updateAgent(reviewer.id, seat)
      return { ...reviewer, ...seat }
    } catch (error) {
      this.log(project.id, reviewer.id, task.id, 'note', `No model for the review: ${(error as Error).message}`)
      return reviewer
    }
  }

  /** Changed files as text, for a reviewer whose model cannot open them. */
  private fileText(root: string, files: string[]): string {
    return files.slice(0, 8).map((f) => {
      try { return `--- ${f} ---\n${this.safe(readFileSync(join(root, f), 'utf8').slice(0, 6000))}` } catch { return `--- ${f} --- (could not be read)` }
    }).join('\n')
  }

  private async reviewTask(
    project: Project,
    taskId: string,
    worker: Agent,
    evidence: { passed: boolean; summary: string; changed: string[]; removed: string[] },
    tried: string[] = []
  ): Promise<void> {
    const tasks = this.deps.store.tasks(project.id)
    const task = tasks.find((t) => t.id === taskId)
    if (!task) return
    const reviewer = this.reviewerFor(project, task, tried)
    const providers = await detectProviders(this.deps.creds)
    const reviewerUsable = reviewer && providers.find((p) => p.engine === reviewer.engine)?.available
    if (!reviewer || !reviewerUsable) {
      // Be explicit: this task passed the mechanical evidence check, but no
      // independent review happened. The owner must be able to see that.
      const reason = !reviewer ? (task.verify ? 'the reviewer role is switched off' : 'the Conductor did not ask for one on this task') : `${reviewer.name}'s engine is unavailable`
      const note = `Evidence pass only — independent review did not run (${reason}). ${evidence.summary}`
      this.deps.store.updateTask(taskId, { status: 'done', review: note })
      this.deps.memory.recordTaskOutcome(task, worker, project, true, evidence.summary)
      this.deps.store.recordModelOutcome(taskId, worker.id, 'passed')
      this.log(project.id, worker.id, taskId, 'review', `Accepted on evidence alone: ${reason}`)
      return
    }

    this.deps.store.updateAgent(reviewer.id, { status: 'working', currentTaskId: taskId })
    this.deps.store.updateTask(taskId, { status: 'review' })
    this.deps.notify()
    const sessionId = newId('ses')
    const controller = new AbortController()
    this.runners.set(reviewer.id, controller)
    this.deps.store.insertSession({
      id: sessionId,
      projectId: project.id,
      agentId: reviewer.id,
      taskId,
      engine: reviewer.engine,
      model: reviewer.model,
      cwd: project.path,
      reasoning: reviewer.reasoning ?? 'auto',
      status: 'running',
      exitCode: null,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      externalId: null,
      command: '',
      startedAt: Date.now(),
      endedAt: null
    })

    // Part 17: a compliance screen the reviewer reasons over, instead of a legal opinion from nothing.
    let complianceBlock = ''
    try {
      let digest = this.compliance.get(project.id)
      if (digest === undefined) {
        digest = complianceDigest(scanComplianceProject(project.path))
        this.compliance.set(project.id, digest)
      }
      complianceBlock = `
Read-only compliance screen (already run for you):
${digest}
Flag anything here this task made worse or newly introduced. Items that need a human decision are the owner's to answer: name them in the reasoning, do not rule on them, and never state that the project is compliant. The worker cannot settle them, so they are never a blocker or a reason to fail.
`
    } catch (error) {
      this.log(project.id, reviewer.id, taskId, 'error', `Compliance screen skipped: ${(error as Error).message}`)
    }

    const result = await runEngine(
      {
        engine: reviewer.engine,
        model: reviewer.model,
        endpoint: reviewer.endpoint,
        providerId: reviewer.providerId,
        system: withRules(reviewer.instructions, project.path),
        prompt: `Review the delivered work for this task inside ${project.path}.

Task: ${task.title}
Requirements: ${task.description}
Acceptance criteria: ${task.acceptance}
Worker: ${worker.name} (${worker.role})
Evidence: ${evidence.summary}
Ventriee itself ran the project checks, the browser check and the visual check named there, on this work, just now. Take their
results as given. You may be in a read-only sandbox with no server and no browser: something you could not run yourself is
never a blocker or a reason to fail. Fail for what you can show in the code or in those results.
Files this task changed: ${evidence.changed.length ? evidence.changed.join(', ') : 'none'}
Files this task removed: ${evidence.removed.length ? evidence.removed.join(', ') : 'none'}

${this.briefBlock(project.id)}${projectDocsBlock(project.path, isCliEngine(reviewer.engine))}${complianceBlock}${isCliEngine(reviewer.engine) ? '' : `\nYou cannot open files, so here they are:\n${this.fileText(project.path, evidence.changed)}\n`}
Judge only what this task was asked to deliver, but fail it when its part differs from what the owner
specified above (a renamed route, field, file or status, another number), or when something only
pretends to work: a form that says "sent" or "we will confirm" without sending or saving anything
(also when a key the owner has not supplied yet is missing: follow what the server answers and what the page then says),
a button that does nothing, a note to the owner on a page visitors see. Read those files and check them against the
acceptance criteria. Other workers own other parts of this project: a failure elsewhere (a
broken build caused by files this task did not touch, an unfinished feature) is not this
task's failure, so do not fail it for one. If the task itself is incomplete or wrong, fail
it and name the file and the problem.
Answer with a JSON object only: {"verdict":"pass"|"fail","reasoning":"...","blockers":["..."],"confidence":0.0-1.0}
Confidence is your own certainty in the verdict. State it honestly: a low value on a pass means the work needs a stronger look on a retry.`,
        cwd: project.path,
        maxTokens: 16000,
        // A CLI reviewer reads files and runs the project's checks; 8 minutes cut
        // Vera off mid-transcript and lost the verdict. Honour the owner's
        // session timeout, the same one workers get.
        timeoutMs: Math.max(2, this.deps.store.settings().sessionTimeoutMinutes) * 60 * 1000,
        reasoning: reviewer.reasoning ?? 'auto',
        signal: controller.signal,
        onChunk: (chunk) =>
          this.deps.emit.emit('output', { sessionId, agentId: reviewer.id, taskId, chunk: this.safe(chunk) })
      },
      this.deps.creds
    )
    const reviewText = this.safe(result.text)
    this.runners.delete(reviewer.id)
    this.deps.store.updateSession(sessionId, {
      status: result.ok ? 'done' : 'failed',
      exitCode: result.ok ? 0 : 1,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      costUsd: result.costUsd,
      command: this.safe(result.command),
      endedAt: Date.now()
    })
    this.deps.store.updateAgent(reviewer.id, { status: 'idle', currentTaskId: null })

    // The reviewer answers with one JSON object; a CLI reviewer wraps it in its
    // transcript. Keep the verdict's reasoning, not the transcript head, or the
    // owner is shown the shell commands the reviewer ran instead of its finding.
    const parsed = parseVerdict(reviewText)
    const blockers = parsed.blockers.length ? ` Blockers: ${parsed.blockers.join('; ')}` : ''

    if (!result.ok || parsed.verdict === null) {
      // The owner stopped the run mid-review: the verdict is void, and the task
      // goes back for rework instead of being accepted on evidence alone.
      if (controller.signal.aborted) {
        this.deps.store.updateTask(taskId, { status: 'rework', review: 'Stopped by owner during review' })
        this.log(project.id, reviewer.id, taskId, 'review', 'Stopped by owner during review')
        this.deps.notify()
        return
      }
      // The reviewer ran but returned no usable verdict. Accepting it silently
      // would claim an independent review that did not happen, so say so.
      const broken = result.ok ? null : failureScope(result.error ?? '')
      if (broken && reviewer.charter) this.markUnusable(reviewer.engine, reviewer.model, broken)
      if (reviewer.charter && allowanceSpent(result.error ?? '')) this.spent.set(`${reviewer.engine}::${reviewer.model}`, Date.now())
      const reason = !result.ok ? 'the reviewer session failed' : `${reviewer.name} returned no JSON verdict`
      // Another model may still give the verdict this task was marked for.
      const seat = (a: Agent) => `${a.providerId ?? a.engine}::${a.model}`
      const asked = [...tried, seat(reviewer)]
      const next = reviewer.charter && asked.length < 3 ? this.reviewerFor(project, task, asked) : null
      if (next && !asked.includes(seat(next))) {
        this.log(project.id, reviewer.id, taskId, 'review', `No verdict from ${reviewer.model || ENGINE_LABELS[reviewer.engine]} (${reason}), so ${next.model || ENGINE_LABELS[next.engine]} is asked`)
        return this.reviewTask(project, taskId, worker, evidence, asked)
      }
      const note = `Evidence pass only — independent review did not run (${reason}). ${evidence.summary}`
      this.deps.store.updateTask(taskId, { status: 'done', review: note.slice(0, 900) })
      this.deps.memory.recordTaskOutcome(task, worker, project, true, evidence.summary)
      this.deps.store.recordModelOutcome(taskId, worker.id, 'passed')
      this.deps.store.addMessage({
        projectId: project.id,
        taskId,
        sender: reviewer.id,
        recipient: worker.id,
        type: 'review',
        content: `No verdict for "${task.title}" (${reason}). Raw output:\n${reviewText.slice(-1500)}`,
        status: 'unread'
      })
      this.log(project.id, reviewer.id, taskId, 'review', `Accepted on evidence alone: ${reason}`)
      this.deps.notify()
      return
    }

    const passed = parsed.verdict === 'pass'
    this.deps.store.updateTask(taskId, {
      status: passed ? 'done' : 'rework',
      review: `Reviewer ${reviewer.name}: ${passed ? 'pass' : 'fail'} — ${parsed.reasoning}${blockers}`.slice(0, 4000), // the retry works from this, so a cut here loses findings
      // R19: a stated low certainty escalates the retry even on its first failure.
      reviewConfidence: parsed.confidence
    })
    this.deps.memory.recordTaskOutcome(task, worker, project, passed, evidence.summary)
    this.deps.store.recordModelOutcome(taskId, worker.id, passed ? 'passed' : 'rework')
    this.deps.store.addMessage({
      projectId: project.id,
      taskId,
      sender: reviewer.id,
      recipient: passed ? 'orchestrator' : worker.id,
      type: 'review',
      content: `${passed ? 'PASS' : 'FAIL'} for "${task.title}"\n${parsed.reasoning}${blockers}`,
      status: 'unread'
    })
    this.log(project.id, reviewer.id, taskId, 'review', `Review ${passed ? 'passed' : 'failed'} for "${task.title}"`)
    this.deps.notify()
  }

  // ------------------------------------------------------------------ controls
  stopAgent(agentId: string) {
    this.runners.get(agentId)?.abort()
    this.deps.store.updateAgent(agentId, { status: 'idle', currentTaskId: null })
    this.deps.notify()
  }

  pauseAgent(agentId: string) {
    this.paused.add(agentId)
    this.deps.store.updateAgent(agentId, { status: 'waiting' })
    this.deps.notify()
  }

  resumeAgent(agentId: string) {
    this.paused.delete(agentId)
    this.deps.store.updateAgent(agentId, { status: 'idle' })
    this.deps.notify()
  }

  stopRun(projectId: string) {
    this.stopping.add(projectId)
    for (const agent of this.deps.store.agents(projectId)) {
      this.runners.get(agent.id)?.abort()
    }
    for (const task of this.deps.store.tasks(projectId)) {
      if (task.status === 'running' || task.status === 'review') {
        this.deps.store.updateTask(task.id, { status: 'rework', review: task.review || 'Stopped by owner' })
      }
    }
    this.log(projectId, null, null, 'stop', 'Owner stopped the run')
    this.deps.notify()
  }

  approveTask(taskId: string) {
    const task = this.deps.store.task(taskId)
    if (!task) return
    const project = this.deps.store.project(task.projectId)
    // The gate is a state machine: only a task in `approval` moves, and approve
    // finishes it so the run's loop no longer counts it as active.
    const patch = approvalTransition(task, true)
    if (!patch) return
    this.deps.store.updateTask(taskId, patch)
    if (project) this.deps.memory.appendProgress(project.id, `Owner approved "${task.title}"`)
    this.log(task.projectId, task.agentId, taskId, 'approval', `"${task.title}" approved by owner`)
    this.deps.notify()
  }

  rejectTask(taskId: string, reason: string) {
    const task = this.deps.store.task(taskId)
    if (!task) return
    const patch = approvalTransition(task, false, reason)
    if (!patch) return
    this.deps.store.updateTask(taskId, patch)
    if (task.agentId) {
      this.deps.store.addMessage({
        projectId: task.projectId,
        taskId,
        sender: 'owner',
        recipient: task.agentId,
        type: 'request',
        content: `Rejected "${task.title}": ${reason.trim() || 'no reason given'}`,
        status: 'unread'
      })
    }
    this.log(task.projectId, task.agentId, taskId, 'approval', `"${task.title}" rejected by owner: ${reason.trim() || 'no reason given'}`)
    this.deps.notify()
  }

  retryTask(taskId: string) {
    const task = this.deps.store.task(taskId)
    if (!task) return
    // The queue only picks tasks under the retry cap, so a manual retry must reset
    // attempts or an exhausted task is set ready and silently ignored (run #27).
    this.repeats.delete(taskId)
    this.recovered.delete(taskId)
    this.deps.store.updateTask(taskId, { status: 'ready', attempts: 0, review: 'Retry requested by owner' })
    this.resting.delete(taskId)
    this.deps.store.updateAgent(task.agentId ?? '', { status: 'idle' })
    // A retry after the job closed needs a fresh job to drive the queue, or the
    // ready task never runs (run #28). Run the existing queue directly: re-planning
    // (executeJob) would duplicate the whole pipeline.
    const project = task.projectId ? this.deps.store.project(task.projectId) : null
    if (project && !this.deps.store.runningJob(project.id)) {
      const job: Job = {
        id: newId('job'),
        projectId: project.id,
        instruction: `Retry: ${task.title}`,
        status: 'running',
        planSource: 'heuristic',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        error: null
      }
      this.deps.store.insertJob(job)
      this.stopping.delete(project.id)
      this.drive(job, project)
    }
    this.deps.notify()
  }

  /** Direct instruction to a single worker, outside the queue. */
  async instruct(agentId: string, text: string) {
    const agent = this.deps.store.agent(agentId)
    if (!agent) throw new Error('Worker not found')
    const project = this.deps.store.project(agent.projectId)
    if (!project) throw new Error('Project not found')
    this.deps.store.addMessage({
      projectId: project.id,
      taskId: agent.currentTaskId,
      sender: 'owner',
      recipient: agentId,
      type: 'owner',
      content: text,
      status: 'unread'
    })
    const existing = this.deps.store.tasks(project.id).find(
      (t) => t.agentId === agentId && ['running', 'ready', 'rework'].includes(t.status)
    )
    if (existing && existing.status !== 'running') {
      this.deps.store.updateTask(existing.id, {
        description: `${existing.description}\n\nOwner instruction: ${text}`
      })
      this.deps.notify()
      return
    }
    const task: Task = {
      id: newId('tsk'),
      projectId: project.id,
      parentId: null,
      title: `Direct instruction: ${text.slice(0, 60)}`,
      description: text,
      acceptance: 'Owner instruction carried out and reported with evidence.',
      role: agent.role,
      agentId,
      status: 'ready',
      dependsOn: [],
      output: '',
      review: '',
      attempts: 0,
      phase: 'build',
      engine: null,
      model: null,
      endpoint: null,
      routedBy: null,
      createdAt: Date.now(),
      updatedAt: Date.now()
    }
    this.deps.store.insertTask(task)
    this.deps.notify()
    const job = this.deps.store.runningJob(project.id)
    if (job && this.stopping.has(project.id)) {
      // The stopping run's queue is about to exit, so a task inserted now would
      // never be scheduled. Refuse loudly instead of stranding it.
      throw new Error('A run is stopping. Wait a moment and try again.')
    }
    if (!job) {
      const jobRecord: Job = {
        id: newId('job'),
        projectId: project.id,
        instruction: text,
        status: 'running',
        planSource: 'heuristic',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        error: null
      }
      this.deps.store.insertJob(jobRecord)
      void this.runQueue(jobRecord, project).then(() => {
        this.deps.store.updateJob(jobRecord.id, { status: 'done' })
        this.deps.notify()
      })
    }
  }

  /** Manual or orchestrator assignment of an approved prompt. */
  async assignPrompt(input: AssignPromptInput): Promise<{ jobId: string; taskCount: number }> {
    const project = this.deps.store.project(input.projectId)
    if (!project) throw new Error('Project not found')
    if (this.deps.store.runningJob(project.id)) throw new Error('A run is already active for this project')
    const stored = this.deps.store.prompt(input.promptId)
    if (!stored) throw new Error('Prompt not found')
    // Answers ride on the brief (and so on the job record), not the saved prompt revision.
    const prompt = { ...stored, body: foldClarifications(stored.body, input.clarifications) }
    if (!existsSync(project.path)) throw new Error(`Project workspace does not exist: ${project.path}`)
    // Same reason as startRun: a stop recorded while no run was active must not
    // make this new run exit on its first queue check without doing anything.
    this.stopping.delete(project.id)

    const roster = this.ensureRoster(project)
    const settings = this.deps.store.settings()
    const routed: Array<{ agent: Agent; engine: EngineKind; model: string; endpoint: string; routedBy: RoutingMode }> = []

    for (const pick of input.agents ?? []) {
      const agent = roster.find((a) => a.id === pick.agentId && a.enabled)
      if (!agent) throw new Error('One of the selected workers is missing or disabled')
      const config = this.configFor(agent, pick, settings.routingMode, routed.map((r) => r.model))
      routed.push({ agent, ...config })
      // Persisting the choice is the difference between a label and real routing.
      this.deps.store.updateAgent(agent.id, { engine: config.engine, model: config.model, endpoint: config.endpoint, providerId: config.providerId ?? null })
    }

    const job: Job = {
      id: newId('job'),
      projectId: project.id,
      instruction: foldClarifications(stored.body.slice(0, 2000), input.clarifications),
      status: 'running',
      planSource: 'heuristic',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      error: null
    }
    this.deps.store.insertJob(job)
    // A real build (most brief sections answered) gets the project docs set in docs/; small edits do not.
    if (settings.projectDocs !== false) {
      try {
        const written = writeProjectDocs(project.path, stored.body, input.clarifications)
        if (written.length) this.log(project.id, null, null, 'plan', `Wrote ${written.length} project docs: ${written.join(', ')}`)
        await this.commitOwn(project, written, 'Add project docs')
      } catch (error) {
        this.log(project.id, null, null, 'note', `Project docs skipped: ${(error as Error).message}`)
      }
    }

    const assignment: Assignment = {
      id: newId('asg'),
      projectId: project.id,
      promptId: prompt.id,
      jobId: job.id,
      mode: input.mode,
      agents: routed.map((r) => ({ agentId: r.agent.id, name: r.agent.name, model: `${r.engine} ${r.model}`.trim() })),
      createdAt: Date.now()
    }
    this.deps.store.addAssignment(assignment)
    this.deps.notify()

    if (input.mode === 'orchestrator') {
      void this.executeAssignedJob(job, project, roster, prompt.body, input.note, routed)
    } else {
      // R11: manual mode picks real workers before planning, so the forecast can
      // run here. Nothing is queued when the priced team cannot fit today's caps.
      const forecast = this.forecast(routed.map((r) => ({ role: r.agent.role })), project.id)
      if (forecast.refusal) {
        this.refuseRun(job, project, '', forecast)
        return { jobId: job.id, taskCount: 0 }
      }
      this.queueAssignedTasks(project, routed, prompt, input.note, forecast.text)
      this.drive(job, project)
    }
    return { jobId: job.id, taskCount: input.mode === 'manual' ? routed.length : 0 }
  }

  /** Work through the tasks already queued for a project, then close and report the run. */
  private drive(job: Job, project: Project) {
    void this.runQueue(job, project)
      .then(() => this.closeAssignedRun(job, project, { skipped: [], forecast: null }))
      .catch((error) => {
        this.deps.store.updateJob(job.id, { status: 'failed', error: (error as Error).message })
        this.log(project.id, null, null, 'error', `Run failed: ${(error as Error).message}`)
      })
      // Without this a single stop left the flag set forever, so every later
      // manual assignment queued work that never started (run #23: task left
      // ready, zero sessions, job closed clean).
      .finally(() => {
        this.stopping.delete(project.id)
        this.retireDone(project, true)
        this.deps.notify()
      })
  }

  /**
   * Carry on with a run that was stopped, failed or cut off by a restart. The task graph is
   * in the database, so finished work stays finished and only the rest runs, without planning
   * again. Returns how many tasks are left.
   */
  resumeRun(projectId: string): number {
    const project = this.deps.store.project(projectId)
    if (!project) throw new Error('Project not found')
    if (this.deps.store.runningJob(projectId)) throw new Error('A run is already active for this project')
    const left = this.deps.store.tasks(projectId).filter((t) => t.status !== 'done')
    if (!left.length) throw new Error('Everything in this project is already finished')
    for (const task of left) {
      this.repeats.delete(task.id)
      this.recovered.delete(task.id)
      this.resting.delete(task.id)
      // As rework, a task that was tried before is told what was wrong with it.
      const tried = task.review && task.dependsOn.every((id) => !left.some((t) => t.id === id))
      if (needsAttention(task)) this.deps.store.updateTask(task.id, { status: tried ? 'rework' : task.dependsOn.length ? 'blocked' : 'ready', attempts: 0 })
    }
    const last = this.deps.store.jobs(projectId).sort((a, b) => b.createdAt - a.createdAt)[0]
    const job: Job = {
      id: newId('job'), projectId, instruction: last?.instruction ?? 'Resume unfinished work', status: 'running',
      planSource: last?.planSource ?? 'heuristic', createdAt: Date.now(), updatedAt: Date.now(), error: null
    }
    this.restNotice.delete(projectId)
    this.deps.store.insertJob(job)
    this.stopping.delete(projectId)
    this.log(projectId, null, null, 'plan', `Resumed: ${left.length} unfinished task(s), finished work kept`)
    this.drive(job, project)
    this.deps.notify()
    return left.length
  }

  /** Orchestrator mode: the planner breaks the approved prompt into tasks. */
  private async executeAssignedJob(
    job: Job,
    project: Project,
    roster: Agent[],
    brief: string,
    note: string | undefined,
    routed: Array<{ agent: Agent; engine: EngineKind; model: string; endpoint: string; routedBy: RoutingMode }>
  ) {
    try {
      const [plan] = await Promise.all([this.makePlan(project, note ? `${brief}\n\nOwner note: ${note}` : brief, roster), this.rememberGates(project, brief)])
      this.deps.store.updateJob(job.id, { planSource: plan.source })
      const forecast = this.forecast(plan.tasks, project.id)
      if (forecast.refusal) {
        this.refuseRun(job, project, plan.summary, forecast)
        return
      }
      // Only the workers the owner picked take part, plus specialists this plan hires. Work for
      // anyone else is left out here: queued as blocked, the queue would promote and run it.
      if (routed.length) {
        const picked = new Set(routed.map((r) => r.agent.role))
        const left = plan.tasks.filter((t) => !picked.has(t.role) && roster.some((a) => a.role === t.role))
        dropTasks(plan, left)
        plan.skipped.push(...left.map((t) => `${t.title} (${t.role} is not in the selected team)`))
        if (!plan.tasks.length) throw new Error('The plan has no work for the workers you picked. Add more workers and try again.')
      }
      await this.documentBuild(project, brief, plan, roster)
      const assigned = this.persistPlan(project, plan, roster)
      const change = await this.recordChange(project, note ? `${brief}\n\nOwner note: ${note}` : brief, plan)
      this.deps.store.addMessage({
        projectId: project.id,
        taskId: null,
        sender: 'orchestrator',
        recipient: 'owner',
        type: 'note',
        content: `${plan.summary}\n\n${assigned} tasks queued from the approved prompt (${plan.source} plan).${plan.skipped.length ? `\nSkipped: ${plan.skipped.join('; ')}` : ''}${teamLine(plan)}\n\n${forecast.text}`.trimEnd(),
        status: 'read'
      })
      await this.runQueue(job, project)
      if (change) await this.closeChange(project, change, this.deps.store.tasks(project.id))
      await this.closeAssignedRun(job, project, { skipped: plan.skipped, forecast })
    } catch (error) {
      this.deps.store.updateJob(job.id, { status: 'failed', error: (error as Error).message })
      this.log(project.id, null, null, 'error', `Assigned run failed: ${(error as Error).message}`)
    } finally {
      this.stopping.delete(project.id)
      for (const agent of this.deps.store.agents(project.id)) {
        if (agent.status === 'working') this.deps.store.updateAgent(agent.id, { status: 'idle', currentTaskId: null })
      }
      this.retireDone(project, true)
      this.deps.notify()
    }
  }

  /** Assigned work closes the same way a planned run does: repair, settle the job, report in the chat. */
  private async closeAssignedRun(job: Job, project: Project, plan: { skipped: string[]; forecast: PlanForecast | null }) {
    const before = this.deps.store.tasks(project.id).filter(needsAttention)
    // R18: repair the delivered project before reporting it finished.
    const repair = before.length || this.stopping.has(project.id) ? null : await this.repairProject(job, project)
    const tasks = this.deps.store.tasks(project.id)
    const failed = tasks.filter(needsAttention)
    this.deps.store.updateJob(job.id, {
      status: this.stopping.has(project.id) ? 'stopped' : failed.length ? 'failed' : 'done',
      error: failed.length ? `${failed.length} task(s) need attention` : null
    })
    const preview = await this.rendered(project)
    const verified = await this.verified(project, preview)
    // R21: the run reports here, in the chat, not on a separate screen.
    this.deps.store.addMessage({
      projectId: project.id,
      taskId: null,
      sender: 'orchestrator',
      recipient: 'owner',
      type: 'note',
      content: outcomeReport({
        ended: this.stopping.has(project.id) ? 'stopped' : 'done',
        failed,
        done: tasks.filter((t) => t.status === 'done'),
        skipped: plan.skipped,
        where: this.whereToSee(project, preview),
        needs: this.needsFromOwner(project.id, job.createdAt),
        forecast: plan.forecast ? this.forecastVsActual(plan.forecast, tasks) : null,
        repair: repair?.summary ?? null,
        stillFailing: repair?.stillFailing,
        ready: verified.ready,
        checks: await this.backgroundChecks(project)
      }) + (verified.line ? `\n\n${verified.line}` : ''),
      status: 'read'
    })
  }

  /** Manual mode: one real task per selected worker, no planner involved. */
  private queueAssignedTasks(
    project: Project,
    routed: Array<{ agent: Agent; engine: EngineKind; model: string; endpoint: string; routedBy: RoutingMode }>,
    prompt: { id: string; title: string; body: string },
    note?: string,
    forecastText = ''
  ) {
    for (const item of routed) {
      const task: Task = {
        id: newId('tsk'),
        projectId: project.id,
        parentId: null,
        title: `${prompt.title || 'Approved prompt'}: ${item.agent.title}`,
        // Each worker gets the part of the brief its role owns, not the whole
        // document: a designer answering the auth and billing sections burns its
        // budget on other people's work and gets it wrong.
        description: `${scopeToRole(prompt.body, item.agent.role)}${note ? `\n\nOwner note: ${note}` : ''}`,
        // Naming the deliverable makes "finished" reachable. Without it a worker
        // decides for itself how much work the brief implies and never stops.
        acceptance: `Deliver ${DELIVERABLE_BY_ROLE[item.agent.role] ?? 'your part of the approved prompt'} with evidence in the workspace. Stop when that is complete; do not expand into other roles' work.`,
        role: item.agent.role,
        agentId: item.agent.id,
        status: 'ready',
        dependsOn: [],
        output: '',
        review: '',
        attempts: 0,
        phase: phaseForRole(item.agent.role),
        engine: item.engine,
        model: item.model,
        endpoint: item.endpoint,
        routedBy: item.routedBy,
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
      this.deps.store.insertTask(task)
    }
    this.deps.store.addMessage({
      projectId: project.id,
      taskId: null,
      sender: 'orchestrator',
      recipient: 'owner',
      type: 'note',
      content: `Approved prompt assigned manually to ${routed.map((r) => r.agent.name).join(', ')}.${forecastText ? `\n\n${forecastText}` : ''}`,
      status: 'read'
    })
  }

  /**
   * Resolve the engine/model a worker will actually run with. In manual mode the
   * worker's own configuration wins; in automatic mode the router picks; in
   * hybrid mode the worker default wins unless it has none.
   */
  private configFor(
    agent: Agent,
    pick: { model?: string; providerId?: string | null; engine?: EngineKind; endpoint?: string },
    mode: RoutingMode,
    inUse: string[]
  ): { engine: EngineKind; model: string; endpoint: string; providerId?: string | null; routedBy: RoutingMode } {
    const providerId = pick.providerId ?? null
    const model = pick.model
    const fromProvider = providerId ? this.deps.providerConfigs().find((p) => p.id === providerId) : null
    if (providerId && !fromProvider) throw new Error('The chosen provider no longer exists')

    // A pick always carries its own engine, because built-in providers (Ollama,
    // OpenAI, ...) have no provider row. Without this an Ollama model name
    // would be handed to whichever engine the worker happened to use before.
    if (model?.trim()) {
      return {
        engine: (fromProvider?.engine ?? pick.engine ?? agent.engine) as EngineKind,
        model: model.trim(),
        endpoint: fromProvider?.baseUrl ?? pick.endpoint ?? agent.endpoint,
        providerId,
        routedBy: mode
      }
    }
    if (fromProvider) {
      return { engine: fromProvider.engine, model: fromProvider.models[0] ?? '', endpoint: fromProvider.baseUrl, providerId, routedBy: mode }
    }
    if (mode === 'manual' || (mode === 'hybrid' && agent.model.trim())) {
      return { engine: agent.engine, model: agent.model, endpoint: agent.endpoint, providerId: agent.providerId ?? null, routedBy: mode }
    }
    try {
      const choice = routeModel({
        role: agent.role,
        writesCode: this.writesCode(agent.role, agent.projectId),
        models: this.deps.models(),
        costPreference: this.deps.store.settings().costPreference,
        ...routeLimits(this.deps.store.settings()),
        inUse,
        profiles: this.deps.store.settings().modelProfiles,
        outcomes: this.deps.store.modelOutcomeStats()
      })
      if (!choice) {
        // No discovered models: keep the worker's own config rather than guessing.
        return { engine: agent.engine, model: agent.model, endpoint: agent.endpoint, providerId: agent.providerId ?? null, routedBy: 'manual' }
      }
      const config = this.deps.providerConfigs().find((p) => p.id === choice.option.provider)
      return {
        engine: (config?.engine ?? choice.option.provider) as EngineKind,
        model: choice.option.model,
        endpoint: config?.baseUrl ?? '',
        providerId: config?.id ?? null,
        routedBy: mode
      }
    } catch {
      // Tiny-only pool for this role: keep the worker's own config instead of
      // aborting the whole assignment; the per-task fail-fast still applies at run time.
      return { engine: agent.engine, model: agent.model, endpoint: agent.endpoint, providerId: agent.providerId ?? null, routedBy: 'manual' }
    }
  }

  /** Lessons come from accepted work, never from a worker's own claim. */
  private extractLessons(project: Project) {
    const done = this.deps.store.tasks(project.id).filter((t) => t.status === 'done')
    if (!done.length) return
    const summary = done
      .slice(-6)
      .map((t) => `${t.title} (${t.role})`)
      .join('; ')
    this.deps.memory.appendProgress(project.id, `Run closed with verified work: ${summary}`)
    const skillPath = `skills/verified-${project.id}.md`
    this.deps.memory.save({
      path: skillPath,
      title: `Verified workflow: ${project.name}`,
      body: `# Verified workflow\n\nProject: ${project.name}\n\n## Proven steps\n${done.map((t) => `- ${t.title} — ${t.review.slice(0, 200)}`).join('\n')}\n\n## Reuse\nReuse this sequence for similar briefs. Only keep steps whose evidence passed.\n`,
      scope: 'skill',
      projectId: project.id,
      tags: ['workflow', 'verified'],
      confidence: 0.8,
      source: 'orchestrator',
      evidence: 'tasks accepted after evidence check'
    })
    this.deps.store.upsertSkill({
      id: `skill_${project.id}`,
      name: `verified-workflow-${project.id}`,
      description: `Proven delivery sequence from ${project.name}`,
      path: skillPath,
      enabled: true,
      version: '1.0.0',
      uses: 0,
      successes: 0,
      source: 'auto-extracted',
      updatedAt: Date.now()
    })
    this.log(project.id, null, null, 'memory', 'Verified lessons and a reusable workflow skill were recorded')
  }

  private log(projectId: string, agentId: string | null, taskId: string | null, type: string, message: string) {
    this.deps.store.addEvent({ projectId, agentId, taskId, type, message: this.safe(message) })
    this.deps.notify()
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
