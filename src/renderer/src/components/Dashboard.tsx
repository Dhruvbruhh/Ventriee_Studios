import { onStaff } from '../../../shared/types'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { guard, useStore } from '../store'
import { IconChat, IconCoins, IconExternal, IconFolder, IconPlus, IconPulse, IconSettings, IconSpark, IconTasks, IconUsers } from '../icons'
import { AgentAvatar } from './AgentAvatar'
import WidgetGrid, { type WidgetGridItem } from './kokonutui/bento-grid'
import type { Agent, RunEvent, Snapshot, Task, TaskStatus } from '../../../shared/types'
import AIAgentLanes, { type AgentLane, type ToolKind } from './kokonutui/ai-agent-lanes'
import ActivityTerrain from './kokonutui/activity-terrain'
import './dashboard.css'
import DynamicText from './kokonutui/dynamic-text'
import SplitFlapText from './kokonutui/split-flap-text'

/** Pipeline lanes, in the order work moves through them. */
const LANES: Array<{ id: string; label: string; tone: string; statuses: TaskStatus[]; empty: string }> = [
  { id: 'queued', label: 'Queued', tone: 'idle', statuses: ['todo', 'ready', 'blocked'], empty: 'No work waiting.' },
  { id: 'active', label: 'In progress', tone: 'accent', statuses: ['running', 'review', 'rework'], empty: 'No one is working right now.' },
  { id: 'needs', label: 'Needs you', tone: 'warn', statuses: ['approval', 'failed'], empty: 'All clear. Approvals and failures show up here.' },
  { id: 'done', label: 'Done', tone: 'ok', statuses: ['done'], empty: 'Finished tasks land here.' }
]

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

function ago(ts: number) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

const who = (agent: Agent | undefined) => ({ ['--who' as string]: agent?.color ?? 'var(--faint)' }) as CSSProperties

/** The latest burst of activity as [start, end] epoch ms: walk back from the newest event
 *  until a quiet gap of RUN_GAP_MS. End is now while running, else the last event. */
const RUN_GAP_MS = 20 * 60 * 1000
function runWindow(events: RunEvent[], projectId: string, running: boolean): { start: number; end: number } {
  const times = events.filter((e) => e.projectId === projectId && e.agentId).map((e) => e.createdAt).sort((x, y) => x - y)
  if (!times.length) return { start: Date.now(), end: Date.now() }
  let i = times.length - 1
  while (i > 0 && times[i] - times[i - 1] < RUN_GAP_MS) i--
  const start = times[i]
  const end = running ? Math.max(times[times.length - 1], Date.now()) : times[times.length - 1]
  return { start, end: Math.max(end, start + 1000) }
}

/** Conservative event-type -> tool mapping; unknown falls back to 'think'. */
const TOOL_KIND: Record<string, ToolKind> = { plan: 'think', task: 'write', review: 'read' }
const kindOf = (t: string): ToolKind => TOOL_KIND[t] ?? 'think'

/** One lane per agent that has events in the active project's window, earliest first step = lead. */
function buildLanes(snapshot: Snapshot, projectId: string, start: number, end: number): AgentLane[] {
  const byAgent = new Map<string, RunEvent[]>()
  for (const e of snapshot.events) {
    if (!e.agentId || e.projectId !== projectId || e.createdAt < start) continue
    const list = byAgent.get(e.agentId) ?? []
    list.push(e)
    byAgent.set(e.agentId, list)
  }
  const nameOf = (id: string) => snapshot.agents.find((a) => a.id === id)?.name ?? id.slice(0, 8)
  const dur = (end - start) / 1000
  return [...byAgent.entries()].map(([agentId, evs]) => {
    evs.sort((a, b) => a.createdAt - b.createdAt)
    const steps = evs.map((ev, i) => {
      const s = (ev.createdAt - start) / 1000
      const next = evs[i + 1]
      const e = next ? Math.min((next.createdAt - start) / 1000, dur) : dur
      return {
        tool: kindOf(ev.type),
        label: ev.message,
        start: s,
        end: Math.max(e, s + 0.1)
      }
    })
    return { id: agentId, name: nameOf(agentId), steps }
  }).sort((a, b) => (a.steps[0]?.start ?? Infinity) - (b.steps[0]?.start ?? Infinity))
}

function openWorker(agentId: string | null) {
  useStore.getState().setWorkspace('office')
  if (agentId) useStore.getState().select(agentId)
}

/** The landing view: where the active project stands, who is on it, and what just happened. */
export function Dashboard({ onNewProject }: { onNewProject: () => void }) {
  const snapshot = useStore((s) => s.snapshot)!
  const project = snapshot.projects.find((p) => p.id === snapshot.activeProjectId) ?? null

  // Live run timeline: rebuild lanes from events and tick a clock for `elapsed`.
  const projectId = project?.id ?? ''
  const run = useMemo(() => runWindow(snapshot.events, projectId, snapshot.running), [snapshot.events, projectId, snapshot.running])
  const agentLanes = useMemo(() => buildLanes(snapshot, projectId, run.start, run.end), [snapshot, projectId, run])
  const hasLanes = agentLanes.length > 0
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!snapshot.running || !hasLanes) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [snapshot.running, hasLanes])

  if (!project) {
    return <div className="dash"><div className="dash-empty">
      <span className="empty-glyph"><IconSpark /></span>
      <h1>Start your first project</h1>
      <p>A project is a folder on this computer plus a team of workers. Describe what you want built and the team plans, writes and reviews it.</p>
      <button className="btn primary" onClick={onNewProject}><IconPlus /> New project</button>
    </div></div>
  }

  const tasks = snapshot.tasks
  const done = tasks.filter((t) => t.status === 'done').length
  const working = snapshot.agents.filter((a) => a.status === 'working').length
  const tokens = snapshot.sessions.reduce((sum, s) => sum + s.inputTokens + s.outputTokens, 0)
  const spend = snapshot.sessions.reduce((sum, s) => sum + s.costUsd, 0)
  const engines = snapshot.providers.filter((p) => p.available).length
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0
  const lanes = LANES.map((lane) => ({ ...lane, tasks: tasks.filter((t) => lane.statuses.includes(t.status)) }))
  const needs = lanes.find((l) => l.id === 'needs')!.tasks.length
  const headline = !tasks.length ? 'No tasks yet' : done === tasks.length ? 'Everything is done' : needs ? `${needs} ${needs === 1 ? 'task needs' : 'tasks need'} you` : working ? `${working} ${working === 1 ? 'worker is' : 'workers are'} on it` : 'Waiting for the next step'

  const ownerMsg = [...snapshot.chat].reverse().find((m) => m.role === 'owner')
  const plannerMsg = [...snapshot.chat].reverse().find((m) => m.role === 'assistant')
  /** Markdown to one plain line for previews. */
  const plain = (md: string) => md.replace(/```[\s\S]*?```/g, ' ').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim()
  const trim = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
  // A finished run sits at its last step's end so the timeline reads "Done in …", never "working".
  const lastEnd = Math.max(0, ...agentLanes.flatMap((l) => l.steps.map((st) => st.end ?? 0)))
  const elapsed = !hasLanes ? undefined : snapshot.running ? Math.min((now - run.start) / 1000, lastEnd) : lastEnd
  const teamTask = ownerMsg ? plain(ownerMsg.content) : project.name

  const newSession = async () => {
    await guard(() => window.ventriee.chatSessionNew(project.id))
    useStore.getState().setWorkspace('plan')
  }

  // Activity terrain: daily run counts over the past year, oldest first (from real session timestamps).
  const terrainWeeks = 53
  const terrainDays = terrainWeeks * 7
  const today = new Date()
  const dayMS = 86_400_000
  const counted = new Array<number>(terrainDays).fill(0)
  const startOfToday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  for (const s of snapshot.sessions) {
    const i = Math.floor((startOfToday - s.startedAt) / dayMS)
    if (i >= 0 && i < terrainDays) counted[terrainDays - 1 - i]++
  }
  const terrainEnd = new Date(startOfToday).toISOString().slice(0, 10)
  const hasHistory = snapshot.sessions.some((s) => s.startedAt <= startOfToday)

  const metrics = <>
    <Metric icon={<IconUsers />} value={<>{working}<small> / {snapshot.agents.filter(onStaff).length}</small></>} label="Workers active now" />
    <Metric icon={<IconTasks />} value={<>{done}<small> / {tasks.length}</small></>} label="Tasks accepted" />
    <Metric icon={<IconPulse />} value={tokens ? compact.format(tokens) : '0'} label="Tokens, all sessions" />
    <Metric icon={<IconCoins />} value={spend ? `$${spend.toFixed(2)}` : '$0'} label={`API spend, ${engines} ${engines === 1 ? 'engine' : 'engines'} ready`} />
  </>

  return <div className="dash">
    <div className="dash-inner">
      <header className="dash-head">
        <div className="dash-title">
          <h1>{project.name}</h1>
          <button className="dash-path" onClick={() => void guard(() => window.ventriee.openPath(project.path))} title="Open the project folder">
            {project.path} <IconExternal width={12} height={12} />
          </button>
          {project.description ? <p className="dash-brief">{project.description}</p> : null}
        </div>
        <div className="dash-actions">
          <button className="btn glass-l2" onClick={() => useStore.getState().setPanel('project')}><IconSettings /> Project</button>
          <button className="btn glass-l2" onClick={() => useStore.getState().setWorkspace('office')}><IconUsers /> Office</button>
          <button className="btn primary" onClick={() => void newSession()}><IconPlus /> New session</button>
        </div>
      </header>

      <section className="dash-progress" data-glass aria-label="Task progress">
        <div className="dash-progress-top">
          <div>
            <div className="dash-progress-headline"><DynamicText text={headline} mode="decode" /></div>
            <div className="dash-progress-sub">{tasks.length ? `${done} of ${tasks.length} tasks accepted` : 'Plan a session and assign the prompt to queue work.'}</div>
          </div>
          <div className="dash-progress-pct" aria-label={`${pct}% complete`}><SplitFlapText text={String(pct)} length={String(pct).length} className="dash-flap" /><span className="dash-flap-unit">%</span></div>
        </div>
        <div className="dash-bar" role="img" aria-label={lanes.map((l) => `${l.label} ${l.tasks.length}`).join(', ')}>
          {lanes.slice().reverse().map((l) => l.tasks.length ? <span key={l.id} className={`tone-${l.tone}`} style={{ flexGrow: l.tasks.length }} /> : null)}
        </div>
        <ul className="dash-legend">
          {lanes.map((l) => <li key={l.id}><span className={`dot tone-${l.tone}`} />{l.label}<b>{l.tasks.length}</b></li>)}
        </ul>
      </section>

      <section className="dash-section" aria-label="Your agent team">
        <div className="dash-section-head">
          <h2>Your agent team</h2>
          <p>Who is on this project and what they did in the last run.</p>
        </div>
        {hasLanes ? (
          <AIAgentLanes task={teamTask} lanes={agentLanes} elapsed={elapsed} endedLabel={done === tasks.length ? 'Done in' : 'Ended after'} className="dash-lanes" />
        ) : (
          <div className="dash-empty-card">No agent activity yet. Start a run from Chat.</div>
        )}
      </section>

      <section className="dash-section" aria-label="What it builds">
        <div className="dash-section-head">
          <h2>What it builds</h2>
          <p>The plan, the team, and where it runs.</p>
        </div>
        <WidgetGrid
          className="dash-widgets max-w-none"
          defaultLayout={[{ id: 'plan', span: 2 }, { id: 'agents', span: 2 }, { id: 'local', span: 2 }]}
          items={[
            { id: 'plan', title: 'Plan in chat', icon: <IconChat width={14} height={14} />, defaultSpan: 2, render: () => (
              <div className="mini-chat" aria-label="Latest chat">
                {ownerMsg ? <p className="bubble owner">{trim(plain(ownerMsg.content), 90)}</p> : <p className="bubble owner">Describe what you want built</p>}
                {plannerMsg ? <p className="bubble planner">{trim(plain(plannerMsg.content), 90)}</p> : <p className="bubble planner">The planner replies here…</p>}
              </div>
            ) },
            { id: 'agents', title: 'A team of agents', icon: <IconUsers width={14} height={14} />, defaultSpan: 2, render: () => {
              const lead = snapshot.agents.find((a) => a.role === 'orchestrator')
              const crew = snapshot.agents.filter((a) => a !== lead && onStaff(a))
              return <div className="mini-team" aria-label="Team">
                <span className={`pill ${lead?.status ?? ''}`}>{lead?.name ?? 'Planner'}</span>
                <span className="mini-team-dots" aria-hidden>· · ·</span>
                <div className="mini-team-row">
                  {crew.length ? crew.slice(0, 4).map((a) => <span key={a.id} className={`pill ${a.status}`} title={a.role}>{a.name}</span>) : <span className="pill">no workers yet</span>}
                  {crew.length > 4 ? <span className="pill">+{crew.length - 4}</span> : null}
                </div>
              </div>
            } },
            { id: 'local', title: 'Local-first', icon: <IconFolder width={14} height={14} />, defaultSpan: 2, render: () => (
              <div className="mini-local">
                <button className="mini-pc" onClick={() => void guard(() => window.ventriee.openPath(project.path))} title={project.path} aria-label="Open the project folder"><span /></button>
                <b>On this PC</b>
                <p>Your files stay in {project.path.split(/[\\/]/).filter(Boolean).pop()}.</p>
              </div>
            ) }
          ] satisfies WidgetGridItem[]}
        />
      </section>

      <section className="metrics" aria-label="Project metrics">{metrics}</section>

      {hasHistory ? (
        <section className="dash-terrain" aria-label="Activity terrain">
          <ActivityTerrain data={counted} endDate={terrainEnd} title="Run activity" unit={['run', 'runs']} defaultFlat className="w-full max-w-none" />
        </section>
      ) : null}

      <section className="dash-board" aria-label="Pipeline">
        {lanes.map((lane) => <div key={lane.id} className="dash-lane" data-glass>
          <div className="dash-lane-head"><span className={`dot tone-${lane.tone}`} />{lane.label}<b>{lane.tasks.length}</b></div>
          <div className="dash-lane-body">
            {lane.tasks.slice(0, 5).map((t) => <TaskCard key={t.id} task={t} snapshot={snapshot} />)}
            {lane.tasks.length > 5 ? <button className="dash-more" onClick={() => openWorker(null)}>+{lane.tasks.length - 5} more in the office</button> : null}
            {!lane.tasks.length ? <p className="dash-lane-empty">{lane.empty}</p> : null}
          </div>
        </div>)}
      </section>

      <div className="dash-cols">
        <section className="dash-panel" aria-label="Team">
          <h2>Team <span>{snapshot.agents.filter(onStaff).length}</span></h2>
          <div className="dash-list">
            {snapshot.agents.filter(onStaff).sort((a, b) => Number(b.status === 'working') - Number(a.status === 'working')).slice(0, 8).map((a) => {
              const task = tasks.find((t) => t.id === a.currentTaskId)
              return <button key={a.id} className="dash-row" onClick={() => openWorker(a.id)}>
                <AgentAvatar agent={a} pip />
                <span className="dash-row-main"><b>{a.name}</b><small>{task ? task.title : a.title}</small></span>
                <span className="dash-row-meta mono">{a.model || a.engine}</span>
              </button>
            })}
          </div>
        </section>

        <section className="dash-panel" aria-label="Recent activity">
          <h2>Activity</h2>
          <ol className="dash-feed">
            {[...snapshot.events].reverse().slice(0, 9).map((e) => {
              const agent = snapshot.agents.find((a) => a.id === e.agentId)
              return <li key={e.id} className={`feed-${e.type}`}>
                <span className="dash-feed-dot" style={who(agent)} />
                <span className="dash-feed-msg">{agent && !e.message.startsWith(agent.name) ? <b>{agent.name} </b> : null}{e.message}</span>
                <time>{ago(e.createdAt)}</time>
              </li>
            })}
            {!snapshot.events.length ? <li className="dash-lane-empty">No activity yet.</li> : null}
          </ol>
        </section>

        <section className="dash-panel" aria-label="Recent runs">
          <h2>Recent runs <button className="ghost-link" onClick={() => useStore.getState().setPanel('runs')}>All runs</button></h2>
          <div className="dash-list">
            {snapshot.sessions.slice(0, 7).map((s) => {
              const agent = snapshot.agents.find((a) => a.id === s.agentId)
              return <div key={s.id} className="dash-row static">
                <AgentAvatar agent={agent} tiny mood={s.status === 'failed' ? 'cry' : 'smile'} />
                <span className="dash-row-main"><b>{agent?.name ?? s.agentId.slice(0, 6)}</b><small className="mono">{s.model || s.engine}</small></span>
                <span className="dash-row-end">
                  <span className={`badge ${s.status === 'done' ? 'ok' : s.status === 'failed' ? 'err' : s.status === 'running' ? 'accent' : ''}`}>{s.status}</span>
                  <small>{s.outputTokens ? `${compact.format(s.outputTokens)} out` : ago(s.startedAt)}</small>
                </span>
              </div>
            })}
            {!snapshot.sessions.length ? <p className="dash-lane-empty">No runs yet.</p> : null}
          </div>
        </section>
      </div>
    </div>
  </div>
}

function Metric({ icon, value, label }: { icon: React.ReactNode; value: React.ReactNode; label: string }) {
  return <div className="metric">
    <div className="metric-icon">{icon}</div>
    <div className="metric-value">{value}</div>
    <div className="metric-label">{label}</div>
  </div>
}

function TaskCard({ task, snapshot }: { task: Task; snapshot: Snapshot }) {
  const agent = snapshot.agents.find((a) => a.id === task.agentId)
  return <button className="dash-task" onClick={() => openWorker(task.agentId)} title={task.description || task.title}>
    <span className="dash-task-title">{task.title}</span>
    <span className="dash-task-meta">
      {agent ? <AgentAvatar agent={agent} tiny /> : null}
      <span className="truncate">{agent?.name ?? task.role}</span>
      <span className={`task-status ${task.status}`}>{task.status}</span>
    </span>
  </button>
}
