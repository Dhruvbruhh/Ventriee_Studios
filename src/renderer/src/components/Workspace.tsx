import { onStaff } from '../../../shared/types'
import { useEffect, useRef, useState } from 'react'
import { guard, useStore } from '../store'
import { IconCheck, IconEdit, IconFlow, IconPlus, IconRefresh, IconSend, IconSpark, IconTrash } from '../icons'
import { ModelPicker, plannerModel, resolveModel, type ResolvedModel } from './ModelPicker'
import { AddProviderDialog } from './AddProviderDialog'
import { BuildPanel } from './BuildPanel'
import { RichText } from './RichText'
import { Preview } from './Preview'
import { PanelEdge } from './Resize'
import './studio.css'
import { useAttachments } from './Attachments'
import { AIAutocomplete } from './kokonutui/ai-autocomplete'
import { FileText, LoaderCircle } from 'lucide-react'
import AITextLoading from './kokonutui/ai-text-loading'
import { useAutopilot } from './useAutopilot'
import { AutopilotStatus } from './AutopilotStatus'
import type { ChatMessage, ChatTemplate } from '../../../shared/types'

/** Six stages, in order. Two of them leave this screen; the rest happen here. */
type Stage = 1 | 2 | 3 | 4 | 5 | 6

export function Workspace() {
  const snapshot = useStore((s) => s.snapshot)!
  const project = snapshot.projects.find((p) => p.id === snapshot.activeProjectId) ?? null
  const settings = snapshot.settings
  const chat = snapshot.chat
  const prompts = snapshot.prompts
  const chatStream = useStore((s) => s.chatStream)
  const [adding, setAdding] = useState(false)
  const [sending, setSending] = useState(false)
  const [creating, setCreating] = useState(false)
  // Owner message being edited: sending replaces it and every turn after it.
  const [editingId, setEditingId] = useState<string | null>(null)
  const auto = useAutopilot(project?.id)
  const autopilot = settings.autopilot !== false

  const active = prompts.length ? prompts[prompts.length - 1] : null

  const planner = plannerModel(settings)

  const stage: Stage = snapshot.tasks.length
    ? snapshot.tasks.some((t) => t.status === 'done')
      ? 6
      : 5
    : active
      ? active.source === 'enhanced'
        ? 4
        : 3
      : chat.some((m) => m.role === 'owner')
        ? 2
        : 1

  const savePlanner = (pick: ResolvedModel) => {
    void guard(() =>
      window.ventriee.saveSettings({
        plannerEngine: pick.engine,
        plannerModel: pick.model,
        plannerEndpoint: pick.endpoint
      })
    )
  }

  const send = async (text: string, images: string[] = [], replaceFrom = editingId ?? undefined) => {
    if (!project || !text.trim() || sending) return
    setSending(true)
    const sent = text.trim()
    // Clear the box at once so the owner sees the message went; a failed send puts it back.
    const fromBox = replaceFrom === (editingId ?? undefined)
    if (fromBox) useStore.getState().setChatDraft('')
    const result = await guard(() =>
      window.ventriee.chatSend({
        projectId: project.id,
        text: sent,
        images,
        engine: planner.engine,
        model: planner.model,
        endpoint: planner.endpoint,
        replaceFrom
      })
    )
    if (!result) {
      if (fromBox && !useStore.getState().chatDraft) useStore.getState().setChatDraft(text)
      setSending(false)
      return
    }
    if (fromBox) setEditingId(null)
    // A regenerated turn is a correction, not a new build, so it never starts a run.
    if (!replaceFrom && settings.autopilot !== false) await auto.run(sent, planner)
    setSending(false)
  }

  const startEdit = (m: ChatMessage) => {
    setEditingId(m.id)
    useStore.getState().setChatDraft(m.content)
    document.getElementById('owner-input')?.querySelector('textarea')?.focus()
  }
  const cancelEdit = () => {
    setEditingId(null)
    useStore.getState().setChatDraft('')
  }
  // Regenerate resends the owner turn before the last reply, replacing that reply.
  const lastOwner = [...chat].reverse().find((m) => m.role === 'owner')
  const regenerate = () => { if (lastOwner) void send(lastOwner.content, [], lastOwner.id) }

  const branch = async (m: ChatMessage) => {
    if (!project) return
    const branched = await guard(() => window.ventriee.chatBranch(project.id, m.id))
    if (branched) useStore.getState().notify('Branched into a new session')
  }

  const createPrompt = async () => {
    if (!project || creating) return
    setCreating(true)
    await guard(
      () =>
        window.ventriee.promptCreate({
          projectId: project.id,
          engine: planner.engine,
          model: planner.model,
          endpoint: planner.endpoint
        }),
      'Prompt generated'
    )
    setCreating(false)
  }

  if (!project) {
    return (
      <div className="studio">
        <div className="plan-empty">
          <h2>No project open</h2>
          <p className="dim">Create or pick a project, then describe what you want to build.</p>
        </div>
      </div>
    )
  }

  const linkedClient = project.clientId ? (snapshot.clients ?? []).find((c) => c.id === project.clientId) : null
  const teamAgents = snapshot.agents.filter((a) => a.projectId === project.id && onStaff(a))
  const sessions = snapshot.sessionIndex.filter((s) => s.projectId === project.id)
  const currentSessionId = snapshot.conversation?.id
  const agentDot = (status: string) => (status === 'working' ? 'work' : status === 'waiting' ? 'wait' : 'idle')

  return (
    <div className={`studio${autopilot ? ' solo' : ''}`}>
      <aside className="studio-team">
        <div className="studio-col">
          <div className="studio-heading-row">
            <h3 className="studio-heading">Sessions</h3>
            <button className="icon-btn sm" onClick={() => void guard(() => window.ventriee.chatSessionNew(project.id))} title="New session" aria-label="New session"><IconPlus width={12} height={12} /></button>
          </div>
          {sessions.length ? (
            <div className="sess-list">
              {sessions.map((s, i) => (
                <button
                  key={s.id}
                  className={`sess-row${s.id === currentSessionId ? ' on' : ''}`}
                  onClick={() => void guard(() => window.ventriee.chatSessionSelect(project.id, s.id))}
                >
                  {s.title || `Session ${i + 1}`}
                </button>
              ))}
            </div>
          ) : <p className="col-empty">No sessions yet. Start one to begin.</p>}
        </div>
        <div className="studio-col">
          <h3 className="studio-heading">Team</h3>
          {teamAgents.length ? (
            <div className="team-list">
              {teamAgents.map((a) => (
                <div key={a.id} className="team-row">
                  <span className={`team-dot ${agentDot(a.status)}`} aria-hidden />
                  <div className="team-meta">
                    <span className="team-name">{a.name}</span>
                    <span className="team-role">{a.role}</span>
                    {a.status === 'working' ? (() => { const t = snapshot.tasks.find((x) => x.agentId === a.id && x.status === 'running'); return t ? <span className="team-task">{t.title}</span> : null })() : null}
                  </div>
                </div>
              ))}
            </div>
          ) : <p className="col-empty">No agents on this project yet.</p>}
        </div>
      </aside>
      <PanelEdge id="chat-team" panel=".studio-team" cssVar="--chat-team-w" label="Resize the session list" min={160} max={420} edge="right" />

      <div className="studio-center">
        <div className="plan-main">
          <StageStrip
            stage={stage}
            autopilot={settings.autopilot !== false}
            onGoOffice={() => useStore.getState().setWorkspace('office')}
            onGoReview={() => {
              useStore.getState().setWorkspace('office')
              useStore.getState().setRailTab('plan')
            }}
          />
          {/* Sessions are switched from the top-bar project switcher; this row only explains how to reach another one. */}
          <div className="session-tabs">
            {linkedClient ? <span className="client-badge"><span className="client-badge-dot" />Client: {linkedClient.name}{linkedClient.niche ? ` · ${linkedClient.niche}` : ''}</span> : null}
            {snapshot.conversations.length > 1 ? <span className="session-hint">Type @Session 2 to bring another session into this one</span> : null}
            <button className="session-export" onClick={() => void guard(async () => { const p = await window.ventriee.chatExport(project.id); if (p) useStore.getState().notify('Transcript exported') })} title="Save this session as a Markdown transcript">
              Export transcript
            </button>
          </div>
          <ChatThread chat={chat} stream={chatStream} busy={sending} editingId={editingId} onEdit={startEdit} onRegenerate={regenerate} onBranch={(m) => void branch(m)} />
          {auto.view ? <AutopilotStatus view={auto.view} onAnswer={(a) => auto.answer(a, planner)} onDismiss={auto.clear} onRetry={() => auto.retry(planner)} /> : null}
          <ChatComposer
            editing={Boolean(editingId)}
            onCancelEdit={cancelEdit}
            sending={sending}
            send={send}
            planner={planner}
            templates={snapshot.chatTemplates}
            onPick={savePlanner}
            onAddProvider={() => setAdding(true)}
            canCreate={chat.some((m) => m.role === 'owner' && m.content.trim())}
            creating={creating}
            createPrompt={createPrompt}
          />
        </div>

        {/* Autopilot turns one message into a build, so the planning column would only be noise.
            Its three sections live on their own page instead (Components/BuildPanel). */}
        {autopilot ? null : (
          <aside className="plan-side">
            <BuildPanel />
          </aside>
        )}
      </div>

      <PanelEdge id="chat-preview" panel=".studio-preview" cssVar="--chat-preview-w" label="Resize the preview" min={260} max={1100} edge="left" />
      <aside className="studio-preview">
        <Preview />
      </aside>

      {adding ? <AddProviderDialog onClose={() => setAdding(false)} /> : null}
    </div>
  )
}

const STAGES = ['Chat', 'Prompt', 'Enhance', 'Assign', 'Execute', 'Review']

/** How much of the project is done: planning is the first 20%, tasks done fill the rest, review closes it. */
export function workDone(stage: Stage, done: number, total: number) {
  if (stage >= 6) return total && done < total ? 20 + Math.round((done / total) * 75) : 100
  if (stage === 5 && total) return 20 + Math.round((done / total) * 75)
  return Math.round(((stage - 1) / 4) * 20)
}

function WorkDone({ stage }: { stage: Stage }) {
  const tasks = useStore((s) => s.snapshot?.tasks ?? [])
  const done = tasks.filter((t) => t.status === 'done').length
  const pct = workDone(stage, done, tasks.length)
  return <span className="work-done" role="progressbar" aria-label="Project progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
    <span className="metric-bar"><span style={{ width: `${pct}%` }} /></span>
    {pct}% done{tasks.length ? ` · ${done} of ${tasks.length} tasks` : ''}
  </span>
}

export function StageStrip({ stage, autopilot = false, onGoOffice, onGoReview }: { stage: Stage; autopilot?: boolean; onGoOffice: () => void; onGoReview: () => void }) {
  // Autopilot runs all six stages from one message, so a six-step bar would be a lie:
  // one plain line says where the work is instead.
  if (autopilot) {
    // The prompt lives in the Build panel; say where, or the owner is left looking at the chat.
    const open = stage >= 3 && stage <= 4 ? () => useStore.getState().setPanel('build') : stage === 5 ? onGoOffice : stage === 6 ? onGoReview : null
    return (
      <p className="stage-line" role="status" aria-label="Progress">
        <span className="stage-dot" aria-hidden /> Step {stage} of 6: {STAGES[stage - 1]}
        {open ? <> · <button className="ghost-link" onClick={open}>{stage <= 4 ? 'Open the prompt' : stage === 5 ? 'Watch the team' : 'Review the work'}</button></> : null}
        <WorkDone stage={stage} />
      </p>
    )
  }
  return (
    <ol className="stages" aria-label="Workflow">
      {STAGES.map((label, i) => {
        const n = (i + 1) as Stage
        const done = n < stage
        const current = n === stage
        const jump = n === 5 ? onGoOffice : n === 6 ? onGoReview : null
        return (
          <li key={`${label}:${current ? 'now' : done ? 'done' : 'next'}`} className={`stage${done ? ' done' : ''}${current ? ' now' : ''}`}>
            {jump ? (
              <button className="stage-btn" onClick={jump} title={`Open ${label.toLowerCase()}`}>
                <span className="stage-n">{done ? <IconCheck width={12} height={12} aria-hidden /> : n}</span>
                {label}
              </button>
            ) : (
              <span className="stage-btn static">
                <span className="stage-n">{done ? <IconCheck width={12} height={12} aria-hidden /> : n}</span>
                {label}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function ChatThread({ chat, stream, busy, editingId, onEdit, onRegenerate, onBranch }: {
  chat: ChatMessage[]
  stream: Record<string, string>
  busy: boolean
  editingId: string | null
  onEdit: (m: ChatMessage) => void
  onRegenerate: () => void
  onBranch: (m: ChatMessage) => void
}) {
  const end = useRef<HTMLDivElement>(null)
  const last = chat[chat.length - 1]
  const live = last ? stream[last.id] ?? '' : ''
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [chat.length, live.length])

  if (!chat.length) {
    return (
      <div className="chat-scroll">
        <div className="chat-empty">
          <h2>What are we building?</h2>
          <p className="dim">
            Describe the idea in your own words. I will ask questions, suggest improvements and help you
            settle the architecture before anything is written. No agent starts working until you assign
            an approved prompt.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="chat-scroll">
      <div className="chat-thread">
        {chat.map((m) => {
          const text = m.status === 'streaming' ? stream[m.id] ?? '' : m.content
          const idle = !busy && !chat.some((c) => c.status === 'streaming')
          return (
            <article key={m.id} className={`msg ${m.role}${m.id === editingId ? ' editing' : ''}`}>
              <div className="msg-head">
                <span className="msg-who">{m.role === 'owner' ? 'You' : 'Ventriee'}</span>
                {m.role === 'assistant' && m.model ? <span className="msg-model">{m.model}</span> : null}
                <span className="msg-time">{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                {idle && m.role === 'owner' ? (
                  <button className="icon-btn" onClick={() => onEdit(m)} title="Edit this message; the replies after it are replaced" aria-label="Edit message"><IconEdit width={12} height={12} /></button>
                ) : null}
                {idle && m.role === 'assistant' && m === last ? (
                  <button className="icon-btn" onClick={onRegenerate} title="Ask again for a new reply" aria-label="Regenerate reply"><IconRefresh width={12} height={12} /></button>
                ) : null}
                {idle && m.status === 'done' ? (
                  <button className="icon-btn" onClick={() => onBranch(m)} title="Start a new session with the conversation up to this message" aria-label="Branch from here"><IconFlow width={12} height={12} /></button>
                ) : null}
              </div>
              {text ? (
                <div className="msg-body"><RichText text={text} /></div>
              ) : m.status === 'streaming' ? (
                <div className="msg-body typing"><span /><span /><span /></div>
              ) : (
                <div className="msg-body error-text">{m.content || 'No reply. The engine returned nothing.'}</div>
              )}
              {m.status === 'error' ? <div className="msg-foot error-text">This turn failed. Retry, or switch model.</div> : null}
            </article>
          )
        })}
        <div ref={end} />
      </div>
    </div>
  )
}

function TemplatePicker({ templates, draft, onInsert }: {
  templates: ChatTemplate[]
  draft: string
  onInsert: (content: string) => void
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  // No name dialog (Electron has no prompt): the first line of the draft names it.
  const saveDraft = async () => {
    const content = draft.trim()
    if (!content) return
    const saved = await guard(() => window.ventriee.chatTemplateSave({ name: content.split('\n')[0].slice(0, 60), content }), 'Template saved')
    if (saved) setOpen(false)
  }

  return (
    <div className="tpl" ref={box}>
      <button className={`icon-btn${open ? ' active' : ''}`} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-label="Templates" title="Insert a saved template, or save the current draft as one">
        <FileText />
      </button>
      {open ? (
        <div className="tpl-pop" role="menu" aria-label="Chat templates">
          {templates.length ? templates.map((t) => (
            <div key={t.id} className="tpl-row">
              <button role="menuitem" title={t.content} onClick={() => { onInsert(t.content); setOpen(false) }}>{t.name}</button>
              <button className="tpl-del" aria-label={`Delete template ${t.name}`} onClick={() => void guard(() => window.ventriee.chatTemplateDelete(t.id))}>
                <IconTrash width={12} height={12} />
              </button>
            </div>
          )) : <div className="tpl-empty">No templates yet. Write a message, then save it here to reuse it in any project.</div>}
          <button className="tpl-save" disabled={!draft.trim()} onClick={() => void saveDraft()}>Save current draft as template</button>
        </div>
      ) : null}
    </div>
  )
}

function ChatComposer({
  editing,
  onCancelEdit,
  sending,
  send,
  planner,
  templates,
  onPick,
  onAddProvider,
  canCreate,
  creating,
  createPrompt
}: {
  editing: boolean
  onCancelEdit: () => void
  sending: boolean
  send: (text: string, images?: string[]) => void
  planner: ResolvedModel
  templates: ChatTemplate[]
  onPick: (pick: ResolvedModel) => void
  onAddProvider: () => void
  canCreate: boolean
  creating: boolean
  createPrompt: () => void
}) {
  const draft = useStore((s) => s.chatDraft)
  const setDraft = useStore((s) => s.setChatDraft)
  const attach = useAttachments(useStore((s) => s.snapshot?.activeProjectId ?? undefined), (text) => setDraft(draft ? `${draft}\n\n${text}` : text))
  const submit = () => { if (!draft.trim()) return; send(draft, attach.paths); attach.clear() }

  return (
    <div className="chat-composer">
      {editing ? (
        <div className="chat-editing">
          <span>Editing a message. Sending replaces it and every reply after it.</span>
          <button className="btn ghost" onClick={onCancelEdit}>Cancel</button>
        </div>
      ) : null}
      <div className="chat-box">
        <div
          id="owner-input"
          {...attach.handlers}
          onKeyDown={(e) => {
            if (e.target instanceof HTMLTextAreaElement && e.key === 'Enter' && (e.ctrlKey || e.metaKey || !e.shiftKey)) {
              e.preventDefault()
              submit()
            }
          }}
        >
          <AIAutocomplete
            value={draft}
            onValueChange={setDraft}
            placeholder="Describe the idea, or answer the question above…"
            label="Message the planner"
            className="max-h-[190px] overflow-y-auto"
            suggest={(text) => {
              const q = text.trim().toLowerCase()
              if (!q.startsWith('/')) return null
              const t = templates.find((tm) => tm.name.toLowerCase().includes(q.slice(1)))
              return t ? t.content : null
            }}
          />
        </div>
        {attach.strip}
        <div className="chat-box-foot">
          <ModelPicker value={planner} onPick={(o) => onPick(resolveModel(o, useStore.getState().snapshot!.providerConfigs))} onAddProvider={onAddProvider} compact />
          <span className="chat-hint"><span className="kbd">Enter</span> send · <span className="kbd">Shift</span>+<span className="kbd">Enter</span> newline</span>
          <div className="ml-auto chat-actions">
            <TemplatePicker
              templates={templates}
              draft={draft}
              onInsert={(content) => setDraft(draft ? `${draft}\n\n${content}` : content)}
            />
            {attach.button}
            <button className="icon-btn" onClick={createPrompt} disabled={!canCreate || creating} aria-label={creating ? 'Writing the prompt' : 'Create prompt'} title="Create prompt: turn the conversation into a structured development prompt">
              {creating ? <LoaderCircle className="animate-spin" /> : <IconSpark />}
            </button>
            <button className="btn tiny primary" data-fx="send" onClick={submit} disabled={!draft.trim() || sending}>
              {sending ? (
                <AITextLoading texts={['Thinking…']} label="Working" className="!text-xs !font-medium !text-white" />
              ) : (
                <><IconSend width={12} height={12} /> {editing ? 'Resend' : 'Send'}</>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
