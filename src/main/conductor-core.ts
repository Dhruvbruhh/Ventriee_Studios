/**
 * The conductor's deterministic core: the JSON schemas, the output validators,
 * and the pure fallback functions used when the model is absent or returns
 * something that does not validate. This file never touches node-llama-cpp,
 * so it is importable (and testable) without loading native binaries.
 */
import type { ModelOption } from '../shared/types'
import { routeModels } from '../shared/routing'
import { heuristicPlan } from './planner'

export interface ConductorTask {
  title: string
  kind: string
  prompt: string
  needs: string[]
}

export interface ConductorPlan { tasks: ConductorTask[] }

export interface ConductorRoute { engine: string; model: string; why: string }

export type RecoverAction = 'retry' | 'fallback' | 'ask' | 'wait'

export interface ConductorRecover {
  action: RecoverAction
  /** The engine to fall back to, when action is "fallback". */
  engine?: string
  note: string
}

// ------------------------------------------------------------------ schemas
// JSON Schema ($) that maps 1:1 onto the validators below. They are used both
// to build the LlamaJsonSchemaGrammar constraint and to validate model output.

export const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    tasks: {
      type: 'array',
      minItems: 3,
      maxItems: 8,
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', minLength: 1 },
          kind: { type: 'string', enum: ['research', 'design', 'build', 'review', 'qa', 'deploy'] },
          prompt: { type: 'string', minLength: 1 },
          needs: { type: 'array', items: { type: 'string' } }
        },
        required: ['title', 'kind', 'prompt', 'needs']
      }
    }
  },
  required: ['tasks']
} as const

export const ROUTE_SCHEMA = {
  type: 'object',
  properties: {
    engine: { type: 'string', minLength: 1 },
    model: { type: 'string', minLength: 1 },
    why: { type: 'string', minLength: 1 }
  },
  required: ['engine', 'model', 'why']
} as const

const RECOVER_ACTIONS = ['retry', 'fallback', 'ask', 'wait']
export const RECOVER_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: RECOVER_ACTIONS },
    engine: { type: 'string' },
    note: { type: 'string', minLength: 1 }
  },
  required: ['action', 'note']
} as const

export const COMPRESS_SCHEMA = {
  type: 'object',
  properties: {
    text: { type: 'string' }
  },
  required: ['text']
} as const

// ------------------------------------------------------------------ validators
// Each takes the model's raw text and returns the typed result, or null when
// the output is not the requested JSON. The caller falls back to the
// deterministic function on null.

const hasKeys = (o: unknown, keys: string[]): o is Record<string, unknown> =>
  typeof o === 'object' && o !== null && keys.every((k) => k in (o as Record<string, unknown>))

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

const TASK_KINDS = new Set(['research', 'design', 'build', 'review', 'qa', 'deploy'])

export function parsePlanShape(o: unknown): ConductorPlan | null {
  if (!hasKeys(o, ['tasks']) || !Array.isArray(o.tasks)) return null
  const tasks: ConductorTask[] = []
  for (const raw of o.tasks) {
    if (!hasKeys(raw, ['title', 'kind', 'prompt', 'needs'])) return null
    const title = str(raw.title)
    const kind = str(raw.kind)
    const prompt = str(raw.prompt)
    if (!title || !kind || !TASK_KINDS.has(kind) || !prompt || !Array.isArray(raw.needs) || !raw.needs.every((n) => typeof n === 'string')) return null
    tasks.push({ title, kind, prompt, needs: raw.needs as string[] })
  }
  return tasks.length ? { tasks } : null
}

export function parseRouteShape(o: unknown): ConductorRoute | null {
  if (!hasKeys(o, ['engine', 'model', 'why'])) return null
  const engine = str(o.engine)
  const model = str(o.model)
  const why = str(o.why)
  return engine && model && why ? { engine, model, why } : null
}

export function parseRecoverShape(o: unknown): ConductorRecover | null {
  if (!hasKeys(o, ['action', 'note'])) return null
  const action = typeof o.action === 'string' ? (o.action as RecoverAction) : null
  if (!action || !RECOVER_ACTIONS.includes(action)) return null
  const note = str(o.note)
  if (!note) return null
  const engine = typeof o.engine === 'string' && o.engine.trim() ? o.engine.trim() : undefined
  return { action, ...(engine ? { engine } : {}), note }
}

export function parseCompressShape(o: unknown): { text: string } | null {
  if (!hasKeys(o, ['text'])) return null
  const text = str(o.text)
  return text ? { text } : null
}

/** Parse raw model text into a JSON object, or null when it is not JSON. */
export function parseJsonObject(raw: string): unknown | null {
  const t = raw.trim()
  if (!t) return null
  try {
    const v = JSON.parse(t)
    return typeof v === 'object' && v !== null ? v : null
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ deterministic fallbacks

/** Approximate token count from characters (English text ≈ 4 chars/token). */
export const charsToTokens = (text: string) => Math.max(1, Math.round(text.length / 4))

const KIND_FROM_ROLE: Record<string, string> = {
  researcher: 'research', architect: 'design', designer: 'design', frontend: 'build',
  backend: 'build', integration: 'build', reviewer: 'review', qa: 'qa',
  fixer: 'build', seo: 'build', aeo: 'build', deployment: 'deploy', security: 'review'
}

/** A plan from the existing deterministic planner, remapped to the conductor shape. */
export function planDet(intent: string): ConductorPlan {
  const plan = heuristicPlan(intent)
  const tasks = plan.tasks.map((t) => ({
    title: t.title,
    kind: KIND_FROM_ROLE[t.role] ?? 'build',
    prompt: `${t.description}\n\nAcceptance: ${t.acceptance}`,
    needs: t.dependsOnKeys.map((k) => {
      const dep = plan.tasks.find((p) => p.key === k)
      return dep ? dep.title : k
    })
  }))
  return tasks.length ? { tasks } : { tasks: [{ title: 'Plan the brief', kind: 'research', prompt: intent, needs: [] }] }
}

/** Route from the existing capability router, first ranked choice. */
export function routeDet(task: { title: string; kind: string; prompt: string; needs: string[] }, engines: ModelOption[]): ConductorRoute | null {
  if (!engines.length) return null
  const kind = task.kind
  const role = kind === 'review' ? 'reviewer' : kind === 'qa' ? 'qa' : kind === 'deploy' ? 'deployment' : kind === 'design' ? 'designer' : kind === 'research' ? 'researcher' : 'frontend'
  try {
    const choice = routeModels({ role, models: engines, costPreference: 'balanced' })[0]
    if (!choice) return null
    return { engine: choice.option.provider, model: choice.option.model, why: choice.reason }
  } catch {
    return null
  }
}

const RETRY_ATTEMPTS = 2
const FALLBACK_ATTEMPTS = 4
const TRANSIENT = /(429|rate ?limit|quota|too many|timeout|timed out|refused|econnreset|network|temporarily unavailable|overloaded)/i

/**
 * Deterministic recovery ladder: retry a failing engine a couple of times,
 * then fall back to another engine, then wait (save state) when everything is
 * down, and finally ask the owner. Mirrors the conductor's own decision space
 * so the app keeps working when the conductor is not available.
 */
export function recoverDet(task: { title: string }, error: string, tried: string[]): ConductorRecover {
  const attempts = tried.length
  if (attempts < RETRY_ATTEMPTS) {
    return { action: 'retry', note: `"${task.title}" failed once; the failure may be transient, so retry the same engine.` }
  }
  if (attempts < FALLBACK_ATTEMPTS) {
    return { action: 'fallback', note: `"${task.title}" failed ${attempts} times on the current engine; move to the next configured engine.` }
  }
  if (TRANSIENT.test(error)) {
    return { action: 'wait', note: 'The engines are temporarily unavailable; save state and wait for one to return.' }
  }
  return { action: 'ask', note: `"${task.title}" failed ${attempts} times and the error is not transient; ask the owner how to proceed.` }
}

/** Keep the head (what the task is) and the tail (latest state) of a context. */
export function compressDet(context: string, budgetTokens: number): string {
  const budgetChars = Math.max(10, budgetTokens * 4)
  if (context.length <= budgetChars) return context
  const head = Math.floor(budgetChars * 0.6)
  const tail = Math.floor(budgetChars * 0.35)
  return `${context.slice(0, head)}\n… [context compressed] …\n${context.slice(-tail)}`
}

// ------------------------------------------------------------------ guards
// The model is a tiny, imperfect planner, so the results it produces get a
// last-pass deterministic guard below. These run after the model answers and
// before the decision is used, so a bad recommendation can never stall or burn
// the app.

/**
 * `needs` must reference the title of an earlier task in the same plan. Drop
 * any entry that doesn't (the model sometimes puts deliverables in there).
 */
export function sanitizePlanNeeds(plan: ConductorPlan): ConductorPlan {
  const titles = plan.tasks.map((t) => t.title)
  return {
    tasks: plan.tasks.map((t, i) => ({
      ...t,
      needs: t.needs.filter((n) => titles.slice(0, i).includes(n))
    }))
  }
}

const AUTH_RE = /(401|403|unauthorized|forbidden|invalid api key|auth)/i
const INFRA_RE = /(429|rate ?limit|quota|too many|502|503|504|bad gateway|service unavailable|overloaded|temporarily unavailable|5\d\d)/i

/**
 * Guard the model's recovery decision. The model is a tiny model and tends to
 * say "retry" on the same engine for any error. The rules:
 *   - auth errors (401/403) are never transient -> ask the owner;
 *   - rate limit / quota / 5xx is infrastructure, not a bad engine -> fall
 *     back to an untried engine if one exists, else wait;
 *   - never retry the same engine more than once.
 */
export function recoverGuard(d: ConductorRecover, error: string, tried: string[], engines: ModelOption[] = []): ConductorRecover {
  if (AUTH_RE.test(error)) {
    return { action: 'ask', note: 'The engine rejected the credentials (401/403); ask the owner to fix them.' }
  }
  const untriedExists = engines.some((e) => !tried.includes(e.model))
  if (INFRA_RE.test(error)) {
    if (untriedExists) return { action: 'fallback', note: 'Rate limit or server error; switch to another engine.' }
    return { action: 'wait', note: 'Rate limit or server error and no other engine left; save state and wait.' }
  }
  if (d.action === 'retry' && tried.length >= RETRY_ATTEMPTS) {
    if (untriedExists) return { action: 'fallback', note: 'Already retried this engine; move to another engine.' }
    return { action: 'wait', note: 'Already retried and no other engine left; save state and wait.' }
  }
  return d
}
