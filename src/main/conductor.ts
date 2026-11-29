/**
 * The built-in conductor: a tiny instruction model that ships inside the app
 * and runs on CPU on low-end laptops. It never writes product code. It plans
 * tasks, routes them, recovers from engine failures and compresses context.
 *
 * RAM is the top priority, so the model loads lazily on first use and unloads
 * after 90 s of idle. Everything runs through a one-at-a-time queue. When the
 * model file is missing or a call fails, every job falls back to the
 * deterministic functions in conductor-core.ts; the app never breaks.
 *
 * node-llama-cpp is imported lazily (and only as types at the top) so that
 * importing this module, and running the missing-model tests, never loads
 * native binaries.
 */
import { existsSync } from 'node:fs'
import { cpus } from 'node:os'
import type { ConductorStatus, ModelOption } from '../shared/types'
import type { Llama, LlamaModel, LlamaContext, LlamaChatSession, LlamaGrammar, LlamaContextOptions } from 'node-llama-cpp'
import { CONDUCTOR_SYSTEM } from './conductor-prompt'
import {
  PLAN_SCHEMA, ROUTE_SCHEMA, RECOVER_SCHEMA, COMPRESS_SCHEMA,
  parseJsonObject, parsePlanShape, parseRouteShape, parseRecoverShape, parseCompressShape,
  planDet, routeDet, recoverDet, compressDet,
  type ConductorPlan, type ConductorRoute, type ConductorRecover, type ConductorTask
} from './conductor-core'

/** Unload the model after this long without a request, freeing its RAM. */
export const IDLE_UNLOAD_MS = 90_000
/** The context is capped at 2048 tokens: a 2 K window is all a planning model needs. */
export const CONTEXT_SIZE = 2048
export const MAX_THREADS = 4

const JOB_MAX_TOKENS: Record<string, number> = {
  plan: 600,
  route: 200,
  recover: 200,
  compress: 512
}

export interface ConductorOptions {
  /** Resolves the GGUF path (dev vs packaged); the loader calls this on demand. */
  modelPath: () => string
  /** Whether GPU acceleration is allowed ('auto' on, 'off' means CPU only). */
  gpu: () => 'auto' | 'off'
  /** Idle unload timeout; overridable for tests. */
  idleMs?: number
}

export class Conductor {
  private llama: Llama | null = null
  private llm: LlamaModel | null = null
  private context: LlamaContext | null = null
  private session: LlamaChatSession | null = null
  private grammars = new Map<string, LlamaGrammar>()
  private queue: Promise<unknown> = Promise.resolve()
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private loading: Promise<boolean> | null = null

  private loaded = false
  private rssMbBefore: number | null = null
  private rssMbAfter: number | null = null
  private tokensPerSec = 0
  private lastJob: string | null = null

  constructor(private opts: ConductorOptions) {}

  modelFile(): string {
    return this.opts.modelPath()
  }

  /** Available when the model file exists; the file is the only requirement. */
  available(): boolean {
    return existsSync(this.modelFile())
  }

  status(): ConductorStatus {
    const exists = existsSync(this.modelFile())
    return {
      available: exists,
      reason: exists ? undefined : 'no conductor.gguf in the models folder',
      loaded: this.loaded,
      modelPath: exists ? this.modelFile() : null,
      rssMbBefore: this.rssMbBefore,
      rssMbAfter: this.rssMbAfter,
      tokensPerSec: this.tokensPerSec > 0 ? this.tokensPerSec : null,
      lastJob: this.lastJob
    }
  }

  private async load(): Promise<boolean> {
    if (this.loaded) return true
    if (this.loading) return this.loading
    this.loading = this.loadInner()
    return this.loading
  }

  private async loadInner(): Promise<boolean> {
    const file = this.modelFile()
    if (!existsSync(file)) return false
    try {
      const Llama = (await import('node-llama-cpp')) as typeof import('node-llama-cpp')
      const gpu = this.opts.gpu() === 'auto'
      const threads = Math.min(MAX_THREADS, Math.max(1, cpus().length))
      this.rssMbBefore = this.rssMb()
      this.llama = await Llama.getLlama({ gpu: gpu ? 'auto' : false })
      this.llm = await this.llama.loadModel({
        modelPath: file,
        // mmap lets the OS page the model in directly from disk.
        useMmap: true,
        // CPU-only unless the owner turned auto on; no VRAM is used otherwise.
        gpuLayers: gpu ? 'auto' : 0
      })
      // One sequence; KV cache quantized to q8 to save RAM when the library supports it.
      const ctxOptions: LlamaContextOptions = { sequences: 1, threads }
      this.context = await this.llm.createContext({ ...ctxOptions, experimentalKvCacheValueType: 'Q8_0' })
        .catch(() => this.llm!.createContext(ctxOptions))
      this.grammars.set('plan', new Llama.LlamaJsonSchemaGrammar(this.llama, PLAN_SCHEMA))
      this.grammars.set('route', new Llama.LlamaJsonSchemaGrammar(this.llama, ROUTE_SCHEMA))
      this.grammars.set('recover', new Llama.LlamaJsonSchemaGrammar(this.llama, RECOVER_SCHEMA))
      this.grammars.set('compress', new Llama.LlamaJsonSchemaGrammar(this.llama, COMPRESS_SCHEMA))
      this.session = new Llama.LlamaChatSession({
        contextSequence: this.context.getSequence(),
        systemPrompt: CONDUCTOR_SYSTEM
      })
      this.loaded = true
      this.rssMbAfter = this.rssMb()
      return true
    } catch {
      this.unloadNow()
      return false
    }
  }

  private rssMb(): number {
    return Math.round(process.memoryUsage().rss / 1024 / 1024)
  }

  /** Free the model and its cache: releases most of the RAM it used. */
  private unloadNow() {
    this.session = null
    this.context = null
    this.llm = null
    this.llama = null
    this.grammars.clear()
    this.loaded = false
    this.rssMbAfter = null
    this.loading = null
  }

  unload() {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = null
    this.unloadNow()
  }

  private touchIdle() {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => this.unloadNow(), this.opts.idleMs ?? IDLE_UNLOAD_MS)
    if (this.idleTimer.unref) this.idleTimer.unref()
  }

  /** Run one job, serialized through the queue, with deterministic fallback. */
  private run<T>(job: string, userText: string, validate: (obj: unknown) => T | null, fallback: () => T): Promise<T> {
    const enqueue = this.queue.then(async () => {
      const ok = await this.load()
      if (!ok || !this.session) return fallback()
      this.touchIdle()
      try {
        const t0 = Date.now()
        let tokens = 0
        const text = await this.session.prompt(userText, {
          grammar: this.grammars.get(job),
          maxTokens: JOB_MAX_TOKENS[job] ?? 256,
          onToken: (ts) => { tokens += ts.length }
        })
        const dt = (Date.now() - t0) / 1000
        this.tokensPerSec = dt > 0 && tokens > 0 ? tokens / dt : this.tokensPerSec
        this.lastJob = job
        const obj = parseJsonObject(text)
        if (obj) {
          const validated = validate(obj)
          if (validated) return validated
        }
      } catch {
        /* fall through to the deterministic fallback */
      }
      return fallback()
    })
    this.queue = enqueue.catch(() => undefined)
    return enqueue as Promise<T>
  }

  plan(intent: string): Promise<ConductorPlan> {
    return this.run('plan', intent, (o) => parsePlanShape(o), () => planDet(intent))
  }

  route(task: ConductorTask, engines: ModelOption[]): Promise<ConductorRoute | null> {
    const body = JSON.stringify({ task: { title: task.title, kind: task.kind, needs: task.needs }, engines: engines.slice(0, 12).map((e) => ({ provider: e.provider, model: e.model })) })
    return this.run('route', body, (o) => parseRouteShape(o), () => routeDet(task, engines))
  }

  recover(task: { title: string }, error: string, tried: string[]): Promise<ConductorRecover> {
    const body = JSON.stringify({ title: task.title, error, tried })
    return this.run('recover', body, (o) => parseRecoverShape(o), () => recoverDet(task, error, tried))
  }

  compress(context: string, budgetTokens: number): Promise<string> {
    const body = JSON.stringify({ context: context.slice(0, 8000), budgetTokens })
    return this.run('compress', body, (o) => {
      const c = parseCompressShape(o)
      return c ? c.text : null
    }, () => compressDet(context, budgetTokens))
  }
}
