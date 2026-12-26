import { useEffect, useRef, useState, type ReactNode } from 'react'
import { guard, useStore } from '../store'
import { RichText } from './RichText'
import { plannerModel } from './ModelPicker'
import { Preview } from './Preview'
import { PutOnline } from './PutOnline'
import { PanelEdge } from './Resize'
import { ForecastLine, Modal, useAutoGrow, useCostForecast } from '../shell'
import { HostingTab } from '../panels/SettingsPanel'
import { SetupGuide } from './SetupGuide'
import { useAttachments } from './Attachments'
import { useClarify } from './Clarify'
import { useAutopilot } from './useAutopilot'
import { AutopilotStatus } from './AutopilotStatus'
import AILoadingState from './kokonutui/ai-loading'
import type { AgentStep } from './kokonutui/ai-loading'
import AIToolApproval from './kokonutui/ai-tool-approval'
import type { ToolCall } from './kokonutui/ai-tool-approval'
import { IconCheck, IconSend, IconSpark } from '../icons'
import { STACK_PRESETS, normalizeStack, stackToAnswer, type StackPick } from '../../../shared/stacks'
import { plainFailure } from '../../../shared/failover'
import { FRONTIER_CLI } from '../../../shared/team'
import type { ChatMessage, Clarification, EngineKind, Message, PrepState, Project, PromptDoc, RunEvent, Task } from '../../../shared/types'
import { PrepareCard } from './PrepareCard'

/**
 * Simple mode: a chat-first surface for non-technical owners. It drives the
 * SAME orchestrator as the developer IDE (chatSend → promptCreate → assignPrompt
 * → tasks), just presented in plain language, and never forks the pipeline.
 */
type SimplePhase = 'chat' | 'plan' | 'building' | 'done'

/** Which step of the chat → plan → build → done flow the project is in. Pure, for testing. */
export function simplePhase(args: { tasks: Task[]; prompts: PromptDoc[]; running: boolean }): SimplePhase {
  const { tasks, prompts, running } = args
  if (tasks.length) return !running && tasks.every((t) => t.status === 'done') ? 'done' : 'building'
  return prompts.length ? 'plan' : 'chat'
}

/** Ideas to tap, so nobody starts from an empty box. The text goes into the box, where it can be changed. */
const STARTERS = [
  { label: 'Gym', idea: 'A website for my gym with class times, prices and a way to join' },
  { label: 'Shop', idea: 'An online shop where people can see my products and order' },
  { label: 'School', idea: 'A website for my school with notices, admissions and contact details' },
  { label: 'Restaurant', idea: 'A website for my restaurant with the menu and table booking' },
  { label: 'Something else', idea: '' }
]

/** A short project name out of the first message: "can u make website for my gym" becomes "Website for my gym", and "its called iron house" wins over that. */
export function projectName(idea: string): string {
  const own = /\b(?:called|named|name is)\s+["“']?(\p{L}[^,.!?\n"”]*?)["']?(?=\s+(?:in|at|for|with|and|which|that|where|near|on|from|it)\b|[,.!?\n"”]|$)/iu.exec(idea)?.[1].trim()
  if (own) return own.split(/\s+/).slice(0, 5).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ').slice(0, 50)
  const words = idea.trim().split(/\n|[.!?]\s/)[0]
    .replace(/^(?:(?:hi|hey|hello|please|pls|plz|can|could|you|u|i|we|want|need|to|build|make|create|design|me|us|a|an)\b[\s,]*)+/i, '')
    .split(/\s+/).filter(Boolean).slice(0, 5).join(' ').replace(/[^\p{L}\p{N}]+$/u, '').slice(0, 50)
  return words ? words[0].toUpperCase() + words.slice(1) : 'My project'
}

/** What the owner will get, out of the brief: its Objective and Features, which are written in plain words. */
export function plainSummary(brief: string): { goal: string; features: string[] } {
  const section = (name: string) => new RegExp(`^##\\s+${name}\\s*\\n([\\s\\S]*?)(?=^##\\s|$(?![\\s\\S]))`, 'im').exec(brief)?.[1].trim() ?? ''
  const plain = (text: string) => text.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim()
  return {
    goal: plain(section('Objective').split(/\n\s*\n/)[0]),
    features: section('Features').split('\n').filter((l) => /^(?:[-*]|\d+[.)])\s+/.test(l)).map((l) => plain(l.replace(/^(?:[-*]|\d+[.)])\s+/, ''))).slice(0, 8)
  }
}

/** The steps of the latest plan, plus older ones still open: a small change does not show up as "2 of 4". */
export function currentSteps(tasks: Task[], plannedAt: number): Task[] {
  const now = tasks.filter((t) => t.createdAt >= plannedAt || t.status !== 'done')
  return now.length ? now : tasks
}

/** What only the owner can supply, out of the last finish report: made-up contact details must not go online unseen. */
export function leftForOwner(messages: Message[]): string[] {
  const report = messages.filter((m) => m.recipient === 'owner' && m.type === 'note' && /^Run (complete|finished|stopped|paused)/.test(m.content))
    .sort((a, b) => a.createdAt - b.createdAt).at(-1)?.content ?? ''
  const list = /^Needs you before it fully works:\n((?:- .*(?:\n|$))+)/m.exec(report)?.[1] ?? ''
  return list.split('\n').filter(Boolean).map((l) => l.slice(2).replace(/\*\*|`/g, '').trim())
}

/** Whether the run is only waiting for a model with allowance left: said within the last half hour, and nothing is working. */
export function waitingForAi(tasks: Task[], events: RunEvent[], now = Date.now()): boolean {
  return !tasks.some((t) => t.status === 'running') && events.some((e) => e.type === 'note' && now - e.createdAt < 35 * 60_000 && /waits: every model that may do it has used up its allowance/.test(e.message))
}

const PLAN_NAMES: Partial<Record<EngineKind, string>> = { 'cli-codex': 'Codex', 'cli-claude': 'Claude', 'cli-gemini': 'Gemini' }

export function SimpleMode() {
  const snapshot = useStore((s) => s.snapshot)!
  const project = snapshot.projects.find((p) => p.id === snapshot.activeProjectId) ?? null
  const settings = snapshot.settings
  const [home, setHome] = useState(false)
  const [setupLater, setSetupLater] = useState(false)
  const [setup, setSetup] = useState(false)
  const [accounts, setAccounts] = useState(false)
  const [technical, setTechnical] = useState(false)
  const [busy, setBusy] = useState(false)

  const planner = plannerModel(settings)
  const configured = snapshot.providers.filter((p) => p.available).length
  const phase = simplePhase({ tasks: snapshot.tasks, prompts: snapshot.prompts, running: snapshot.running })
  const plan = snapshot.prompts.length ? snapshot.prompts[snapshot.prompts.length - 1] : null

  const toDeveloper = () => void guard(() => window.ventriee.saveSettings({ simpleMode: false }))

  const createPlan = async () => {
    if (!project || busy) return
    setBusy(true)
    await guard(() => window.ventriee.promptCreate({ projectId: project.id, ...planner }), 'Plan ready to review')
    setBusy(false)
  }

  const clarify = useClarify(project?.id)
  const auto = useAutopilot(project?.id)
  const [stack, setStack] = useState<StackPick>(STACK_PRESETS[0].pick)
  const [prep, setPrep] = useState<PrepState | null>(null)
  const idea = snapshot.chat.filter((m) => m.role === 'owner').map((m) => m.content).join('\n')
  // With a prepared project the stack must be approved first; without one (analysis failed) the preset picker stays.
  const needsApproval = technical && Boolean(prep && !prep.approvedAt)

  // R11: show the cost of the team that will do this work, before the owner
  // presses build. The orchestrator re-forecasts at dispatch, so this is a preview.
  const roles = snapshot.agents.filter((a) => a.enabled && a.role !== 'orchestrator').map((a) => a.role)
  const forecast = useCostForecast(plan ? project?.id : undefined, roles)

  const build = () => {
    if (!project || !plan || busy || snapshot.running || clarify.checking || forecast?.refusal || needsApproval) return
    // The stack rides with the clarifications so the planner sees it as part of the brief.
    const clarifications: Clarification[] = [{
      question: 'Which technology stack should this use?',
      answer: prep?.approvedAt ? `Approved architecture (docs/ventriee/architecture.md): ${prep.recommendation.summary}`
        : technical ? stackToAnswer(stack) : 'You decide. Pick the simplest stack with a free plan that does everything in the brief.'
    }]
    void clarify.ask(plan.body, async (fromClarify) => {
      setBusy(true)
      const result = await guard(
        () => window.ventriee.assignPrompt({ projectId: project.id, promptId: plan.id, mode: 'orchestrator', clarifications: [...clarifications, ...fromClarify] }),
        'Building started'
      )
      setBusy(false)
      if (result) useStore.getState().notify(`On it: ${result.taskCount || 'the'} ${result.taskCount === 1 ? 'step' : 'steps'} planned.`)
    })
  }

  const ready = configured > 0
  const atHome = home || !project
  const guiding = setup || (!settings.onboardingSeen && !setupLater)
  const closeSetup = () => { setSetup(false); setSetupLater(true) }
  const status = !ready ? 'Setup not finished' : snapshot.running || auto.busy ? 'Working' : 'Ready'

  /** At home every idea gets a project and a folder of its own; in a project the message goes to that project. */
  const send = async (text: string, images: string[]): Promise<boolean> => {
    let target: Project | null = project
    if (atHome) {
      target = await guard(() => window.ventriee.createProject({ name: projectName(text), path: '', description: text.slice(0, 2000) }))
      if (!target) return false
      setHome(false)
      setPrep(null); setTechnical(false)
    }
    const projectId = target!.id
    const sent = await guard(() => window.ventriee.chatSend({ projectId, text, images, ...planner }))
    if (!sent) return false
    // Not awaited: the box is free again while the plan is written, which can take minutes.
    if (settings.autopilot !== false) void auto.run(text, planner, { projectId })
    return true
  }

  const builtFrom = Math.max(0, ...snapshot.tasks.map((t) => t.createdAt))
  const autopilotStatus = auto.busy ? (
    <div className="simple-plan-head" role="status"><span className="spinner" aria-hidden="true" /> Planning your project. This can take a few minutes.</div>
  ) : auto.view ? (
    <AutopilotStatus view={auto.view} onAnswer={(a) => auto.answer(a, planner)} onDismiss={auto.clear} onRetry={() => auto.retry(planner)} onBuild={() => auto.build(planner)} />
  ) : null
  const composer = (placeholder: string) => (
    <Composer key={atHome ? 'home' : project!.id} placeholder={placeholder} projectId={atHome ? undefined : project?.id} busy={busy || auto.busy} send={send}
      onPlan={!atHome && settings.autopilot === false && phase !== 'done' ? createPlan : null}
      canPlan={snapshot.chat.some((m) => m.role === 'owner' && m.content.trim())} hasPlan={Boolean(plan)}
      onSetup={ready ? null : () => setSetup(true)} />
  )

  return (
    <div className="simple">
      <header className="simple-top">
        <div className="simple-brand">
          <IconSpark width={16} height={16} />
          <div>
            <div className="simple-title">Ventriee</div>
            <div className="simple-sub">{atHome ? 'Tell me your idea and I build it' : project!.name}</div>
          </div>
        </div>
        <div className="simple-top-right">
          <span className="health">
            <span className={`health-dot${snapshot.running || auto.busy ? ' on' : ready ? '' : ' warn'}`} />
            <span className="health-label">{status}</span>
          </span>
          {atHome ? null : <button className="btn" onClick={() => setHome(true)}>New idea</button>}
          <button className="btn" onClick={toDeveloper} title="Open the full developer workspace">Developer view</button>
        </div>
      </header>

      {atHome ? (
        <div className="simple-stage">
          <Home projects={snapshot.projects} onOpen={(id) => void guard(() => window.ventriee.selectProject(id)).then((ok) => { if (ok !== null) setHome(false) })} />
          {composer('For example: a website for my gym')}
        </div>
      ) : phase === 'building' || phase === 'done' ? (
        <BuildView projectId={project!.id} tasks={currentSteps(snapshot.tasks, plan?.createdAt ?? 0)} events={snapshot.events} running={snapshot.running} done={phase === 'done'} brief={plan?.body ?? ''}
          onNewIdea={() => setHome(true)} onConnect={() => setAccounts(true)}>
          {phase === 'done' || !snapshot.running ? <>
            {/* Only what was said since this build was planned: the summary above covers the rest. */}
            <ChatThread chat={snapshot.chat.filter((m) => m.createdAt > builtFrom)} />
            {auto.busy || auto.view?.reason !== 'done' ? autopilotStatus : null}
            {composer('Ask for a change, for example: make the buttons green')}
          </> : null}
        </BuildView>
      ) : (
        <div className="simple-stage">
          <ChatThread chat={snapshot.chat} />
          {autopilotStatus}
          {plan && !auto.busy ? (
            <section className="simple-plan">
              <Summary brief={plan.body} />
              {technical ? <>
                <div className="simple-plan-body"><RichText text={plan.body} /></div>
                <PrepareCard projectId={project!.id} idea={idea || plan.body} onState={setPrep} />
                {prep ? null : <StackPicker pick={stack} onChange={setStack} />}
              </> : null}
              <button type="button" className="link faint text-sm" aria-expanded={technical} onClick={() => setTechnical(!technical)}>{technical ? 'Let Ventriee choose the technology' : 'See the full plan and choose the technology'}</button>
              <ForecastLine forecast={forecast} />
              {clarify.pending ? null : <div className="simple-plan-actions">
                <button className="btn primary lg" onClick={build} disabled={busy || snapshot.running || clarify.checking || Boolean(forecast?.refusal) || needsApproval} title={needsApproval ? 'Approve the architecture first' : undefined}>{busy || snapshot.running ? 'Starting…' : clarify.checking ? 'Checking…' : forecast?.refusal ? 'Over budget' : 'Build it'}</button>
                <span className="faint text-sm">Not quite right? Say what to change below.</span>
              </div>}
            </section>
          ) : null}
          {clarify.panel}
          {composer('Tell me more, or ask for a change')}
        </div>
      )}

      {guiding ? <SetupGuide simple onDone={() => { void guard(() => window.ventriee.saveSettings({ onboardingSeen: true })); closeSetup() }} onLater={closeSetup} /> : null}
      {accounts ? <Modal title="Put it online" subtitle="Connect the account your website will live in." onClose={() => setAccounts(false)} narrow><HostingTab /></Modal> : null}
    </div>
  )
}

function Summary({ brief, title = "Here's what you'll get" }: { brief: string; title?: string }) {
  const { goal, features } = plainSummary(brief)
  return <>
    <div className="simple-plan-head"><IconCheck width={14} height={14} /> {title}</div>
    {goal ? <p className="lh-relaxed">{goal}</p> : null}
    {features.length ? <ul className="simple-features">{features.map((f) => <li key={f}>{f}</li>)}</ul> : null}
    {goal || features.length ? null : <p className="dim">The plan is ready.</p>}
  </>
}

function Home({ projects, onOpen }: { projects: Project[]; onOpen: (id: string) => void }) {
  const setDraft = useStore((s) => s.setChatDraft)
  return (
    <div className="simple-welcome">
      <h1>What would you like to build?</h1>
      <p className="dim">Say it in your own words, in any language. Spelling does not matter. I may ask up to three quick questions, then I build it.</p>
      <div className="simple-pick" role="group" aria-label="Ideas to start from">
        {STARTERS.map((s) => <button key={s.label} className="btn lg" onClick={() => { setDraft(s.idea); document.getElementById('owner-input')?.focus() }}>{s.label}</button>)}
      </div>
      {projects.length ? <>
        <div className="faint text-sm">Or go on with</div>
        <div className="simple-pick">{projects.slice(0, 6).map((p) => <button key={p.id} className="btn" onClick={() => onOpen(p.id)}>{p.name}</button>)}</div>
      </> : null}
    </div>
  )
}

function ChatThread({ chat }: { chat: ChatMessage[] }) {
  const stream = useStore((s) => s.chatStream)
  const end = useRef<HTMLDivElement>(null)
  const last = chat[chat.length - 1]
  const live = last ? stream[last.id] ?? '' : ''
  useEffect(() => { if (chat.length) end.current?.scrollIntoView({ block: 'end' }) }, [chat.length, live.length])

  return (
    <div className="simple-chat">
      {chat.map((m) => {
        const text = m.status === 'streaming' ? stream[m.id] ?? '' : m.content
        return (
          <article key={m.id} className={`msg ${m.role}`}>
            <div className="msg-head"><span className="msg-who">{m.role === 'owner' ? 'You' : 'Ventriee'}</span></div>
            {text && m.status !== 'error' ? <div className="msg-body"><RichText text={text} /></div>
              : m.status === 'streaming' ? <div className="msg-body typing"><span /><span /><span /></div>
              : <div className="msg-body error-text">{plainFailure(m.content.replace(/^Conversation failed: /, ''))}</div>}
          </article>
        )
      })}
      <div ref={end} />
    </div>
  )
}

function Composer({ projectId, placeholder, busy, send, onPlan, canPlan, hasPlan, onSetup }: {
  projectId: string | undefined; placeholder: string; busy: boolean; send: (text: string, images: string[]) => Promise<boolean>
  /** Only without autopilot, which plans by itself. */
  onPlan: (() => void) | null; canPlan: boolean; hasPlan: boolean
  onSetup: (() => void) | null
}) {
  const draft = useStore((s) => s.chatDraft)
  const setDraft = useStore((s) => s.setChatDraft)
  const [sending, setSending] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const attach = useAttachments(projectId, (text) => setDraft(draft ? `${draft}\n\n${text}` : text))

  useAutoGrow(ref, draft, 180)

  const submit = async () => {
    const text = draft.trim()
    if (!text || sending || busy) return
    if (onSetup) return onSetup()
    setSending(true)
    setDraft('')
    if (await send(text, attach.paths)) attach.clear()
    else if (!useStore.getState().chatDraft) setDraft(text)
    setSending(false)
  }

  return (
    <div className="simple-composer">
      <div className="chat-box">
        <textarea
          id="owner-input"
          ref={ref}
          value={draft}
          rows={1}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit() } }}
          aria-label="Your message"
          {...attach.handlers}
        />
        {attach.strip}
        <div className="chat-box-foot">
          {onSetup ? <button className="link text-sm" onClick={onSetup}>Finish setting up first. It takes a few minutes.</button>
            : <span className="chat-hint"><span className="kbd">Enter</span> send</span>}
          <div className="ml-auto flex gap-8">
            {projectId ? attach.button : null}
            {onPlan ? <button className="btn" onClick={onPlan} disabled={!canPlan || busy} title="Turn this conversation into a plan to approve">
              <IconSpark width={12} height={12} /> {busy ? 'Thinking…' : hasPlan ? 'Update the plan' : 'Create the plan'}
            </button> : null}
            <button className="btn primary" data-fx="send" onClick={() => void submit()} disabled={!draft.trim() || sending || busy}>
              <IconSend width={12} height={12} /> {sending ? 'Sending…' : 'Send'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function BuildView({ projectId, tasks, events, running, done, brief, onNewIdea, onConnect, children }: {
  projectId: string; tasks: Task[]; events: RunEvent[]; running: boolean; done: boolean; brief: string
  onNewIdea: () => void; onConnect: () => void; children: ReactNode
}) {
  const total = tasks.length
  const doneCount = tasks.filter((t) => t.status === 'done').length
  const failed = tasks.filter((t) => t.status === 'failed' || t.status === 'rework')
  const approvals = tasks.filter((t) => t.status === 'approval')
  const current = tasks.find((t) => t.status === 'running') ?? null
  const finishedWithIssues = done === false && !running && failed.length > 0
  const waiting = running && waitingForAi(tasks, events)
  const planOk = useStore((s) => s.snapshot!.settings.planWhenFreeOut)
  const plans = useStore((s) => FRONTIER_CLI.filter((e) => s.snapshot!.providers.some((p) => p.engine === e && p.available)).map((e) => PLAN_NAMES[e]).join(' or '))
  const ownPlan = plans.includes(' or ') ? 'own AI plan' : `${plans} plan`
  // An empty preview panel only raises questions, so it appears with the first thing to look at.
  const hasPreview = useStore((s) => { const p = s.snapshot!.preview; return p.kind !== 'unknown' || Boolean(p.url || p.artifactUrl) })

  const messages = useStore((s) => s.snapshot!.messages)
  const needs = done ? leftForOwner(messages) : []

  const steps: AgentStep[] = tasks.map((t) => ({
    id: t.id,
    label: t.title,
    status: t.status === 'done' ? 'done' : t.status === 'failed' || (t.status === 'rework' && !running) ? 'error' : t.status === 'running' ? 'running' : 'pending'
  }))
  const approvalCalls: ToolCall[] = approvals.map((t) => ({
    id: t.id,
    tool: 'approval',
    title: t.title,
    input: t.review ?? t.title,
    state: 'approval-requested'
  }))

  return (
    <div className="simple-stage build">
      <section className="simple-progress">
        <div className="simple-progress-head">
          {done ? <h1>All done</h1>
            : finishedWithIssues ? <h1>Some steps did not finish</h1>
            : <h1>{waiting ? 'Waiting for the free AI' : running ? 'Building your project…' : 'The build is paused'}</h1>}
          {waiting ? <p className="dim" role="status">The free AI has reached its limit for now. Nothing is lost. I try again by myself about every 30 minutes, so leave Ventriee open.</p>
            : finishedWithIssues ? <p className="dim">What is done is safe. Press the button below and I try the rest again.</p> : null}
          {waiting && plans && !planOk ? <div className="simple-progress-actions">
            <button className="btn primary" onClick={() => void guard(() => window.ventriee.saveSettings({ planWhenFreeOut: true }), `Going on with your ${ownPlan}`)}>Go on now with my {ownPlan}</button>
            <p className="dim">It uses some of what your {plans} plan includes, now and whenever the free AI runs out. You can turn it off in Settings.</p>
          </div> : null}
          <div className="simple-counts">
            <span className="ok">{doneCount} of {total} steps done</span>
            {(running && !waiting) || current ? <span className="accent">{current ? current.title : 'working'}</span> : null}
            {failed.length && !running ? <span className="warn">{failed.length} not finished</span> : null}
          </div>
          <div className="simple-bar" role="progressbar" aria-valuenow={doneCount} aria-valuemax={total} aria-label="Build progress">
            <span style={{ transform: `scaleX(${total ? doneCount / total : 0})` }} />
          </div>
        </div>

        {needs.length ? <section className="simple-plan">
          <h2 className="simple-plan-head">Before you share it</h2>
          <p>Some details on it are only samples, or need something from you. Type the real ones in the box below and I put them in.</p>
          <ul className="simple-features">{needs.map((need) => <li key={need}>{need}</li>)}</ul>
        </section> : null}

        {brief ? <section className="simple-plan"><Summary brief={brief} title={done ? 'What you asked for' : undefined} /></section> : null}

        {approvalCalls.length ? (
          <div className="simple-approvals">
            <div className="section-label">Waiting for your OK</div>
            <AIToolApproval
              calls={approvalCalls}
              onRespond={(id: string, approved: boolean) => { if (approved) void guard(() => window.ventriee.approveTask(id), 'Approved') }}
            />
          </div>
        ) : null}

        {tasks.length ? <AILoadingState steps={steps} /> : null}

        {(done || finishedWithIssues) ? (
          <div className="simple-progress-actions">
            {done ? <PutOnline projectId={projectId} onConnect={onConnect} /> : null}
            {finishedWithIssues ? <button className="btn primary" onClick={() => void guard(() => window.ventriee.resumeRun(useStore.getState().snapshot!.activeProjectId!), 'Resumed')}>Try the rest again</button> : null}
            <button className="btn" onClick={onNewIdea}>Build something else</button>
          </div>
        ) : null}
        {children}
      </section>

      {hasPreview ? <aside className="simple-preview"><PanelEdge id="simple-preview" panel=".simple-preview" cssVar="--simple-preview-w" label="Resize the preview" min={280} max={900} edge="left" /><Preview publish={false} /></aside> : null}
    </div>
  )
}

/** Technology-stack picker (W47): presets first, every field stays editable. */
function StackPicker({ pick, onChange }: { pick: StackPick; onChange: (next: StackPick) => void }) {
  const [open, setOpen] = useState(false)
  const activeId = STACK_PRESETS.find((p) => JSON.stringify(normalizeStack(p.pick)) === JSON.stringify(normalizeStack(pick)))?.id
  const set = (field: keyof StackPick) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...pick, [field]: e.target.value })

  return (
    <section className="simple-stack" aria-label="Technology stack">
      <div className="simple-plan-head"><IconSpark width={14} height={14} /> Build it with</div>
      <div className="simple-stack-presets">
        {STACK_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`btn${activeId === p.id ? ' primary' : ''}`}
            onClick={() => onChange(p.pick)}
            title={p.hint}
          >
            {p.label}
          </button>
        ))}
      </div>
      <button type="button" className="link faint text-sm" onClick={() => setOpen(!open)}>
        {open ? 'Hide details' : 'Adjust the details'}
      </button>
      {open ? (
        <div className="simple-stack-fields">
          {(['frontend', 'backend', 'database', 'styling', 'tests'] as const).map((field) => (
            <div key={field} className="field">
              <label className="field-label" htmlFor={`stack-${field}`}>{field}</label>
              <input id={`stack-${field}`} className="input" value={pick[field]} onChange={set(field)} maxLength={120} />
            </div>
          ))}
        </div>
      ) : null}
      <p className="faint text-sm">Nothing is built until you press “Build it”.</p>
    </section>
  )
}
