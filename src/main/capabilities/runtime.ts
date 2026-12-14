/**
 * One runtime interface over the CLI engines, with an honest statement of what each
 * backend cannot do. Every call goes through runEngine, so retries, routing and
 * worktrees stay where they are; this only gives the Conductor a single shape to
 * drive and to ask "can this backend do X?" before it relies on it.
 */
import type { EngineKind } from '../../shared/types'
import type { Credentials } from '../credentials'
import { detectProviders, runEngine, type EngineRunInput, type EngineRunOutput } from '../engines'
import { findExecutable } from '../lsp'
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

/** A backend the runtime adapter can drive, plus Freebuff, which is interactive only. */
export type RuntimeBackend = EngineKind | 'freebuff'

export interface RuntimeBackendSpec {
  id: RuntimeBackend
  /** True when Ventriee can send it a prompt and read its output. */
  headless: boolean
  features: RuntimeFeatures
}

/** What each backend does as Ventriee drives it today, in discovery order (see buildCliInvocation). */
export const RUNTIME_BACKENDS: RuntimeBackendSpec[] = [
  { id: 'cli-opencode', headless: true, features: { stream: true, usage: false, mcp: false, resume: false, editsFiles: true, cost: false,
    limits: ['Plain text output: token counts are estimated from length.', 'No session id returned, so a run cannot be resumed.'] } },
  { id: 'freebuff', headless: false, features: { stream: false, usage: false, mcp: true, resume: true, editsFiles: true, cost: false,
    limits: ['Interactive only (v0.2.39 has no headless flag): Ventriee cannot send it an instruction or read its result; open it in the Terminal panel with --cwd <project>.', 'Hosted, account-backed service: needs `freebuff login`.'] } },
  { id: 'cli-claude', headless: true, features: { stream: false, usage: true, mcp: true, resume: true, editsFiles: true, cost: true,
    limits: ['Runs with --output-format json, so output arrives at the end, not streamed.', 'Needs its own login or proxy; a refused connection skips the provider for 30 minutes.'] } },
  { id: 'cli-codex', headless: true, features: { stream: true, usage: true, mcp: false, resume: true, editsFiles: true, cost: false,
    limits: ['No per-run MCP file.', 'No dollar cost in its JSON events.'] } },
  { id: 'cli-gemini', headless: true, features: { stream: true, usage: false, mcp: false, resume: false, editsFiles: true, cost: false,
    limits: ['Plain text output: token counts are estimated.'] } },
  { id: 'cli-ollama', headless: true, features: { stream: true, usage: false, mcp: false, resume: false, editsFiles: false, cost: false,
    limits: ['Answers only: it cannot open or edit files, so a coding task gets its files in the prompt.', 'Token counts are estimated.'] } },
  { id: 'cli-custom', headless: true, features: { stream: true, usage: false, mcp: false, resume: false, editsFiles: false, cost: false,
    limits: ['Unknown CLI: Ventriee assumes nothing beyond text in, text out.'] } }
]

export function runtimeFeatures(id: RuntimeBackend): RuntimeFeatures | null {
  return RUNTIME_BACKENDS.find((b) => b.id === id)?.features ?? null
}

export type RuntimeState = 'idle' | 'running' | 'done' | 'failed' | 'cancelled'

export interface RuntimeFailure { message: string; scope: 'provider' | 'model' | null }

export interface RuntimeSession {
  readonly engine: RuntimeBackend
  state(): RuntimeState
  /** Streamed text so far. Empty on backends that do not stream. */
  events(): string[]
  result(): Promise<EngineRunOutput>
  cancel(): void
  failure(): RuntimeFailure | null
}

export interface RuntimeAdapter {
  discover(): Promise<Array<{ engine: RuntimeBackend; available: boolean; detail: string; features: RuntimeFeatures | null }>>
  features(engine: RuntimeBackend): RuntimeFeatures | null
  /** Start a run: the instruction plus the context the Conductor compiled. */
  start(input: Omit<EngineRunInput, 'signal' | 'onChunk' | 'prompt' | 'engine'> & { engine: RuntimeBackend; instruction: string; context?: string }): RuntimeSession
}

const FREE_BUFF_ERROR = 'Freebuff has no headless mode; run it in the Terminal panel'

export function createRuntimeAdapter(creds: Credentials, runner: typeof runEngine = runEngine): RuntimeAdapter {
  return {
    async discover() {
      const providers = await detectProviders(creds)
      const byEngine = new Map(providers.map((p) => [p.engine, p]))
      return RUNTIME_BACKENDS.map((b) => {
        if (b.id === 'freebuff') {
          const path = findExecutable('freebuff')
          return { engine: 'freebuff', available: path !== null, detail: path ?? 'freebuff not found on PATH', features: b.features }
        }
        const p = byEngine.get(b.id)
        return { engine: b.id, available: !!p?.available, detail: p?.detail ?? '', features: b.features }
      })
    },
    features: (engine) => runtimeFeatures(engine),
    start({ instruction, context, engine, ...rest }) {
      if (engine === 'freebuff') {
        const out: EngineRunOutput = { ok: false, text: '', inputTokens: 0, outputTokens: 0, costUsd: 0, externalId: null, command: 'freebuff', error: FREE_BUFF_ERROR }
        return {
          engine: 'freebuff',
          state: () => 'failed',
          events: () => [],
          result: () => Promise.resolve(out),
          cancel: () => {},
          failure: () => ({ message: FREE_BUFF_ERROR, scope: null })
        }
      }
      const controller = new AbortController()
      const chunks: string[] = []
      let state: RuntimeState = 'running'
      let fail: RuntimeFailure | null = null
      const prompt = context ? `${context}\n\n${instruction}` : instruction
      const done = runner({ ...rest, engine, prompt, signal: controller.signal, onChunk: (c) => { chunks.push(c) } }, creds)
        .then((out) => {
          if (state !== 'cancelled') state = out.ok ? 'done' : 'failed'
          if (!out.ok) fail = { message: out.error ?? 'failed', scope: failureScope(out.error ?? '') }
          return out
        })
      return {
        engine,
        state: () => state,
        events: () => [...chunks],
        result: () => done,
        cancel: () => { state = 'cancelled'; controller.abort() },
        failure: () => fail
      }
    }
  }
}
