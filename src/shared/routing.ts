import type { CostPreference, Difficulty, ModelOption, ModelOutcomeStat, ModelProfile } from './types'

/**
 * Deterministic, capability-based model routing. It chooses only from models the
 * app has actually discovered, scores them on a capability profile (not a name
 * regex), and explains the choice so the UI can show it. `routeModels` returns the
 * ranked list so the runner can fall back to the next candidate when one fails.
 *
 * Profiles are derived from the model id and the provider's pricing flag; the owner
 * overrides any field per model in Settings. The old name patterns survive only as
 * the derivation's fallback signal, never as the primary routing input.
 */

/** Roles whose work is reasoning-heavy and worth a stronger model. */
const DEEP_ROLES = new Set(['architect', 'reviewer', 'integration', 'deployment'])

/** Roles where speed and volume matter more than depth. */
const FAST_ROLES = new Set(['seo', 'aeo', 'monitoring', 'qa', 'researcher'])

/** Roles whose deliverable is code, so coding fit outweighs reasoning. */
const CODE_ROLES = new Set(['frontend', 'backend', 'integration', 'deployment', 'mobile'])

const STRONG = /(opus|sonnet|large|pro|ultra|max|reasoner|\b(gpt-?5|o3|o4)\b|\d{3,}b)/i
const FAST = /(flash|mini|haiku|small|nano|lite|fast|1\.5b|3b|7b|8b)/i
const THINKS = /(reasoner|thinking|-r1\b|\bo[134]\b|opus)/i
const CODER = /(cod(e|er)|deepseek|qwen.*coder|devstral|codestral)/i
const MULTIMODAL = /(vision|-vl\b|llava|pixtral|gpt-4o|gpt-5|gemini|claude|sonnet|opus|haiku)/i
/** Model kinds that can never act as a chat worker, whatever else their name says. */
const NON_CHAT = /(guard|embed|rerank|whisper|tts|transcrib|moderation|search-api|image|dall-e|realtime|audio|orpheus)/i
/** Vision-first families; only a big one of these can carry code work. */
const VISION_ONLY = /(vision|moondream|smolvlm|-vl\b|vl-)/i
/** Smallest parameter count trusted with hard or code work. */
export const CODING_FLOOR_B = 7
/** Shown (and failed with) when only tiny models remain for a hard task. */
export const NO_MODEL_ERROR = 'No model strong enough: add an API key or pull a larger model (e.g. ollama pull qwen2.5-coder:14b)'

/** Parameter count parsed from the model name (2b, 14b, 500m, 22m); null when the name does not say. */
export function paramsFromName(name: string): number | null {
  const m = name.match(/(\d+(?:\.\d+)?)\s*([bm])\b/i)
  if (!m) return null
  const n = Number(m[1])
  return Number.isFinite(n) && n > 0 ? (m[2].toLowerCase() === 'm' ? n / 1000 : n) : null
}

/** Capability profile inferred from the model id when nothing better is known. */
export function deriveProfile(option: ModelOption): ModelProfile {
  const name = option.model
  // A CLI engine on its provider default is a full coding agent; never score it mid.
  if (!name.trim()) {
    return { contextWindow: 128_000, toolCalling: true, vision: false, codingScore: 80, reasoningScore: 78, costTier: option.free === true ? 'free' : 'medium', latencyTier: 'medium', availability: 'available' }
  }
  const strong = STRONG.test(name)
  const fast = FAST.test(name)
  // A reported parameter size outranks the name; the name's own size token (2b, 500m) comes next.
  const params = option.paramsB ?? paramsFromName(name) ?? undefined
  const real = params != null && Number.isFinite(params) && params > 0
  // Small vision-first models (granite-vision:2b, SmolVLM-500M) describe images; they do not write code.
  const smallVision = real && VISION_ONLY.test(name) && params! <= 4
  const strongTier = real ? params >= 70 : strong
  const fastTier = real ? params <= 8 : fast
  return {
    contextWindow: option.contextLength ?? contextWindow(name),
    toolCalling: !/embed|base\b/i.test(name),
    vision: MULTIMODAL.test(name),
    codingScore: smallVision ? 10 : CODER.test(name) ? 85 : strongTier ? 80 : fastTier ? 50 : 65,
    reasoningScore: smallVision ? 20 : THINKS.test(name) ? 90 : strongTier ? 80 : fastTier ? 45 : 60,
    costTier: option.free === true ? 'free' : fastTier ? 'low' : strongTier && option.free === false ? 'high' : strongTier ? 'high' : 'medium',
    latencyTier: fastTier ? 'fast' : strongTier ? 'slow' : 'medium',
    availability: 'available'
  }
}

/**
 * Default model when the owner picked none: the strongest chat model a provider lists.
 * Providers such as Groq list speech, TTS and guard models too; the first id was often one of those.
 */
export function bestDefaultModel(ids: string[]): string | null {
  const chat = ids.filter((id) => id && !NON_CHAT.test(id))
  if (!chat.length) return null
  const score = (id: string) => {
    const p = deriveProfile({ provider: '', providerLabel: '', model: id, free: null, configured: true })
    return p.codingScore + p.reasoningScore + (paramsFromName(id) ?? 0) / 100
  }
  return chat.reduce((best, id) => (score(id) > score(best) ? id : best))
}

function contextWindow(name: string): number {
  const k = name.match(/(\d{2,4})\s*k\b/i)
  if (k) return Number(k[1]) * 1000
  if (/\b1m\b|-1m\b|1048576/i.test(name)) return 1_000_000
  if (/gemini/i.test(name)) return 1_000_000
  if (/claude|sonnet|opus|haiku/i.test(name)) return 200_000
  if (/\b(gpt-?5|gpt-?4o|o[134])\b/i.test(name)) return 128_000
  return 32_768
}

/** The derived profile with the owner's per-model override applied on top. */
export function effectiveProfile(option: ModelOption, overrides?: Record<string, Partial<ModelProfile>>): ModelProfile {
  const base = deriveProfile(option)
  const patch = overrides?.[`${option.provider}::${option.model}`]
  return patch ? { ...base, ...patch } : base
}

/**
 * Who pays for a call: nobody (free tier or this computer), a plan the owner already has
 * (Claude, Codex and Gemini sign-ins), or by use. A price nobody reported counts as by use,
 * so an unknown never turns into a surprise bill.
 */
export function billing(option: ModelOption, overrides?: RouteInput['profiles']): 'free' | 'plan' | 'metered' {
  if (option.free === true || LOCAL.has(option.provider) || overrides?.[`${option.provider}::${option.model}`]?.costTier === 'free') return 'free'
  return PLAN.has(option.provider) ? 'plan' : 'metered'
}
const LOCAL = new Set(['cli-ollama', 'api-ollama', 'api-lmstudio'])
const PLAN = new Set(['cli-claude', 'cli-codex', 'cli-gemini', 'cli-custom'])

/**
 * Free OpenCode models whose provider does not train on what it is sent, per
 * https://opencode.ai/docs/zen (read 2026-12-13). The free list changes often, so a name
 * missing here counts as training until someone has checked it.
 */
const PRIVATE_FREE = /^opencode\/(muse-ember|deepseek|hy4|mimo|subq)/i
/** True when the provider may keep and learn from the prompts and code this model is sent. */
export function mayTrain(option: ModelOption): boolean {
  return option.provider === 'cli-opencode' && option.free === true && !PRIVATE_FREE.test(option.model)
}

/** Shown when the owner's cost and privacy rules leave no model for a task. */
export const NO_ALLOWED_MODEL_ERROR = 'No free model is available for this task, and paid models are off. Connect a free one (Groq key, or OpenCode), or turn on "Allow paid models" in Settings, Workers.'

export interface RouteChoice {
  option: ModelOption
  reason: string
}

export interface RouteInput {
  role: string
  /** Candidate models, already restricted to configured providers. */
  models: ModelOption[]
  costPreference: CostPreference
  /** Models already in use by the rest of the team, to spread load. */
  inUse?: string[]
  /** The task's difficulty, when known; it outranks the role's default shape. */
  difficulty?: Difficulty | null
  /** Owner overrides for capability profiles, keyed by `${provider}::${model}`. */
  profiles?: Record<string, Partial<ModelProfile>>
  /** This worker has to deliver files. Says so for roles the router does not know, such as the general agent or a hired specialist. */
  writesCode?: boolean
  /** Leave out models billed by use, and try the owner's own plans only after the free ones. */
  freeOnly?: boolean
  /** Leave out free models that may learn from the code they are sent. */
  privateOnly?: boolean
  /** Measured outcomes of finished tasks, per model × role × difficulty. */
  outcomes?: ModelOutcomeStat[]
}

/** Below this many finished tasks in a model × role × difficulty bucket, measurements are ignored. */
export const MIN_OUTCOME_SAMPLES = 5
/** Below this measured pass rate (with enough samples) a model leaves the chain for that role and difficulty. */
export const MIN_PASS_RATE = 0.2
/** Most the measured term can move a score; capability fit alone spans ~10 points. */
const MEASURED_WEIGHT = 10

/**
 * The measured success term for one model on this task's bucket, or null below the
 * threshold. The pass rate is shrunk toward 50% by 4 phantom samples (2 pass, 2 fail),
 * so 5/5 passes gives +2.8, not the full +5, and only many samples approach the cap.
 */
export function measuredTerm(model: string, role: string, difficulty: Difficulty | null | undefined, outcomes?: ModelOutcomeStat[]) {
  const stat = outcomes?.find((o) => o.model === model && o.role === role && o.difficulty === (difficulty ?? 'unrated'))
  if (!stat) return null
  if (stat.samples < MIN_OUTCOME_SAMPLES) return { stat, value: 0, used: false }
  const rate = (stat.passed + 2) / (stat.samples + 4)
  return { stat, value: (rate - 0.5) * MEASURED_WEIGHT, used: true }
}

const COST_RANK: Record<ModelProfile['costTier'], number> = { free: 0, low: 1, medium: 2, high: 3 }
const LATENCY_RANK: Record<ModelProfile['latencyTier'], number> = { fast: 0, medium: 1, slow: 2 }

const CODING_TOOLS = new Set(['cli-opencode', 'cli-claude', 'cli-codex', 'cli-gemini'])

const isCode = (input: RouteInput) => input.writesCode || CODE_ROLES.has(input.role)

function scoreModel(option: ModelOption, p: ModelProfile, input: RouteInput, wantsStrength: boolean, wantsSpeed: boolean): number {
  let value = 0
  const code = isCode(input)
  // Capability fit: strong tasks reward depth, fast tasks reward low latency.
  if (wantsStrength) value += (p.reasoningScore + (code ? p.codingScore : p.reasoningScore)) / 20
  if (code) value += p.codingScore / 25
  // Speed is no help when the file is not written: for code it only breaks near ties.
  if (wantsSpeed) value += (2 - LATENCY_RANK[p.latencyTier]) * (code ? 0.5 : 3) - COST_RANK[p.costTier]
  // A coding tool reads the project, edits and checks; a bare model answers once, blind.
  if (input.writesCode && CODING_TOOLS.has(option.provider)) value += 2
  // Cost preference weighs the cost tier; quality rewards the strong scores instead.
  if (input.costPreference === 'cheap') value += (3 - COST_RANK[p.costTier]) * 2
  if (input.costPreference === 'quality') value += (p.reasoningScore + p.codingScore) / 40
  // Tool-using roles need tool calling; a model without it is a poor integration pick.
  if ((input.role === 'integration' || input.role === 'deployment') && !p.toolCalling) value -= 5
  // Spread a team across providers instead of piling onto one.
  if (input.inUse?.includes(`${option.provider}::${option.model}`)) value -= 4
  if (p.availability === 'degraded') value -= 6
  return value
}

/**
 * The ranked candidate chain, best first; unavailable models are excluded.
 * `hard` marks a task where a too-small model would waste retries; when every
 * candidate is below the coding floor (or non-chat), the chain is empty and the
 * caller should fail fast instead of burning attempts.
 */
export function routeModels(input: RouteInput): RouteChoice[] {
  const hard = input.difficulty === 'high' || isCode(input)
  const usable = input.models
    .filter((m) => m.configured && (m.model.trim() || m.provider.startsWith('cli-')))
    .filter((m) => !NON_CHAT.test(m.model))
  const allowed = usable
    .filter((m) => !input.freeOnly || billing(m, input.profiles) !== 'metered')
    .filter((m) => !input.privateOnly || !mayTrain(m))
  if (usable.length && !allowed.length) throw new Error(NO_ALLOWED_MODEL_ERROR)
  const candidates = allowed
    .map((m) => ({ option: m, profile: effectiveProfile(m, input.profiles) }))
    .filter((c) => c.profile.availability !== 'unavailable')
  const wantsStrength = input.difficulty === 'high' || (!input.difficulty && DEEP_ROLES.has(input.role))
  const wantsSpeed = input.difficulty === 'low' || (!input.difficulty && FAST_ROLES.has(input.role))
  // Hard floor: on demanding work, tiny models lose to any bigger or unknown-size option.
  // A vision-first family with no parseable size (moondream2) is not "unknown, assume strong":
  // it counts as sub-floor so it can never win code work.
  const strongEnough = candidates.filter((c) => {
    const params = c.option.paramsB ?? paramsFromName(c.option.model) ?? undefined
    if (params == null) return !VISION_ONLY.test(c.option.model)
    return params >= CODING_FLOOR_B
  })
  const pool = hard && strongEnough.length ? strongEnough : candidates
  const scored = pool
    .map((c) => {
      const measured = measuredTerm(c.option.model, input.role, input.difficulty, input.outcomes)
      return { ...c, measured, score: scoreModel(c.option, c.profile, input, wantsStrength, wantsSpeed) + (measured?.value ?? 0) }
    })
    // Deterministic order: score, then model name as a stable tie-break.
    .sort((a, b) => b.score - a.score || a.option.model.localeCompare(b.option.model))
  // A model with a proven record of failing this kind of task costs a call every time it
  // is tried; drop it while anything else is left. Measured, not a list of model names.
  const proven = scored.filter((c) => !(c.measured?.used && c.measured.stat.passed / c.measured.stat.samples < MIN_PASS_RATE))
  const best = proven.length ? proven : scored
  // With paid models off, the owner's own plan still has a quota worth saving: free models go first.
  // Among the free ones, coding tools do the building: a bare API model works blind, and its small
  // free allowance (Groq's) is what the conductor plans with.
  const last = (c: (typeof best)[number]) => !input.freeOnly ? 0
    : billing(c.option, input.profiles) !== 'free' ? 2
      : Number(Boolean(input.writesCode) && !CODING_TOOLS.has(c.option.provider))
  const ranked = [...best].sort((a, b) => last(a) - last(b))
  // Only tiny models remain: burning retries on a 2B vision model helps nobody.
  if (hard && candidates.length && !strongEnough.length) throw new Error(NO_MODEL_ERROR)

  const shape = input.difficulty ? `${input.difficulty}-difficulty task` : wantsStrength ? 'reasoning-heavy' : wantsSpeed ? 'high-volume' : 'balanced'
  const cost = input.costPreference === 'cheap' ? 'cost-first' : input.costPreference === 'quality' ? 'quality-first' : 'balanced cost'
  return ranked.map((c, i) => {
    const m = c.measured
    const measured = !m ? '' : m.used
      ? `, measured ${m.stat.passed}/${m.stat.samples} passed (${m.value >= 0 ? '+' : ''}${m.value.toFixed(1)})`
      : `, ${m.stat.samples} measured (<${MIN_OUTCOME_SAMPLES}, ignored)`
    return {
      option: c.option,
      reason: i === 0
        ? `${shape} role, ${cost}, ${c.option.providerLabel}${measured}`
        : `fallback #${i} (${shape} role, ${cost}, ${c.option.providerLabel}${measured})`
    }
  })
}

/**
 * How far a failure reaches, so routing stops paying for calls that cannot succeed.
 * A rejected key or an endpoint that refuses connections fails every model on that
 * provider; a model the account cannot use (terms not accepted, not found, not a chat
 * model, or one whose allowance is used up) fails only itself. Null for failures worth retrying: rate limits, timeouts,
 * server errors, or a 400 about this one prompt.
 */
export function failureScope(error: string): 'provider' | 'free-tier' | 'model' | null {
  // OpenCode's free allowance is one per account, not per model: every other free model fails the
  // same way, while a paid model on the same provider still works.
  if (/free usage limit reached/i.test(error)) return 'free-tier'
  if (/\(HTTP 40[13]\)|rejected the API key|not logged in|please run \/login|token is invalid or expired|ECONNREFUSED|Connection refused|ENOTFOUND/i.test(error)) return 'provider'
  if (/usage limit reached|hit your usage limit|terms acceptance|model_not_found|does not exist|is not supported|does not support|\(HTTP 404\)|HTTP 404|not a chat model/i.test(error)) return 'model'
  return null
}

/** A free-tier model: priced free by its provider, or named so (OpenCode's `*-free` ids). */
export const isFreeTier = (m: { model: string; free: boolean | null }) => m.free === true || /(^|[-:/])free$/i.test(m.model)

/** The model is fine and the key is fine: its free allowance is spent and comes back by itself. */
export const allowanceSpent = (error: string) => /usage limit reached|hit your usage limit/i.test(error)

export function routeModel(input: RouteInput): RouteChoice | null {
  return routeModels(input)[0] ?? null
}

/**
 * R19: escalation on a retry. A task that failed verification twice, or whose
 * reviewer reported low confidence, is retried one cost/capability tier up
 * instead of on the same model. The tier ladder is the profile's `costTier`,
 * which the owner already overrides per model, so no model brand is hardcoded.
 */
export const TIER_LADDER: ReadonlyArray<ModelProfile['costTier']> = ['free', 'low', 'medium', 'high']

/** The tier one step up, or null at the top of the ladder. */
export function nextTier(tier: ModelProfile['costTier']): ModelProfile['costTier'] | null {
  return TIER_LADDER[TIER_LADDER.indexOf(tier) + 1] ?? null
}

/** Below this reviewer confidence, a retry is escalated even on the first failure. */
export const LOW_CONFIDENCE = 0.5

export type EscalationTrigger = 'two-failures' | 'low-confidence'

/** Why this retry needs a stronger model, or null when the normal routing stands. */
export function escalationReason(attempts: number, confidence?: number | null): EscalationTrigger | null {
  if (confidence != null && Number.isFinite(confidence) && confidence < LOW_CONFIDENCE) return 'low-confidence'
  return attempts >= 2 ? 'two-failures' : null
}

export interface Escalation {
  from: string
  fromTier: ModelProfile['costTier']
  to: string | null
  toTier: ModelProfile['costTier'] | null
  trigger: EscalationTrigger
  /** One line for the run log. */
  text: string
}

/**
 * The ranked chain for an escalated retry: only models strictly above the tier
 * that just failed, the nearest tier first, stronger tiers behind it. The failed
 * model itself is never retried. At the top of the ladder the strongest ranked
 * model is used and the escalation says so rather than pretending it moved up.
 */
export function escalateModels(input: RouteInput & { from: string; trigger: EscalationTrigger }): { chain: RouteChoice[]; escalation: Escalation } {
  const ranked = routeModels(input)
  const known = input.models.find((m) => m.model === input.from)
  const fromProfile = effectiveProfile(
    known ?? { provider: '', providerLabel: '', model: input.from, free: null, configured: true },
    known ? input.profiles : undefined
  )
  const fromTier = fromProfile.costTier
  const tierOf = (choice: RouteChoice) => effectiveProfile(choice.option, input.profiles).costTier
  const start = TIER_LADDER.indexOf(fromTier)
  // Nearest tier first, so an escalation moves one step up rather than jumping to the strongest.
  const higher = ranked
    .filter((c) => TIER_LADDER.indexOf(tierOf(c)) > start)
    .sort((a, b) => TIER_LADDER.indexOf(tierOf(a)) - TIER_LADDER.indexOf(tierOf(b)))
  const target = higher.length ? tierOf(higher[0]) : null
  const chain = target ? higher.filter((c) => tierOf(c) === target) : ranked.filter((c) => c.option.model !== input.from)
  const why = input.trigger === 'low-confidence' ? 'the last review was unsure' : 'the task failed verification twice'
  const to = chain[0]?.option.model ?? null
  const toTier = chain[0] ? tierOf(chain[0]) : null
  const text = !ranked.length
    ? `Cannot escalate from ${input.from}: no models were discovered.`
    : to && target && toTier !== fromTier
      ? `Escalated from ${input.from} (${fromTier} tier) to ${to} (${toTier} tier): ${why}.`
      : to
        ? `No model ranked above ${input.from}'s ${fromTier} tier: ${why}, so the retry runs on ${to} (${toTier ?? 'unknown'} tier) instead.`
        : `No other model is available to retry ${input.from}: ${why}.`
  return { chain, escalation: { from: input.from, fromTier, to, toTier, trigger: input.trigger, text } }
}
