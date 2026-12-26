import { lookup } from 'node:dns/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { extname, join } from 'node:path'
import { which } from '../core/exec'
import { runCli } from './cli'
import { claudeDenyList } from '../../shared/commandGuard'
import { holdOpenCodeGuard } from './opencodeGuard'
import { bestDefaultModel } from '../../shared/routing'
import type { Credentials } from '../core/credentials'
import { ENGINE_LABELS, ENGINE_ENDPOINTS, type AppSettings, type EngineKind, type ProviderStatus, type ReasoningEffort } from '../../shared/types'

/** A provider's HTTP failure in words the owner can act on, keeping the status and the provider's own message. */
/** Seconds a 429 asks the caller to wait, from Retry-After or the message text; null when it does not say. */
export function retryAfterSeconds(header: string | null, body: string): number | null {
  if (header && /^\d+(\.\d+)?$/.test(header.trim())) return Number(header)
  const m = /try again in (?:(\d+)m)?(\d+(?:\.\d+)?)(ms|s)\b/i.exec(body)
  if (!m) return null
  const secs = m[3] === 'ms' ? Number(m[2]) / 1000 : Number(m[2])
  return Number(m[1] ?? 0) * 60 + secs
}

export function httpError(status: number, body: string): string {
  let said = body.trim()
  try { const j = JSON.parse(body); said = j?.error?.message ?? j?.message ?? (typeof j?.error === 'string' ? j.error : said) } catch { /* not JSON */ }
  said = String(said).slice(0, 300)
  const tail = said ? `: ${said}` : ''
  if (status === 401 || status === 403) return `The provider rejected the API key (HTTP ${status})${tail}. Check the key in Settings → Engines.`
  if (status === 429) return `Rate limit or quota reached (HTTP 429)${tail}. Wait a moment or switch model.`
  if (status >= 500) return `The provider had a server error (HTTP ${status})${tail}. Try again or switch model.`
  return `HTTP ${status}${tail}`
}

export interface EngineRunInput {
  engine: EngineKind
  model: string
  endpoint: string
  system: string
  prompt: string
  cwd: string
  maxTokens: number
  timeoutMs: number
  /** How hard the model may think. 'auto' sends nothing. */
  reasoning?: ReasoningEffort
  /** Kill the session when it goes silent for this long. Defaults to a quarter of timeoutMs. */
  stallMs?: number
  signal?: AbortSignal
  /** Stop a Codex or Claude Code run after this many tool steps. Every step sends the whole conversation again, so steps are what a run costs. */
  maxSteps?: number
  onChunk?: (chunk: string) => void
  /** Path to an MCP servers JSON file; only Claude Code accepts one per run. */
  mcpConfig?: string
  /** This run delivers work, so it may change files in `cwd`. Left out, a CLI agent only reads. */
  writes?: boolean
  /** Planning chat: no shell either, so a "build it" message cannot be carried out through redirects. */
  noShell?: boolean
  /** Absolute paths of images the owner attached (screenshots, mockups). */
  images?: string[]
  /** Extra environment for CLI agents, such as connector keys. */
  env?: Record<string, string>
  /** The custom provider row this run belongs to, if any; its own key wins. */
  providerId?: string | null
}

/** Connector keys as the variable names their SDKs read; empty ones are left out. */
export function connectorEnv(c: AppSettings['connectors']): Record<string, string> {
  const pairs: Array<[string, string]> = [
    ['RESEND_API_KEY', c.resendKey], ['FIRECRAWL_API_KEY', c.firecrawlKey], ['POSTHOG_API_KEY', c.posthogKey],
    ['POSTHOG_HOST', c.posthogKey ? c.posthogHost : ''], ['SENTRY_DSN', c.sentryDsn], ['STRIPE_SECRET_KEY', c.stripeKey]
  ]
  return Object.fromEntries(pairs.filter(([, v]) => v?.trim()).map(([k, v]) => [k, v.trim()]))
}

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }

/** Attached images an engine can be sent: a known type, readable, up to 5 MB, at most four. */
export function loadImages(paths: string[] = []): Array<{ path: string; type: string; data: string }> {
  return paths.slice(0, 4).flatMap((path) => {
    const type = IMAGE_TYPES[extname(path).toLowerCase()]
    try { const data = type ? readFileSync(path) : null; return data && data.length <= 5 * 1024 * 1024 ? [{ path, type, data: data.toString('base64') }] : [] } catch { return [] }
  })
}

/** The user turn with its images, in each API's own shape; plain text when there are none. */
export function userContent(input: Pick<EngineRunInput, 'prompt' | 'images'>, api: 'openai' | 'anthropic' | 'gemini') {
  const images = loadImages(input.images)
  if (api === 'gemini') return [{ text: input.prompt }, ...images.map((i) => ({ inline_data: { mime_type: i.type, data: i.data } }))]
  if (!images.length) return input.prompt
  return api === 'openai'
    ? [{ type: 'text', text: input.prompt }, ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.type};base64,${i.data}` } }))]
    : [...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.type, data: i.data } })), { type: 'text', text: input.prompt }]
}

export interface EngineRunOutput {
  ok: boolean
  text: string
  inputTokens: number
  outputTokens: number
  costUsd: number
  externalId: string | null
  command: string
  error?: string
  /** A thinking model that stopped mid-plan: the text is its reasoning, not an answer. */
  reasoningOnly?: boolean
  /** The model hit max_tokens mid-answer, so its text is only part of a file. */
  truncated?: boolean
}

const CLI_ENGINES: EngineKind[] = ['cli-opencode', 'cli-claude', 'cli-codex', 'cli-gemini', 'cli-ollama', 'cli-freebuff', 'cli-custom']

/** Anthropic only takes a thinking budget in tokens, so the levels map to one. */
const THINKING_BUDGET: Partial<Record<ReasoningEffort, number>> = { low: 2048, medium: 8192, high: 16384 }

export function isCliEngine(engine: EngineKind) {
  return CLI_ENGINES.includes(engine)
}

const CLI_BIN: Partial<Record<EngineKind, string>> = {
  'cli-opencode': 'opencode',
  'cli-claude': 'claude',
  'cli-codex': 'codex',
  'cli-gemini': 'gemini',
  'cli-ollama': 'ollama',
  'cli-freebuff': 'freebuff',
  'cli-custom': ''
}

export async function detectProviders(creds: Credentials): Promise<ProviderStatus[]> {
  const engines = Object.keys(ENGINE_LABELS) as EngineKind[]
  const out: ProviderStatus[] = []
  for (const engine of engines) {
    const cli = isCliEngine(engine)
    if (cli) {
      const bin = CLI_BIN[engine]
      if (!bin) {
        out.push({ engine, label: ENGINE_LABELS[engine], kind: 'cli', available: false, detail: 'No executable configured', configured: false })
        continue
      }
      const path = await which(bin)
      out.push({
        engine,
        label: ENGINE_LABELS[engine],
        kind: 'cli',
        available: Boolean(path),
        detail: path ?? `${bin} not found on PATH`,
        // auth is per-CLI and cannot be probed without spending a call; presence on PATH is the only safe signal
        configured: Boolean(path)
      })
      continue
    }
    const keyed = !['api-ollama', 'api-lmstudio', 'api-vllm', 'api-custom'].includes(engine)
    const configured = keyed ? creds.configured(engine) : true
    out.push({
      engine,
      label: ENGINE_LABELS[engine],
      kind: 'api',
      available: configured,
      detail: keyed
        ? configured
          ? 'API key stored'
          : 'Add an API key in settings'
        : `Local endpoint: ${defaultEndpoint(engine)}`,
      configured
    })
  }
  return out
}

export function defaultEndpoint(engine: EngineKind): string {
  return ENGINE_ENDPOINTS[engine] ?? ''
}

export function modelFor(_engine: EngineKind, model: string) {
  return model?.trim() ?? ''
}

const listedFirst = new Map<string, Promise<string>>()
/** No model picked: use the first one the provider itself lists, instead of a built-in name that goes stale. */
export function providerModel(engine: EngineKind, endpoint: string, key: string | null): Promise<string> {
  const base = (engine === 'cli-ollama' ? ENGINE_ENDPOINTS['api-ollama']! : endpoint || defaultEndpoint(engine)).replace(/\/$/, '')
  const cacheKey = `${engine} ${base}`
  let found = listedFirst.get(cacheKey)
  if (!found) {
    const headers: Record<string, string> = engine === 'api-anthropic' ? { 'x-api-key': key ?? '', 'anthropic-version': '2023-06-01' }
      : engine === 'api-gemini' ? { 'x-goog-api-key': key ?? '' } : key ? { authorization: `Bearer ${key}` } : {}
    found = fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(12_000) }).then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const body = await res.json() as { data?: Array<{ id?: string }>; models?: Array<{ name?: string }> }
      const ids = [...(body.data ?? []).map((m) => m.id ?? ''), ...(body.models ?? []).map((m) => (m.name ?? '').replace(/^models\//, ''))]
      const first = bestDefaultModel(ids)
      if (!first) throw new Error('it lists no models')
      return first
    }).catch((error) => { listedFirst.delete(cacheKey); throw new Error(`No model chosen, and ${base}/models gave none (${(error as Error).message}). Pick a model in Settings.`) })
    listedFirst.set(cacheKey, found)
  }
  return found
}

/**
 * OpenCode 2 hands a run to a background service, which carries on writing files after the run is
 * stopped. `--standalone` ties the work to our process. Older versions lack the flag and do not need it.
 */
let standalone: Promise<boolean> | null = null
/**
 * The owner's own Codex skills and plugins are described to it on every call: about 6,000 tokens of
 * 28,000 for a one-word answer (measured, Codex 0.164). Ventriee sends the skills a task needs itself.
 * Set for this call only; a version that does not know one of these ignores it.
 */
const CODEX_LEAN = ['skills.include_instructions', 'features.plugins', 'features.apps', 'features.multi_agent', 'features.image_generation'].flatMap((key) => ['--config', `${key}=false`])
/**
 * The same for OpenCode: every installed skill and sub-agent is listed again on every step, about
 * 18,000 of 25,000 tokens on a computer with many (measured, OpenCode 2.1.4). Permission rules in
 * the project's config still apply on top.
 */
const OPENCODE_LEAN = JSON.stringify({ permission: { skill: 'deny', task: 'deny' } })

/** One line of `opencode run --format json` as the text a person would read, adding its tokens to `used`. */
export function openCodeLine(line: string, used: { input: number; output: number }): string {
  let ev: { type?: string; part?: { text?: string; tool?: string; state?: { input?: Record<string, unknown>; error?: string }; tokens?: { input?: number; output?: number; reasoning?: number; cache?: { read?: number; write?: number } } }; error?: { message?: string; type?: string } }
  try { ev = JSON.parse(line) } catch { return `${line}\n` }
  if (!ev || typeof ev !== 'object') return `${line}\n`
  const part = ev.part
  if (ev.type === 'text') return `${part?.text ?? ''}\n\n`
  if (ev.type === 'error') return `Error: ${ev.error?.message ?? ev.error?.type ?? line}\n`
  if (ev.type === 'tool_use') {
    const what = part?.state?.input ?? {}
    const on = what.path ?? what.filePath ?? what.command ?? what.pattern ?? what.url ?? ''
    return `> ${part?.tool ?? 'tool'} ${String(on).split('\n')[0].slice(0, 160)}${part?.state?.error ? ` (${part.state.error})` : ''}\n`
  }
  if (ev.type === 'step_finish' && part?.tokens) {
    const t = part.tokens
    used.input += (t.input ?? 0) + (t.cache?.read ?? 0) + (t.cache?.write ?? 0)
    used.output += (t.output ?? 0) + (t.reasoning ?? 0)
  }
  return ''
}
const openCodeStandalone = () => standalone ??= runCli({ executable: 'opencode', args: ['run', '--help'], cwd: process.cwd(), timeoutMs: 15_000 })
  .then((r) => {
    if (!r.ok) standalone = null // ask again next time
    return r.output.includes('--standalone')
  })

let openCodeDefault = () => ''
/**
 * The model for OpenCode runs that name none. OpenCode's own default may be billed by use, and
 * a run nobody picked a model for must not cost money. '' leaves the choice to OpenCode.
 */
export function setOpenCodeDefault(pick: () => string) { openCodeDefault = pick }

/** Extra Claude subscriptions: each one signs in once into its own folder, ~/.claude-account-2, -3 and so on. */
export const claudeAccountDir = (n: number) => join(homedir(), `.claude-account-${n}`)
export function claudeAccounts(): string[] {
  const out = [''] // '' is the normal `claude` login
  for (let n = 2; existsSync(claudeAccountDir(n)); n++) out.push(claudeAccountDir(n))
  return out
}
/** A failed Claude run that another account could do: this one hit its limit or is signed out. */
export const claudeAccountSpent = (output: string) => /usage limit|hit your limit|limit reached|out of (extra )?usage|not logged in|\/login|credit balance/i.test(output)
let claudeTurn = 0

/** OpenCode opens with colour codes and a "> plan · model" line, which are not part of its answer. */
export const withoutBanner = (output: string) => output.replace(/^(?:\x1b\[[0-9;]*m|\s)*> \w[\w-]* · [^\r\n]*(?:\x1b\[[0-9;]*m|\s)*/, '')

/**
 * CLI adapters differ per tool: each has its own non-interactive entrypoint and flags.
 * The prompt always goes over stdin. Passing a multi-line brief as an argument means
 * cmd.exe parses it on Windows (the npm .cmd shims), and a stray quote in the brief
 * leaves the session waiting on stdin forever.
 */
export function buildCliInvocation(input: EngineRunInput): { bin: string; args: string[]; stdin?: string } {
  // No CLI takes separate instructions in the same way, so they lead the prompt. Left out, an agent never learns its role or its answer format.
  if (input.system.trim()) input = { ...input, prompt: `${input.system.trim()}\n\n${input.prompt}` }
  const model = input.model.trim()
  switch (input.engine) {
    case 'cli-opencode': {
      // JSON reports the tokens used. Plain text streams word by word, which the chat and the planner show live.
      // shortcut: OpenCode 2.1.4 quits before reporting its last step, so a count is one step short, drop this note when it does.
      const args = ['run', '--format', input.writes ? 'json' : 'default']
      const use = model || openCodeDefault()
      if (use) args.push('--model', use)
      // Planning and review only read. OpenCode's own `plan` agent refuses to change files.
      if (!input.writes) args.push('--agent', 'plan')
      return { bin: 'opencode', args, stdin: input.prompt }
    }
    case 'cli-claude': {
      const args = ['-p', '--output-format', 'json']
      if (model) args.push('--model', model)
      if (input.mcpConfig) args.push('--mcp-config', input.mcpConfig)
      if (input.maxSteps) args.push('--max-turns', String(input.maxSteps))
      // Nobody can answer a permission prompt in -p mode, so without this every edit is refused.
      if (input.writes) args.push('--permission-mode', 'acceptEdits')
      // A planning or review run only reads, as Codex (read-only sandbox) and OpenCode (plan agent) do.
      // Without this Claude saves the answer to a file and replies "the brief is written".
      args.push('--disallowedTools', [...claudeDenyList(), ...(input.writes ? [] : ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']), ...(input.noShell ? ['Bash', 'PowerShell'] : [])].join(','))
      return { bin: 'claude', args, stdin: input.prompt }
    }
    case 'cli-codex': {
      // `codex exec` is read-only unless told otherwise; workspace-write still keeps it inside cwd.
      const args = ['exec', '--json', '--skip-git-repo-check', '--sandbox', input.writes ? 'workspace-write' : 'read-only', ...CODEX_LEAN]
      // Codex takes its thinking budget as a config override, not a flag.
      // 'none' is OpenAI's own "do not think" value; the flag is the same, so no special case.
      const effort = input.reasoning && input.reasoning !== 'auto' ? input.reasoning : ''
      if (effort) args.push('--config', `model_reasoning_effort="${effort}"`)
      if (model) args.push('--model', model)
      for (const image of loadImages(input.images)) args.push('--image', image.path)
      return { bin: 'codex', args, stdin: input.prompt }
    }
    case 'cli-gemini': {
      const args: string[] = []
      if (model) args.push('--model', model)
      return { bin: 'gemini', args, stdin: input.prompt }
    }
    case 'cli-ollama': {
      return { bin: 'ollama', args: ['run', model], stdin: input.prompt }
    }
    default: {
      // A custom template that asks for the prompt in its arguments gets it there;
      // otherwise the prompt is piped, which is safe for any length.
      // The first word is the program, as the owner wrote it; the prompt never becomes one.
      const [bin = '', ...rest] = splitArgs(input.endpoint.trim())
      const wantsArg = rest.some((p) => p.includes('{prompt}'))
      const args = rest.map((p) => p.replaceAll('{prompt}', input.prompt))
      return wantsArg ? { bin, args } : { bin, args, stdin: input.prompt }
    }
  }
}

function splitArgs(template: string): string[] {
  const out: string[] = []
  let cur = ''
  let quote: string | null = null
  for (const ch of template) {
    if (quote) {
      if (ch === quote) quote = null
      else cur += ch
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === ' ') {
      if (cur) out.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur) out.push(cur)
  return out
}

/** Claude's JSON envelope carries the real answer plus usage/cost. */
export function parseClaudeJson(raw: string) {
  try {
    // stderr is merged into the output, so warnings can precede the one-line JSON result.
    const line = raw.trim().split(/\r?\n/).reverse().find((l) => l.trim().startsWith('{')) ?? raw
    const parsed = JSON.parse(line.trim()) as {
      result?: string
      total_cost_usd?: number
      usage?: { input_tokens?: number; output_tokens?: number }
      session_id?: string
    }
    if (parsed && typeof parsed === 'object') {
      return {
        text: parsed.result ?? raw,
        cost: Number(parsed.total_cost_usd ?? 0),
        inTok: Number(parsed.usage?.input_tokens ?? 0),
        outTok: Number(parsed.usage?.output_tokens ?? 0),
        externalId: parsed.session_id ?? null
      }
    }
  } catch {
    /* not JSON, fall through */
  }
  return null
}

/** Finished tool steps (commands, edits, tool calls) in Codex's JSON output so far. */
export function codexSteps(raw: string): number {
  return raw.split(/\r?\n/).filter((line) => {
    try {
      const ev = JSON.parse(line) as { type?: string; item?: { type?: string } }
      return ev.type === 'item.completed' && !['agent_message', 'reasoning', 'todo_list', 'error'].includes(ev.item?.type ?? '')
    } catch { return false }
  }).length
}

function parseCodexJson(raw: string) {
  const lines = raw.split(/\r?\n/).filter(Boolean)
  let text = ''
  let inTok = 0
  let outTok = 0
  let externalId: string | null = null
  for (const line of lines) {
    try {
      const ev = JSON.parse(line) as Record<string, unknown>
      const type = String(ev.type ?? '')
      if (type === 'thread.started') externalId = String(ev.thread_id ?? '') || null
      if (type === 'item.completed') {
        const item = ev.item as { type?: string; text?: string } | undefined
        if (item?.type === 'agent_message' && item.text) text += (text ? '\n\n' : '') + item.text // separate messages, or sentences run together
      }
      const usage = ev.usage as { input_tokens?: number; output_tokens?: number } | undefined
      if (usage) {
        inTok = Number(usage.input_tokens ?? inTok)
        outTok = Number(usage.output_tokens ?? outTok)
      }
    } catch {
      /* plain log line */
    }
  }
  return { text: text || raw, inTok, outTok, externalId }
}

/**
 * The key for a run: a custom provider's own key wins; the engine slot is only
 * a fallback so a single-provider config keeps working. Never mirrors one
 * provider's key onto another that shares the same engine.
 */
export function resolveKey(creds: Credentials, engine: EngineKind, providerId?: string | null): string {
  if (providerId) {
    const own = creds.getKey(`cred:provider:${providerId}`)
    if (own) return own
  }
  return creds.get(engine) ?? ''
}

/** The host a run could not look up. That is this computer's connection, not the model. */
export const lostHost = (error: string | undefined) => /getaddrinfo (?:ENOTFOUND|EAI_AGAIN) ([\w.-]+\w)/.exec(error ?? '')?.[1] ?? null

/** Wait until a host can be looked up again. False when it stays away for `forMs`, or the run is stopped. */
export async function hostBack(host: string, signal?: AbortSignal, forMs = 10 * 60_000, everyMs = 5000): Promise<boolean> {
  for (const end = Date.now() + forMs; Date.now() < end;) {
    await sleep(everyMs, undefined, { signal }).catch(() => undefined)
    if (signal?.aborted) return false
    if (await lookup(host).then(() => true, () => false)) return true
  }
  return false
}

/**
 * Run a model. When the internet connection drops, wait for it and run again: failing here made
 * routing drop every free model and move the work to the owner's paid plan.
 */
export async function runEngine(input: EngineRunInput, creds: Credentials): Promise<EngineRunOutput> {
  let result = await runEngineOnce(input, creds)
  for (let again = 0; again < 2 && !result.ok && !input.signal?.aborted; again++) {
    // A custom endpoint nobody can look up is most likely a typing mistake.
    const host = input.engine.endsWith('-custom') ? null : lostHost(result.error)
    if (!host) break
    input.onChunk?.(`\nCannot reach ${host}. Waiting for the internet connection.\n`)
    if (!await hostBack(host, input.signal)) break
    result = await runEngineOnce(input, creds)
  }
  return result
}

async function runEngineOnce(input: EngineRunInput, creds: Credentials): Promise<EngineRunOutput> {
  let model = modelFor(input.engine, input.model)
  if (!model && (input.engine === 'cli-ollama' || (!isCliEngine(input.engine) && input.engine !== 'api-custom'))) {
    try { model = await providerModel(input.engine, input.endpoint.trim(), resolveKey(creds, input.engine, input.providerId)) } catch (error) { return fail((error as Error).message, '') }
  }
  if (input.engine === 'cli-freebuff') {
    // Its server refuses scripted use and counts strikes against the owner's account, so no agent may run it.
    return fail('Freebuff does not allow automated use, so agents cannot run it. Open it yourself from the Code view, or give this agent another engine.', 'freebuff')
  }
  if (isCliEngine(input.engine)) {
    // CLI agents open files themselves, so attached images are named by path.
    const images = loadImages(input.images)
    if (images.length) input = { ...input, prompt: `${input.prompt}\n\nThe owner attached these images; open and look at them before you start:\n${images.map((i) => `- ${i.path}`).join('\n')}` }
    const { bin, args, stdin } = buildCliInvocation({ ...input, model })
    if (input.engine === 'cli-opencode' && await openCodeStandalone()) args.splice(1, 0, '--standalone')
    const command = `${bin} ${args.map((a) => (a.length > 80 ? `${a.slice(0, 77)}...` : a)).join(' ')}`
    // A writing OpenCode run gets the destructive-command rules as a project config file.
    const releaseGuard = input.engine === 'cli-opencode' && input.writes ? holdOpenCodeGuard(input.cwd) : () => undefined
    // Claude runs on the account whose turn it is; one that is spent hands the task to the next.
    const accounts = input.engine === 'cli-claude' ? claudeAccounts() : ['']
    let result!: Awaited<ReturnType<typeof runCli>>
    const maxSteps = input.engine === 'cli-codex' ? input.maxSteps : undefined
    const steps = new AbortController()
    let seen = ''
    const used = { input: 0, output: 0 }
    const env = input.engine === 'cli-opencode' ? { OPENCODE_CONFIG_CONTENT: process.env.OPENCODE_CONFIG_CONTENT ?? OPENCODE_LEAN, ...input.env } : input.env
    const onChunk = maxSteps ? (chunk: string) => {
      input.onChunk?.(chunk)
      seen += chunk
      if (chunk.includes('\n') && codexSteps(seen) >= maxSteps) steps.abort()
    } : input.onChunk
    const signal = maxSteps ? AbortSignal.any([steps.signal, ...(input.signal ? [input.signal] : [])]) : input.signal
    try {
      const start = claudeTurn
      for (let i = 0; i < accounts.length; i++) {
        const at = (start + i) % accounts.length
        const dir = accounts[at]
        result = await runCli({
          executable: bin,
          args,
          cwd: input.cwd,
          timeoutMs: input.timeoutMs,
          // A silent CLI is wedged, not thinking: fail it in a quarter of the budget
          // instead of burning the whole session window. Claude's JSON mode prints only when it
          // is done, so silence proves nothing there: only the time limit applies.
          stallMs: input.engine === 'cli-claude' ? input.timeoutMs : input.stallMs ?? Math.max(60_000, Math.round(input.timeoutMs / 4)),
          signal,
          onChunk,
          mapLine: input.engine === 'cli-opencode' && input.writes ? (line) => openCodeLine(line, used) : undefined,
          input: stdin,
          env: dir ? { ...env, CLAUDE_CONFIG_DIR: dir } : env
        })
        const spent = (!result.ok || /"is_error":\s*true/.test(result.output)) && claudeAccountSpent(`${result.output}\n${result.error ?? ''}`)
        if (!spent || input.signal?.aborted) { if (accounts.length > 1) claudeTurn = at; break }
        if (accounts.length > 1) claudeTurn = (at + 1) % accounts.length
      }
    } finally { releaseGuard() }
    // Killing the .cmd host on Windows can still report exit code 0.
    if (steps.signal.aborted || (input.engine === 'cli-claude' && /"subtype":\s*"error_max_turns"/.test(result.output))) result = { ...result, ok: false, error: `Session reached its ${input.maxSteps} step limit` }
    let text = result.output
    let inTok = 0
    let outTok = 0
    let cost = 0
    let externalId: string | null = null

    if (input.engine === 'cli-claude') {
      const parsed = parseClaudeJson(result.output)
      if (parsed) {
        text = parsed.text
        cost = parsed.cost
        inTok = parsed.inTok
        outTok = parsed.outTok
        externalId = parsed.externalId
      }
    } else if (input.engine === 'cli-codex') {
      const parsed = parseCodexJson(result.output)
      text = parsed.text
      inTok = parsed.inTok
      outTok = parsed.outTok
      externalId = parsed.externalId
    } else if (input.engine === 'cli-opencode') {
      text = withoutBanner(result.output)
      inTok = used.input
      outTok = used.output
    }

    return {
      ok: result.ok,
      text: text.trim(),
      inputTokens: inTok,
      outputTokens: outTok || Math.round(text.length / 4),
      costUsd: cost,
      externalId,
      command,
      error: (result.error ?? (result.ok ? undefined : exitError(result.code, text || result.output)))?.replace(/\x1b\[[0-9;]*m/g, '')
    }
  }

  const timeout = AbortSignal.timeout(Math.max(1, input.timeoutMs))
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout
  return runApiEngine({ ...input, model, signal }, creds)
}

async function runApiEngine(input: EngineRunInput & { model: string }, creds: Credentials): Promise<EngineRunOutput> {
  const endpoint = input.endpoint.trim() || defaultEndpoint(input.engine)
  if (input.engine === 'api-anthropic') return anthropic(input, creds, endpoint)
  if (input.engine === 'api-gemini') return gemini(input, creds, endpoint)
  return openaiCompatible(input, creds, endpoint)
}

export async function readSse(
  body: ReadableStream<Uint8Array>,
  onEvent: (payload: string) => void
) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const dispatch = (part: string) => {
    const data = part.split(/\r?\n/).filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, '')).join('\n')
    if (data) onEvent(data)
  }
  try { for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split(/\r?\n\r?\n/)
    buffer = parts.pop() ?? ''
    for (const part of parts) {
      dispatch(part)
    }
  }
  buffer += decoder.decode()
  if (buffer.trim()) dispatch(buffer)
  } finally { reader.releaseLock() }
}

/**
 * One streamed OpenAI-style chunk, reduced to what the studio cares about.
 * Thinking models (qwen3, deepseek-r1) stream their plan on `reasoning` or
 * `reasoning_content` instead of `content`; dropping those keys makes a session
 * that really ran look like an empty result.
 */
export function parseChatChunk(payload: string): {
  text: string
  reasoning: string
  inTok: number | null
  outTok: number | null
  finish: string | null
} | null {
  try {
    const chunk = JSON.parse(payload) as {
      choices?: Array<{
        delta?: { content?: string; reasoning?: string; reasoning_content?: string }
        finish_reason?: string | null
      }>
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }
    const choice = chunk.choices?.[0]
    return {
      text: choice?.delta?.content ?? '',
      reasoning: choice?.delta?.reasoning ?? choice?.delta?.reasoning_content ?? '',
      inTok: chunk.usage?.prompt_tokens ?? null,
      outTok: chunk.usage?.completion_tokens ?? null,
      finish: choice?.finish_reason ?? null
    }
  } catch {
    return null // keepalive fragment, not a chunk
  }
}

async function openaiCompatible(
  input: EngineRunInput & { model: string },
  creds: Credentials,
  endpoint: string
): Promise<EngineRunOutput> {
  const key = resolveKey(creds, input.engine, input.providerId)
  const url = `${endpoint.replace(/\/$/, '')}/chat/completions`
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (key) headers.authorization = `Bearer ${key}`
  if (input.engine === 'api-openrouter') {
    headers['HTTP-Referer'] = 'https://ventriee.local'
    headers['X-Title'] = 'Ventriee'
  }
  let text = ''
  let reasoning = ''
  let inTok = 0
  let outTok = 0
  let finish: string | null = null
  try {
    // Extended-thinking providers burn their whole output budget on reasoning and
    // return no answer. When the owner set reasoning Off, send the provider's own
    // "thinking disabled" field instead of omitting the parameter (which leaves
    // the provider default, usually thinking on).
    const thinkingOff = input.reasoning === 'none'
    const thinkingDisable = thinkingOff
      ? input.engine === 'api-deepseek'
        ? { thinking: { type: 'disabled' } }
        // Deploy hosts open models (GLM, Qwen); chat-template servers read enable_thinking. Deploy's GLM 5.3 flash
        // accepts both fields and still thinks briefly, so the orchestrator's retry also gives it more room.
        : input.engine === 'api-deploy'
          ? { thinking: { type: 'disabled' }, chat_template_kwargs: { enable_thinking: false } }
          : {}
      : {}
    const send = (maxTokens: number) => fetch(url, {
      method: 'POST',
      headers,
      signal: input.signal,
      body: JSON.stringify({
        model: input.model,
        stream: true,
        stream_options: { include_usage: true },
        max_tokens: maxTokens,
        ...thinkingDisable,
        // Only sent when the owner picked a level; 'auto' leaves the model's own default.
        ...(input.reasoning && input.reasoning !== 'auto' && input.reasoning !== 'none' ? { reasoning_effort: input.reasoning } : {}),
        messages: [
          { role: 'system', content: input.system },
          { role: 'user', content: userContent(input, 'openai') }
        ]
      })
    })
    let budget = input.maxTokens
    let res = await send(budget)
    if (res.status === 400) {
      // Small hosted models cap output below the studio's default (Groq: "`max_tokens` must be
      // less than or equal to `4096`"). Retry once at the cap the provider named.
      const body = await res.text()
      const cap = Number(/max_tokens`? must be less than or equal to `?(\d+)/i.exec(body)?.[1])
      if (!(cap > 0 && cap < input.maxTokens)) return fail(httpError(400, body), `${input.engine} ${input.model}`)
      res = await send(budget = cap)
    }
    if (res.status === 413) {
      // Free tiers count the prompt plus max_tokens against a per-minute limit (Groq: "Limit 8000,
      // Requested 8556"). Retry once with the answer trimmed to what is left, if that is still useful.
      const body = await res.text()
      const over = /Limit (\d+), Requested (\d+)/i.exec(body)
      const left = over ? budget - (Number(over[2]) - Number(over[1])) - 100 : 0
      if (left < 1024) return fail(httpError(413, body), `${input.engine} ${input.model}`)
      res = await send(budget = left)
    }
    if (res.status === 429) {
      // Free tiers meter tokens per minute and say how long to wait (Groq: "Please try again in 6.2s").
      // A short wait beats failing the planner over to a generic plan; a long one is a real quota.
      const body = await res.text()
      const wait = retryAfterSeconds(res.headers.get('retry-after'), body)
      if (wait === null || wait > 60) return fail(httpError(429, body), `${input.engine} ${input.model}`)
      await new Promise((resolve) => setTimeout(resolve, Math.ceil(wait * 1000) + 250))
      if (input.signal?.aborted) return fail('Cancelled', `${input.engine} ${input.model}`)
      res = await send(budget)
    }
    if (!res.ok || !res.body) {
      return fail(httpError(res.status, await res.text()), `${input.engine} ${input.model}`)
    }
    await readSse(res.body, (payload) => {
      if (payload === '[DONE]') return
      const delta = parseChatChunk(payload)
      if (!delta) return
      if (delta.text) {
        text += delta.text
        input.onChunk?.(delta.text)
      }
      reasoning += delta.reasoning
      if (delta.inTok !== null) inTok = delta.inTok
      if (delta.outTok !== null) outTok = delta.outTok
      if (delta.finish) finish = delta.finish
    })
    // A model that ran out of budget mid-thought has no answer, only a plan. Say so plainly
    // rather than handing the reviewer an empty string.
    if (!text.trim() && reasoning.trim()) {
      return answered(reasoning, `POST ${url} (reasoning only)`, { inputTokens: inTok, outputTokens: outTok, reasoningOnly: true })
    }
    return answered(text, `POST ${url}`, {
      inputTokens: inTok,
      outputTokens: outTok,
      // A file written from a reply that stopped at max_tokens is only half a
      // file. finish_reason is the clean signal, but not every provider sends it:
      // Deploy answered three times with no finish_reason, exactly max_tokens
      // reported, and a tsconfig cut off mid-object was accepted as done. So a
      // reply that spent its whole budget without saying it stopped is cut off.
      truncated: finish === 'length' || (finish !== 'stop' && outTok >= budget)
    })
  } catch (error) {
    return fail((error as Error).message, `POST ${url}`)
  }
}

async function anthropic(
  input: EngineRunInput & { model: string },
  creds: Credentials,
  endpoint: string
): Promise<EngineRunOutput> {
  const key = creds.get('api-anthropic')
  if (!key) return fail('Anthropic API key not configured', 'anthropic')
  const url = `${endpoint.replace(/\/$/, '')}/messages`
  const thinking = THINKING_BUDGET[input.reasoning ?? 'auto'] ?? 0
  let text = ''
  let inTok = 0
  let outTok = 0
  let truncated = false
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01'
      },
      signal: input.signal,
      body: JSON.stringify({
        model: input.model,
        // Extended thinking needs a budget, and max_tokens has to exceed it.
        max_tokens: thinking ? Math.max(input.maxTokens, thinking + 2048) : input.maxTokens,
        system: input.system,
        stream: true,
        ...(thinking ? { thinking: { type: 'enabled', budget_tokens: thinking } } : {}),
        messages: [{ role: 'user', content: userContent(input, 'anthropic') }]
      })
    })
    if (!res.ok || !res.body) return fail(httpError(res.status, await res.text()), 'anthropic')
    await readSse(res.body, (payload) => {
      try {
        const ev = JSON.parse(payload) as {
          type?: string
          delta?: { text?: string; stop_reason?: string }
          message?: { usage?: { input_tokens?: number } }
          usage?: { output_tokens?: number }
        }
        if (ev.type === 'content_block_delta' && ev.delta?.text) {
          text += ev.delta.text
          input.onChunk?.(ev.delta.text)
        }
        if (ev.type === 'message_start') inTok = ev.message?.usage?.input_tokens ?? inTok
        if (ev.type === 'message_delta') {
          outTok = ev.usage?.output_tokens ?? outTok
          if (ev.delta?.stop_reason === 'max_tokens') truncated = true
        }
      } catch {
        /* ignore */
      }
    })
    return answered(text, `POST ${url}`, { inputTokens: inTok, outputTokens: outTok, truncated })
  } catch (error) {
    return fail((error as Error).message, 'anthropic')
  }
}

async function gemini(
  input: EngineRunInput & { model: string },
  creds: Credentials,
  endpoint: string
): Promise<EngineRunOutput> {
  const key = creds.get('api-gemini')
  if (!key) return fail('Gemini API key not configured', 'gemini')
  const url = `${endpoint.replace(/\/$/, '')}/models/${input.model}:streamGenerateContent?alt=sse`
  let text = ''
  let outTok = 0
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      signal: input.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: input.system }] },
        contents: [{ role: 'user', parts: userContent(input, 'gemini') }],
        generationConfig: { maxOutputTokens: input.maxTokens }
      })
    })
    if (!res.ok || !res.body) return fail(httpError(res.status, await res.text()), 'gemini')
    await readSse(res.body, (payload) => {
      try {
        const ev = JSON.parse(payload) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number }
        }
        const delta = ev.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
        if (delta) {
          text += delta
          input.onChunk?.(delta)
        }
        outTok = ev.usageMetadata?.candidatesTokenCount ?? outTok
      } catch {
        /* ignore */
      }
    })
    return answered(text, `POST ${url.replace(key, '***')}`, { inputTokens: 0, outputTokens: outTok })
  } catch (error) {
    return fail((error as Error).message, 'gemini')
  }
}

/** One successful reply. Cost is 0 because no provider here publishes a per-token rate. */
function answered(
  text: string,
  command: string,
  extra: { inputTokens?: number; outputTokens?: number; truncated?: boolean; reasoningOnly?: boolean } = {}
): EngineRunOutput {
  return {
    ok: true,
    text: text.trim(),
    ...extra,
    inputTokens: extra.inputTokens ?? 0,
    outputTokens: extra.outputTokens || Math.round(text.length / 4),
    costUsd: 0,
    externalId: null,
    command
  }
}

function fail(message: string, command: string): EngineRunOutput {
  return {
    ok: false,
    text: '',
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    externalId: null,
    command,
    error: message
  }
}

/** Cheap connectivity check that never fabricates success. */
export async function testEngine(
  engine: EngineKind,
  model: string,
  endpoint: string,
  creds: Credentials
): Promise<{ ok: boolean; detail: string }> {
  if (isCliEngine(engine)) {
    const bin = CLI_BIN[engine]
    if (!bin) return { ok: false, detail: 'Configure the executable command for this custom CLI' }
    const path = await which(bin)
    if (!path) return { ok: false, detail: `${bin} is not installed or not on PATH` }
    const result = await runCli({ executable: bin, args: ['--version'], cwd: process.cwd(), timeoutMs: 20000 })
    return {
      ok: true,
      detail: `${path} · ${(result.output.split(/\r?\n/)[0] ?? 'installed').slice(0, 120)}`
    }
  }
  const key = creds.get(engine)
  const base = (endpoint || defaultEndpoint(engine)).replace(/\/$/, '')
  try {
    if (engine === 'api-anthropic') {
      if (!key) return { ok: false, detail: 'No API key stored' }
      const res = await fetch(`${base}/models`, { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } })
      return res.ok ? { ok: true, detail: 'Anthropic reachable, key accepted' } : { ok: false, detail: `HTTP ${res.status}` }
    }
    if (engine === 'api-gemini') {
      if (!key) return { ok: false, detail: 'No API key stored' }
      const res = await fetch(`${base}/models`, { headers: { 'x-goog-api-key': key } })
      return res.ok ? { ok: true, detail: 'Gemini reachable, key accepted' } : { ok: false, detail: `HTTP ${res.status}` }
    }
    const res = await fetch(`${base}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {} })
    if (!res.ok) return { ok: false, detail: `HTTP ${res.status} from ${base}/models` }
    const body = (await res.json()) as { data?: Array<{ id?: string }> }
    const count = body.data?.length ?? 0
    const hit = model && body.data?.some((m) => m.id === model)
    return { ok: true, detail: `${count} models${hit ? `, ${model} present` : ''} at ${base}` }
  } catch (error) {
    return { ok: false, detail: (error as Error).message }
  }
}

/** "Exit code 1" alone tells the owner nothing; append the CLI's last line of output. */
export function exitError(code: number | null, output: string): string {
  const last = output.trim().split(/\r?\n/).filter((l) => l.trim()).pop()?.trim().slice(0, 240)
  return last ? `Exit code ${code}: ${last}` : `Exit code ${code}`
}
