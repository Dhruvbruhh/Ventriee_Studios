import type { Store } from '../core/store'
import type { Credentials } from '../core/credentials'
import type { MemoryService } from '../knowledge/memory'
import { runEngine, modelFor, defaultEndpoint, testEngine, withoutBanner } from '../engines/engines'
import { ENGINE_LABELS, KEYED_API_ENGINES, LOCAL_API_ENGINES } from '../../shared/types'
import type {
  ChatMessage,
  EngineKind,
  ModelOption,
  Project,
  PromptDoc,
  ProviderConfig
} from '../../shared/types'
import { redact } from '../core/redact'
import { ensureSections, SECTIONS } from './brief'
import { classifyIntent, protocolFor } from './intent'
import { classifyFailure, LIMIT_REACHED } from '../../shared/failover'

type Choice = { engine: EngineKind; model: string; endpoint: string }
const modelKey = (c: Choice) => `${c.engine} ${c.endpoint} ${c.model}`
const SPENT_FOR_MS = 10 * 60_000
/** The model runs on this computer, so what it is asked never leaves it. */
const onThisComputer = (c: Choice) => c.engine === 'cli-ollama' || /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(`${c.endpoint || defaultEndpoint(c.engine)}/`)

/** What of a running answer the owner may see: no colour codes, no tool banner, no error a next model may still fix, no JSON. */
export function liveText(engine: EngineKind, raw: string): string {
  if (engine === 'cli-codex' || engine === 'cli-claude') return ''
  const plain = raw.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b[^a-zA-Z]*$/, '')
  if (engine !== 'cli-opencode') return plain
  const text = withoutBanner(plain)
  return /^\s*(?:>[^\n]*|Error:[\s\S]*)?$/.test(text) ? '' : text
}

/**
 * Planner chat is deliberately separate from worker execution: nothing here
 * queues a task or starts a session. It only talks, then produces prompt text
 * the owner can edit, enhance, and hand to the orchestrator explicitly.
 */

const CHAT_SYSTEM = `You are the planning partner inside Ventriee, a software studio.

The owner is describing something they want built. Your job in this conversation is to plan, not to build.

Rules:
- Never claim you have created files, run commands, or started work. You have not; this is conversation only.
- You may read the workspace, never change it. When the owner says "build it", do not look for a way to write files (shell, redirects, scripts): reply with the plan and tell them to press Create prompt. Once the owner approves, Ventriee turns this chat into a brief and its own workers build it, so do not say the workspace is read-only or that you cannot hand off work.
- Ask the smallest set of high-value questions that would change the design. Do not interrogate.
- When the owner is vague, say what is missing in one line, then propose a concrete default so they can just agree.
- Be concrete about technology, data model, auth and deployment when the owner's idea already implies them.
- Keep replies short and dense. No filler, no restating their message back to them.
- Markdown is fine; use it sparingly (short lists, bold labels).`

/** Also used by the orchestrator, to turn a big brief into the project docs. */
export const PROMPT_SYSTEM = `You are a senior technical planner writing a development brief for an engineering team.

Produce a single structured Markdown document with exactly these sections, in this order:
${SECTIONS.map((s) => `## ${s}`).join('\n')}

Rules:
- Write Objective and Features in plain words a shop owner understands: the owner reads those two. Technical detail goes in the later sections.
- For a small change, Sitemap, User Roles and Permissions, User Flows and Integrations may each just say "Not applicable."
- Only state decisions the conversation supports. Where the owner left something open, choose a sensible default and mark it clearly as a default.
- A fact only the owner knows (phone, email, street address, opening hours, prices, staff) is never made up to look real: a visitor would call it. Use a sample nobody can mistake or reach, such as 00000 00000 or hello@example.com, and list it as something the owner must give.
- Small means little machinery, never thin content. A site for a business has what its visitors come to look for, asked for or not: for a gym what it offers, class times, membership options, the place and hours, common questions and how to join. An answer to a question says what matters most; it does not remove the rest. Whatever only the owner knows is a clearly marked sample.
- For looks, give the mood, the audience and anything the owner said. Leave exact colours, fonts and layouts to the designer, who decides them next.
- No sign-in, admin area, database or server of its own unless they asked for one or a requested feature cannot work without it, and then say which. A message, booking or join form on a small business site opens a ready-written WhatsApp message or email to the owner, unless they asked to keep the entries.
- Be specific: names, versions, endpoints, table columns, status codes. No hedging.
- Workers with write access build from this brief. Never mention your own tools, permissions or build status, and never ask for write access.
- Your reply is the document: the app saves it. Never create or look for a file to put it in.
- No preamble, no closing remarks. Start with "## ${SECTIONS[0]}".`

const ENHANCE_SYSTEM = `You are reviewing a development brief before an engineering team starts work.

Rewrite the brief so it is unambiguous and complete. You must:
- Tighten vague instructions into testable ones.
- Add requirements that are obviously missing for this kind of product.
- Resolve contradictions and remove duplication.
- Add edge cases, security considerations and performance limits where relevant.
- Put implementation work in a sensible dependency order.
- Make every acceptance criterion checkable by someone who did not write it.
- Keep everything the original already got right; do not invent scope the owner never asked for.

Keep the same section headings. Output the improved document only, no commentary.`

/** Session numbers named as "@Session 2" / "@session2" in a message, deduplicated and within range. */
export function mentionedSessions(text: string, count: number): number[] {
  const found = [...text.matchAll(/@session\s*(\d+)/gi)].map((m) => Number(m[1])).filter((n) => n >= 1 && n <= count)
  return [...new Set(found)]
}

export class PlanningService {
  constructor(
    private store: Store,
    private creds: Credentials,
    private memory: MemoryService,
    private notify: () => void,
    private emitChunk: (payload: { projectId: string; messageId: string; chunk: string }) => void,
    /** Other models to try, best first, when the picked one fails. Optional so tests can omit it. */
    private alternatives: (failed: Choice) => Choice[] = () => []
  ) {}

  /** The engine/model/endpoint triple every call in this class sends, one endpoint default included. */
  private engine(choice: { engine: EngineKind; model: string; endpoint: string }) {
    return { engine: choice.engine, model: choice.model, endpoint: choice.endpoint || defaultEndpoint(choice.engine) }
  }

  /** Models whose limit was reached, and when: asking them again straight away only makes the owner wait. */
  private spent = new Map<string, number>()

  /**
   * One planner question: the owner's pick first, then up to two routed alternatives when it fails.
   * Writing the plan needs this as much as the chat does, or the build stops where the chat went on.
   * A question put to a model on this computer is never passed on to one online.
   */
  async ask(
    choice: Choice,
    input: Omit<Parameters<typeof runEngine>[0], 'engine' | 'model' | 'endpoint' | 'onChunk'>,
    onText?: (text: string, added: string) => void
  ): Promise<{ ok: boolean; text: string; error: string; used: Choice; tried: Array<{ choice: Choice; why: string }> }> {
    const account = (c: Choice) => `${c.engine} ${c.endpoint || defaultEndpoint(c.engine)}`
    const rested = (c: Choice) => Date.now() - (this.spent.get(modelKey(c)) ?? 0) > SPENT_FOR_MS
    const tried: Array<{ choice: Choice; why: string }> = []
    // An empty account or a rejected key fails every model behind the same endpoint.
    const dead = new Set<string>()
    const other = () => this.alternatives(choice).find((c) => (!onThisComputer(choice) || onThisComputer(c)) && rested(c) && !dead.has(account(c)) && ![choice, ...tried.map((t) => t.choice)].some((t) => modelKey(t) === modelKey(c)))
    let used = choice
    if (!rested(choice)) {
      dead.add(account(choice))
      const next = other()
      if (next) { tried.push({ choice, why: LIMIT_REACHED }); used = next }
    }
    for (let calls = 1; ; calls++) {
      let raw = '', shown = ''
      const result = await runEngine({
        ...input,
        ...this.engine(used),
        onChunk: onText && ((chunk) => {
          const text = liveText(used.engine, raw += chunk)
          if (text === shown) return
          const added = text.startsWith(shown) ? text.slice(shown.length) : text
          onText(shown = text, added)
        })
      }, this.creds)
      const text = result.text.trim() ? result.text : shown
      if (result.ok && text.trim()) return { ok: true, text, error: '', used, tried }
      const error = result.error ?? 'the model returned nothing', failure = classifyFailure(error)
      tried.push({ choice: used, why: failure.label })
      if (failure.kind === 'quota') this.spent.set(modelKey(used), Date.now())
      if (failure.kind === 'quota' || failure.kind === 'auth') dead.add(account(used))
      const next = calls < 3 && !input.signal?.aborted ? other() : undefined
      if (!next) return { ok: false, text: '', error, used, tried }
      used = next
    }
  }

  private secrets(): string[] {
    return this.creds.secretValues()
  }

  private systemPrompt(project: Project, extra?: string): string {
    const docs = this.memory.retrieve(project.id, `${project.name} ${project.description}`, 4)
    const block = docs.length ? `\n\nKnown project context:\n${this.memory.promptBlock(docs)}` : ''
    return `${extra ?? CHAT_SYSTEM}\n\nProject: ${project.name}\nWorkspace: ${project.path}${block}`
  }

  /**
   * One planning turn. Streams into the stored assistant row so the transcript
   * survives a restart even if the stream was cut short.
   */
  async sendChat(
    project: Project,
    text: string,
    choice: { engine: EngineKind; model: string; endpoint: string },
    images: string[] = [],
    replaceFrom?: string
  ): Promise<{ owner: ChatMessage; assistant: ChatMessage }> {
    const conversation = this.store.conversation(project.id)
    if (replaceFrom) this.store.rewindChat(project.id, conversation.id, replaceFrom)
    const owner = this.store.addChatMessage({
      projectId: project.id,
      conversationId: conversation.id,
      role: 'owner',
      content: text,
      model: '',
      status: 'done'
    })
    const assistant = this.store.addChatMessage({
      projectId: project.id,
      conversationId: conversation.id,
      role: 'assistant',
      content: '',
      model: choice.model || modelFor(choice.engine, choice.model),
      status: 'streaming'
    })
    this.store.touchConversation(conversation.id)
    this.notify()

    const history = this.store.chatMessages(project.id, 14, conversation.id)
    const transcript = history
      .filter((m) => m.id !== assistant.id && m.content.trim())
      .map((m) => `${m.role === 'owner' ? 'Owner' : 'You'}: ${m.content}`)
      .join('\n\n')
    // "@Session 2" pulls that session's recent transcript in, read-only, so sessions can consult each other.
    const sessions = this.store.conversations(project.id)
    const pulled = mentionedSessions(text, sessions.length).filter((n) => sessions[n - 1].id !== conversation.id).map((n) => {
      const lines = this.store.chatMessages(project.id, 30, sessions[n - 1].id).filter((m) => m.content.trim())
        .map((m) => `${m.role === 'owner' ? 'Owner' : 'Planner'}: ${m.content}`).join('\n\n').slice(-8000)
      return `--- Session ${n}${sessions[n - 1].title ? ` (${sessions[n - 1].title})` : ''}, read-only context ---\n${lines || '(this session is empty)'}`
    })
    const context = pulled.length ? `The owner referenced other planning sessions of this project. Use them to answer.\n\n${pulled.join('\n\n')}\n\n--- Current session ---\n` : ''

    // Steer the reply by what the owner is actually asking for (off when clarify is off).
    let protocol = ''
    if (this.store.settings().clarifyBrief) {
      const intent = await classifyIntent(async (input) => {
        const r = await runEngine({
          ...this.engine(choice),
          system: input.system,
          prompt: input.prompt,
          maxTokens: input.maxTokens,
          cwd: project.path,
          noShell: true,
          timeoutMs: 30_000
        }, this.creds)
        if (!r.ok && classifyFailure(r.error).kind === 'quota') this.spent.set(modelKey(choice), Date.now())
        return r.ok ? r.text : null
      }, text)
      protocol = protocolFor(intent, this.store.settings().autopilot !== false)
    }

    const { ok, text: answer, error, used, tried } = await this.ask(choice, {
      system: this.systemPrompt(project, protocol ? `${CHAT_SYSTEM}\n\n${protocol}` : undefined),
      prompt: `${context}${transcript}\n\nReply to the Owner's last message.`,
      images,
      cwd: project.path,
      noShell: true,
      maxTokens: 3000,
      timeoutMs: 6 * 60_000,
      stallMs: 120_000
    }, (text, chunk) => {
      this.store.updateChatMessage(assistant.id, { content: redact(text, this.secrets()) })
      this.emitChunk({ projectId: project.id, messageId: assistant.id, chunk })
    })
    // A CLI run with no model named has no model name: say which engine it was.
    const name = (c: { engine: EngineKind; model: string }) => modelFor(c.engine, c.model) || ENGINE_LABELS[c.engine]
    // A beginner does not know the engines, so Simple mode leaves this out.
    const note = tried.length && ok && !this.store.settings().simpleMode ? `_${name(used)} answered, because ${tried.map((t) => `${name(t.choice)} could not: ${t.why}`).join('; ')}._\n\n` : ''

    const final = redact(ok ? note + answer : `Conversation failed: ${error}`, this.secrets())
    this.store.updateChatMessage(assistant.id, {
      content: final,
      status: ok ? 'done' : 'error',
      model: modelFor(used.engine, used.model)
    })
    this.store.touchConversation(conversation.id)
    this.notify()
    return {
      owner,
      assistant: { ...assistant, content: final, status: ok ? 'done' : 'error' }
    }
  }

  /** Build the structured development prompt from the conversation so far. */
  async createPrompt(
    project: Project,
    choice: { engine: EngineKind; model: string; endpoint: string }
  ): Promise<PromptDoc> {
    const conversation = this.store.conversation(project.id)
    const transcript = this.store
      .chatMessages(project.id, 400, conversation.id)
      .filter((m) => m.content.trim())
      .map((m) => `${m.role === 'owner' ? 'Owner' : 'Planner'}: ${m.content}`)
      .join('\n\n')
    if (!transcript.trim()) throw new Error('Talk through the idea first: the prompt is built from the conversation.')

    const result = await this.ask(choice,
      {
        system: this.systemPrompt(project, PROMPT_SYSTEM),
        prompt: `Conversation so far:\n\n${transcript}\n\nWrite the development brief.`,
        cwd: project.path,
        maxTokens: 4000,
        timeoutMs: 8 * 60_000,
        stallMs: 150_000
      })
    if (!result.ok) throw new Error(`Prompt generation failed: ${result.error}`)
    const doc = this.store.addPrompt({
      projectId: project.id,
      conversationId: conversation.id,
      title: project.name,
      body: ensureSections(redact(result.text, this.secrets())),
      source: 'generated',
      parentId: null
    })
    this.notify()
    return doc
  }

  /** A new revision that references the original. The original row is untouched. */
  async enhancePrompt(
    project: Project,
    promptId: string,
    choice: { engine: EngineKind; model: string; endpoint: string }
  ): Promise<PromptDoc> {
    const base = this.store.prompt(promptId)
    if (!base) throw new Error('Prompt not found')
    const conversation = this.store.conversation(project.id)
    const notes = this.store
      .chatMessages(project.id)
      .slice(-10)
      .map((m) => `${m.role === 'owner' ? 'Owner' : 'Planner'}: ${m.content}`)
      .join('\n\n')

    const result = await this.ask(choice,
      {
        system: this.systemPrompt(project, ENHANCE_SYSTEM),
        prompt: `Brief to improve:\n\n${base.body}\n\nConversation context, for decisions the brief left loose:\n\n${notes}`,
        cwd: project.path,
        maxTokens: 4500,
        timeoutMs: 8 * 60_000,
        stallMs: 150_000
      })
    if (!result.ok) throw new Error(`Enhancement failed: ${result.error}`)
    const doc = this.store.addPrompt({
      projectId: project.id,
      conversationId: conversation.id,
      title: base.title,
      body: ensureSections(redact(result.text, this.secrets())),
      source: 'enhanced',
      parentId: base.id
    })
    this.notify()
    return doc
  }

  /** Manual edit is its own revision, so nothing is ever lost. */
  savePromptEdit(
    project: Project,
    input: { id: string; body: string; source: 'edited' | 'restored' }
  ): PromptDoc {
    const base = this.store.prompt(input.id)
    if (!base) throw new Error('Prompt not found')
    const doc = this.store.addPrompt({
      projectId: project.id,
      conversationId: base.conversationId,
      title: base.title,
      body: input.body,
      source: input.source,
      parentId: base.id
    })
    this.notify()
    return doc
  }

  // ------------------------------------------------------------------ models
  /**
   * Ask each reachable provider what it actually serves. Nothing is invented:
   * a provider that cannot be listed contributes no options, and a configured
   * model that is not listed is shown as unverified rather than as available.
   */
  async discoverModels(projectRoot: string): Promise<ModelOption[]> {
    const out: ModelOption[] = []
    const configs = this.store.providers()

    // Probe every provider in parallel so one slow endpoint cannot stall the whole
    // list (a stalled discovery left the picker empty on a multi-provider machine).
    const probes: Promise<ModelOption[]>[] = []
    for (const config of configs) {
      probes.push(this.listProviderModels(config))
    }
    for (const engine of ['cli-opencode', 'cli-claude', 'cli-codex', 'cli-gemini', 'cli-ollama'] as EngineKind[]) {
      probes.push(this.cliModels(engine, projectRoot))
    }
    for (const engine of LOCAL_API_ENGINES) {
      probes.push(this.httpModels(engine, engine, ENGINE_LABELS[engine], defaultEndpoint(engine), null))
    }
    for (const engine of KEYED_API_ENGINES) {
      const key = this.creds.get(engine)
      probes.push(
        this.httpModels(engine, engine, ENGINE_LABELS[engine], defaultEndpoint(engine), key).then((listed) =>
          key ? listed : listed.map((m) => ({ ...m, configured: false, note: 'Add an API key to use this model' }))
        )
      )
    }

    const settled = await Promise.allSettled(probes)
    for (const result of settled) {
      if (result.status === 'fulfilled') out.push(...result.value)
    }

    return dedupeModels(out)
  }

  /**
   * Probe a provider before saving it. Returns the models it actually listed,
   * so the UI can show a real catalogue instead of an invented one.
   */
  async testProviderConfig(input: {
    engine: EngineKind
    baseUrl: string
    apiKey?: string
    kind?: 'openai' | 'anthropic' | 'gemini'
  }): Promise<{ ok: boolean; detail: string; models: string[] }> {
    const key = input.apiKey?.trim() || (input.engine ? this.creds.get(input.engine) : null)
    const base = (input.baseUrl || defaultEndpoint(input.engine)).replace(/\/$/, '')
    if (!base) return { ok: false, detail: 'Enter a base URL', models: [] }

    const generic = await this.httpModels(
      'probe',
      input.engine,
      'probe',
      base,
      key,
      input.kind
        ? ({ engine: input.engine, kind: input.kind } as ProviderConfig)
        : undefined
    )
    if (generic.length) {
      return { ok: true, detail: `${generic.length} models served at ${base}`, models: generic.map((m) => m.model) }
    }

    // Listing can be closed while chat still works; prove reachability another way.
    try {
      if (input.kind === 'anthropic' || input.engine === 'api-anthropic') {
        if (!key) return { ok: false, detail: 'No API key provided', models: [] }
        const res = await fetch(`${base}/models`, {
          headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
          signal: AbortSignal.timeout(12_000)
        })
        return res.ok
          ? { ok: true, detail: 'Anthropic reachable, key accepted', models: [] }
          : { ok: false, detail: `HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`, models: [] }
      }
      const res = await fetch(`${base}/models`, {
        headers: key ? { authorization: `Bearer ${key}` } : {},
        signal: AbortSignal.timeout(12_000)
      })
      if (res.ok) return { ok: true, detail: `${base} reachable, no model list published`, models: [] }
      return { ok: false, detail: `HTTP ${res.status} from ${base}/models`, models: [] }
    } catch (error) {
      return { ok: false, detail: (error as Error).message, models: [] }
    }
  }

  private async listProviderModels(config: ProviderConfig): Promise<ModelOption[]> {
    const key = this.providerKey(config.id)
    return this.httpModels(config.id, config.engine, config.label, config.baseUrl, key, config)
  }

  private providerKey(providerId: string): string | null {
    return this.creds.getKey(`cred:provider:${providerId}`)
  }

  private async httpModels(
    providerId: string,
    engine: EngineKind,
    label: string,
    baseUrl: string,
    key: string | null,
    config?: ProviderConfig
  ): Promise<ModelOption[]> {
    const base = (baseUrl || defaultEndpoint(engine)).replace(/\/$/, '')
    if (!base) return []
    try {
      if (engine === 'api-gemini' || config?.kind === 'gemini') {
        const url = key ? `${base}/models?key=${key}` : `${base}/models`
        const res = await fetch(url, { signal: AbortSignal.timeout(12_000) })
        if (!res.ok) return []
        const body = (await res.json()) as { models?: Array<{ name?: string; displayName?: string }> }
        return (body.models ?? [])
          .map((m) => (m.name ?? '').replace(/^models\//, ''))
          .filter(Boolean)
          .map((model) => ({
            provider: providerId,
            providerLabel: label,
            model,
            free: null,
            configured: true
          }))
      }
      if (engine === 'api-anthropic' || config?.kind === 'anthropic') {
        if (!key) return []
        const res = await fetch(`${base}/models`, {
          headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
          signal: AbortSignal.timeout(12_000)
        })
        if (!res.ok) return []
        const body = (await res.json()) as { data?: Array<{ id?: string }> }
        return (body.data ?? []).map((m) => m.id ?? '').filter(Boolean).map((model) => ({
          provider: providerId,
          providerLabel: label,
          model,
          free: null,
          configured: true
        }))
      }
      const res = await fetch(`${base}/models`, {
        headers: key ? { authorization: `Bearer ${key}` } : {},
        signal: AbortSignal.timeout(12_000)
      })
      if (!res.ok) return []
      const body = (await res.json()) as {
        data?: Array<{ id?: string; pricing?: { prompt?: string | number; completion?: string | number } }>
        models?: Array<{ name?: string }>
      }
      const listed: string[] = body.data
        ? body.data.map((m) => m.id ?? '')
        : (body.models ?? []).map((m) => (m.name ?? '').replace(/^models\//, ''))
      return listed
        .filter(Boolean)
        .map((model) => ({
          provider: providerId,
          providerLabel: label,
          model,
          free: freeHint(model, config, engine),
          configured: true
        }))
    } catch {
      return []
    }
  }

  private async cliModels(engine: EngineKind, cwd: string): Promise<ModelOption[]> {
    const label = ENGINE_LABELS[engine]
    if (engine === 'cli-opencode') {
      const result = await runEngine(
        {
          engine: 'cli-custom',
          model: '',
          endpoint: 'opencode models',
          system: '',
          prompt: '',
          cwd,
          maxTokens: 8,
          timeoutMs: 30_000
        },
        this.creds
      )
      // cli-custom pipes the prompt unless the template names {prompt}; this call
      // exists only to shell out, so ignore its exit text and parse lines instead.
      return parseModelLines(result.text, engine, label)
    }
    if (engine === 'cli-ollama') {
      const result = await runEngine(
        {
          engine: 'cli-custom',
          model: '',
          endpoint: 'ollama list',
          system: '',
          prompt: '',
          cwd,
          maxTokens: 8,
          timeoutMs: 20_000
        },
        this.creds
      )
      const names = result.text
        .split(/\r?\n/)
        .slice(1)
        .map((line) => line.trim().split(/\s+/)[0] ?? '')
        .filter(Boolean)
      return Promise.all(names.map(async (model) => {
        const option: ModelOption = { provider: engine, providerLabel: label, model, free: true, configured: true }
        // /api/show reports what the model really is; the name alone guesses wrong about local models.
        const details = await ollamaShow(model)
        if (details?.paramsB != null) option.paramsB = details.paramsB
        if (details?.contextLength != null) option.contextLength = details.contextLength
        return option
      }))
    }
    // Presence on PATH without a listing command: offer the adapter, not fake models.
    const probe = await testEngine(engine, '', '', this.creds)
    if (!probe.ok) return []
    return [
      {
        provider: engine,
        providerLabel: label,
        model: '',
        // These CLIs bill through their own sign-in.
        free: null,
        configured: true,
        note: 'CLI default model'
      }
    ]
  }
}

/** Ask Ollama what a listed model really is (parameter size, context length); null when it will not say. */
export async function ollamaShow(model: string): Promise<{ paramsB?: number; contextLength?: number } | null> {
  try {
    const base = defaultEndpoint('api-ollama').replace(/\/v1\/?$/, '').replace(/\/$/, '')
    const res = await fetch(`${base}/api/show`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model }),
      signal: AbortSignal.timeout(5_000)
    })
    if (!res.ok) return null
    const body = (await res.json()) as { details?: { parameter_size?: string }; context_length?: number; model_info?: Record<string, unknown> }
    const size = Number.parseFloat(body.details?.parameter_size ?? '')
    const context = body.context_length ?? Number(Object.entries(body.model_info ?? {}).find(([k, v]) => k.endsWith('.context_length') && typeof v === 'number')?.[1])
    return {
      paramsB: Number.isFinite(size) ? size : undefined,
      contextLength: Number.isFinite(context) ? context : undefined
    }
  } catch { return null }
}

function parseModelLines(raw: string, engine: EngineKind, label: string): ModelOption[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && /^[\w.-]+\/[\w./-]+$/.test(line))
    .map((model) => ({
      provider: engine,
      providerLabel: label,
      model,
      free: freeHint(model, undefined, engine),
      configured: true
    }))
}

/** Providers whose every model is on a free tier (rate-limited, no per-token bill). */
export const FREE_TIER_ENGINES: ReadonlySet<EngineKind> = new Set(['api-groq', 'api-nvidia'])

export function freeHint(model: string, config?: ProviderConfig, engine?: EngineKind): boolean | null {
  if (/free/i.test(model) || model === 'opencode/big-pickle') return true
  if (FREE_TIER_ENGINES.has(config?.engine ?? engine!)) return true
  // OpenRouter publishes a :free suffix; anything else is unknown, not "paid".
  if ((config?.engine ?? engine) === 'api-openrouter') return model.endsWith(':free')
  return null
}

function dedupeModels(list: ModelOption[]): ModelOption[] {
  const seen = new Set<string>()
  const out: ModelOption[] = []
  for (const item of list) {
    const key = `${item.provider}::${item.model}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out.sort((a, b) => a.providerLabel.localeCompare(b.providerLabel) || a.model.localeCompare(b.model))
}
