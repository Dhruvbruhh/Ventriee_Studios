/**
 * One runtime interface over the CLI engines, with an honest statement of what each
 * backend cannot do. Every call goes through runEngine, so retries, routing and
 * worktrees stay where they are; this only gives the Conductor a single shape to
 * drive and to ask "can this backend do X?" before it relies on it.
 */
import type { EngineKind } from '../../shared/types'
import type { Credentials } from '../credentials'
import { detectProviders, isCliEngine, runEngine, type EngineRunInput, type EngineRunOutput } from '../engines'
import { failureScope } from '../../shared/routing'

export interface RuntimeFeatures {
  /** Streams text while it works (onChunk sees partial output). */
  stream: boolean
  /** Returns token counts the backend measured, not an estimate. */
  usage: boolean
  /** Takes an MCP servers file per run. */
  mcp: boolean
  /** Can be resumed later by an id it returns. */
  resume: boolean
  /** Edits files itself (an agent), rather than only answering. */
  editsFiles: boolean
  /** Reports cost in dollars. */
  cost: boolean
  /** Honest notes: what the adapter cannot see or control on this backend. */
  limits: string[]
}

/** What each CLI backend does as Ventriee drives it today (see buildCliInvocation). */
export const RUNTIME_FEATURES: Partial<Record<EngineKind, RuntimeFeatures>> = {
  'cli-claude': { stream: false, usage: true, mcp: true, resume: true, editsFiles: true, cost: true,
    limits: ['Runs with --output-format json, so output arrives at the end, not streamed.', 'Needs its own login or proxy; a refused connection skips the provider for 30 minutes.'] },
  'cli-codex': { stream: true, usage: true, mcp: false, resume: true, editsFiles: true, cost: false,
    limits: ['No per-run MCP file.', 'No dollar cost in its JSON events.'] },
  'cli-opencode': { stream: true, usage: false, mcp: false, resume: false, editsFiles: true, cost: false,
    limits: ['Plain text output: token counts are estimated from length.', 'No session id returned, so a run cannot be resumed.'] },
  'cli-gemini': { stream: true, usage: false, mcp: false, resume: false, editsFiles: true, cost: false,
    limits: ['Plain text output: token counts are estimated.'] },
  'cli-ollama': { stream: true, usage: false, mcp: false, resume: false, editsFiles: false, cost: false,
    limits: ['Answers only: it cannot open or edit files, so a coding task gets its files in the prompt.', 'Token counts are estimated.'] },
  'cli-custom': { stream: true, usage: false, mcp: false, resume: false, editsFiles: false, cost: false,
    limits: ['Unknown CLI: Ventriee assumes nothing beyond text in, text out.'] }
}

export type RuntimeState = 'idle' | 'running' | 'done' | 'failed' | 'cancelled'

export interface RuntimeFailure { message: string; scope: 'provider' | 'model' | null }

export interface RuntimeSession {
  readonly engine: EngineKind
  state(): RuntimeState
  /** Streamed text so far. Empty on backends that do not stream. */
  events(): string[]
  result(): Promise<EngineRunOutput>
  cancel(): void
  failure(): RuntimeFailure | null
}

export interface RuntimeAdapter {
  discover(): Promise<Array<{ engine: EngineKind; available: boolean; detail: string; features: RuntimeFeatures | null }>>
  features(engine: EngineKind): RuntimeFeatures | null
  /** Start a run: the instruction plus the context the Conductor compiled. */
  start(input: Omit<EngineRunInput, 'signal' | 'onChunk' | 'prompt'> & { instruction: string; context?: string }): RuntimeSession
}

export function createRuntimeAdapter(creds: Credentials, runner: typeof runEngine = runEngine): RuntimeAdapter {
  return {
    async discover() {
      return (await detectProviders(creds)).filter((p) => isCliEngine(p.engine))
        .map((p) => ({ engine: p.engine, available: p.available, detail: p.detail, features: RUNTIME_FEATURES[p.engine] ?? null }))
    },
    features: (engine) => RUNTIME_FEATURES[engine] ?? null,
    start({ instruction, context, ...rest }) {
      const controller = new AbortController()
      const chunks: string[] = []
      let state: RuntimeState = 'running'
      let fail: RuntimeFailure | null = null
      const prompt = context ? `${context}\n\n${instruction}` : instruction
      const done = runner({ ...rest, prompt, signal: controller.signal, onChunk: (c) => { chunks.push(c) } }, creds)
        .then((out) => {
          if (state !== 'cancelled') state = out.ok ? 'done' : 'failed'
          if (!out.ok) fail = { message: out.error ?? 'failed', scope: failureScope(out.error ?? '') }
          return out
        })
      return {
        engine: rest.engine,
        state: () => state,
        events: () => [...chunks],
        result: () => done,
        cancel: () => { state = 'cancelled'; controller.abort() },
        failure: () => fail
      }
    }
  }
}
