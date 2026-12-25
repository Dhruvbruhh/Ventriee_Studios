import type { EngineKind, ModelOption } from './types'

/**
 * Lead and workers. A frontier model leads: it reads the brief, plans, and hands the tasks
 * out. The build work goes to the worker engines (free or local) first, so the expensive
 * model is spent on judgement, not on typing files.
 */

/** Frontier CLIs that bill through the owner's own plan, best first; tried in this order. */
export const FRONTIER_CLI: EngineKind[] = ['cli-codex', 'cli-claude', 'cli-gemini']
/** Frontier APIs, billed per use: a lead only when paid models are on or the owner picked one. */
export const FRONTIER_API: EngineKind[] = ['api-anthropic', 'api-openai', 'api-gemini']

/** Default worker engines: OpenCode's free models and anything running on this computer. Not Freebuff: its usage policy refuses automated use and gives the owner's account strikes. */
export const DEFAULT_WORKERS: EngineKind[] = ['cli-opencode', 'cli-ollama', 'api-ollama', 'api-lmstudio', 'api-vllm']

/** Engines that cannot answer a read-only prompt (planning, review). */
export const BUILD_ONLY: EngineKind[] = ['cli-freebuff']

/**
 * The models a task may be routed to. Worker engines first; when none of them is available
 * the task may use any model, so a run never stalls on an empty pool.
 */
export function workerPool(models: ModelOption[], workers: EngineKind[] | undefined, writes: boolean): ModelOption[] {
  const usable = writes ? models : models.filter((m) => !BUILD_ONLY.includes(m.provider as EngineKind))
  const allowed = workers ?? DEFAULT_WORKERS
  if (!allowed.length) return usable
  const pool = usable.filter((m) => allowed.includes(m.provider as EngineKind))
  return pool.length ? pool : usable
}

/**
 * The lead's planner candidates, in order. `lead` is the owner's choice: 'auto' (default),
 * 'off' (plan with the Conductor agent's own engine, as before), or one engine.
 */
export function leadCandidates(input: {
  lead: EngineKind | 'auto' | 'off' | undefined
  leadModel: string
  available: (engine: EngineKind) => boolean
  allowPaid: boolean
}): Array<{ engine: EngineKind; model: string }> {
  const lead = input.lead ?? 'auto'
  if (lead === 'off') return []
  if (lead !== 'auto') return input.available(lead) ? [{ engine: lead, model: input.leadModel.trim() }] : []
  const apis = input.allowPaid ? FRONTIER_API : []
  return [...FRONTIER_CLI, ...apis].filter(input.available).map((engine) => ({ engine, model: '' }))
}
