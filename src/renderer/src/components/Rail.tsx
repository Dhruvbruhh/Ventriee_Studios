import './rail.css'
import { useMemo, useState } from 'react'
import { guard, useStore } from '../store'
import { TaskApproval } from '../shell'
import { IconInbox, IconPulse } from '../icons'
import { TaskGraph } from './TaskGraph'
import type { Agent, SessionRecord, Task } from '../../../shared/types'

export function Rail() {
  const snapshot = useStore((s) => s.snapshot)!
  const railTab = useStore((s) => s.railTab)
  const setRailTab = useStore((s) => s.setRailTab)
  const select = useStore((s) => s.select)

  const tasks = snapshot.tasks
  const pending = tasks.filter((t) => t.status === 'approval').length
  const unread = snapshot.messages.filter((m) => m.status === 'unread' && m.type !== 'handover').length

  return (
    <aside className="rail" data-glass>
      <div className="rail-tabs" role="tablist" aria-label="Run details">
        <button className={`rail-tab${railTab === 'plan' ? ' on' : ''}`} onClick={() => setRailTab('plan')} role="tab" aria-selected={railTab === 'plan'}>
          Plan
          {tasks.length ? <span className="count">{tasks.length}</span> : null}
        </button>
        <button className={`rail-tab${railTab === 'activity' ? ' on' : ''}`} onClick={() => setRailTab('activity')} role="tab" aria-selected={railTab === 'activity'}>
          <IconPulse width={11} height={11} /> Activity
        </button>
        <button className={`rail-tab${railTab === 'mail' ? ' on' : ''}`} onClick={() => setRailTab('mail')} role="tab" aria-selected={railTab === 'mail'}>
          <IconInbox width={11} height={11} /> Mail
          {unread + pending ? <span className="count">{unread + pending}</span> : null}
        </button>
      </div>
      <div className="rail-body">
        {railTab === 'plan' ? <Plan tasks={tasks} agents={snapshot.agents} sessions={snapshot.sessions} onSelect={select} /> : null}
        {railTab === 'activity' ? <Activity snapshot={snapshot} onSelect={select} /> : null}
        {railTab === 'mail' ? <Mail /> : null}
      </div>
    </aside>
  )
}

function Plan({ tasks, agents, sessions, onSelect }: { tasks: Task[]; agents: Agent[]; sessions: SessionRecord[]; onSelect: (id: string) => void }) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const [view, setView] = useState<'list' | 'graph'>(() => (localStorage.getItem('ventriee.planView') === 'graph' ? 'graph' : 'list'))
  const pickView = (next: 'list' | 'graph') => {
    setView(next)
    localStorage.setItem('ventriee.planView', next)
  }
  const sorted = useMemo(() => {
    const rank: Record<string, number> = { running: 0, approval: 1, review: 2, rework: 3, ready: 4, blocked: 5, failed: 6, done: 7, todo: 8 }
    return [...tasks].sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || a.createdAt - b.createdAt)
  }, [tasks])

  if (!tasks.length) {
    return (
      <div className="empty-mini">
        <p className="faint text-sm lh-relaxed">
          No plan yet. Describe what you want to build in the command bar and the orchestrator will
          break it into tasks.
        </p>
      </div>
    )
  }

  return (
    <>
      <div className="section-label">
        <span>Tasks</span>
        <span className="tg-toggle" role="group" aria-label="Plan view">
          <button type="button" aria-pressed={view === 'list'} onClick={() => pickView('list')}>List</button>
          <button type="button" aria-pressed={view === 'graph'} onClick={() => pickView('graph')}>Graph</button>
        </span>
        <span data-fx-anchor="tasks">{tasks.filter((t) => t.status === 'done').length}/{tasks.length}</span>
      </div>
      <div className="metric-bar rail-progress" role="progressbar" aria-label="Tasks done" aria-valuenow={Math.round((tasks.filter((t) => t.status === 'done').length / tasks.length) * 100)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${(tasks.filter((t) => t.status === 'done').length / tasks.length) * 100}%` }} /></div>
      {view === 'graph' ? (
        <>
          <TaskGraph tasks={tasks} agents={agents} sessions={sessions} openId={expanded} onOpen={(id) => setExpanded(expanded === id ? null : id)} />
          {(() => {
            const opened = tasks.find((t) => t.id === expanded) ?? null
            return opened ? <TaskCard task={opened} agents={agents} open onToggle={() => setExpanded(null)} onSelect={onSelect} /> : null
          })()}
        </>
      ) : (
        sorted.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            agents={agents}
            open={expanded === task.id}
            onToggle={() => setExpanded(expanded === task.id ? null : task.id)}
            onSelect={onSelect}
          />
        ))
      )}
    </>
  )
}

function TaskCard({ task, agents, open, onToggle, onSelect }: { task: Task; agents: Agent[]; open: boolean; onToggle: () => void; onSelect: (id: string) => void }) {
  const agent = task.agentId ? agents.find((a) => a.id === task.agentId) ?? null : null
  return (
    <div
      className={`task-card${task.status === 'running' ? ' active' : ''}${task.status === 'approval' ? ' approval' : ''}`}
      onClick={onToggle}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onToggle()}
    >
      <div className="task-top">
        <div className="task-title">{task.title}</div>
      </div>
      <div className="task-meta">
        <span className="task-phase">{task.phase}</span>
        {agent ? (
          <button
            className="ghost-link text-xs"
            onClick={(e) => {
              e.stopPropagation()
              onSelect(agent.id)
            }}
          >
            {agent.name}
          </button>
        ) : <span>unassigned</span>}
        <span className={`task-status ${task.status}`}>{task.status}</span>
      </div>
      {open ? (
        <>
          <div className="task-evidence clamp-8">
            {task.description}
          </div>
          <div className="task-evidence clamp-6">
            <strong className="muted">Acceptance:</strong> {task.acceptance}
          </div>
          {task.review ? (
            <div className="task-evidence clamp-6">
              <strong className="muted">Review:</strong> {task.review}
            </div>
          ) : null}
          <div className="task-actions" onClick={(e) => e.stopPropagation()}>
            {task.status === 'approval' ? (
              <>
                <TaskApproval task={task} />
              </>
            ) : null}
            {task.status === 'failed' || task.status === 'rework' ? (
              <button className="btn tiny" onClick={() => void guard(() => window.ventriee.retryTask(task.id), 'Task queued for retry')}>
                Retry
              </button>
            ) : null}
            {task.output ? (
              <button
                className="btn tiny"
                onClick={() =>
                  void guard(() =>
                    window.ventriee.openPath(
                      useStore.getState().snapshot?.projects.find((p) => p.id === task.projectId)?.path ?? ''
                    )
                  )
                }
              >
                Open workspace
              </button>
            ) : null}
          </div>
        </>
      ) : task.review && task.status === 'done' ? (
        <div className="task-evidence">{task.review}</div>
      ) : null}
    </div>
  )
}

function Activity({ snapshot, onSelect }: { snapshot: NonNullable<ReturnType<typeof useStore.getState>['snapshot']>; onSelect: (id: string) => void }) {  const events = [...snapshot.events].reverse().slice(0, 160)
  if (!events.length) {
    return <p className="rail-empty">No activity yet.</p>
  }
  return (
    <div className="log">
      {events.map((event) => {
        const agent = event.agentId ? snapshot.agents.find((a) => a.id === event.agentId) : null
        return (
          <div key={event.id} className={`log-row is-${event.type}`}>
            <span className="log-time">{time(event.createdAt)}</span>
            <span className="log-msg">
              {agent ? (
                <button
                  className="ghost-link log-who"
                  onClick={() => onSelect(agent.id)}
                >
                  {agent.name}
                </button>
              ) : null}
              {agent ? ' ' : ''}
              {event.message}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function Mail() {
  const snapshot = useStore((s) => s.snapshot)!
  const select = useStore((s) => s.select)
  const messages = [...snapshot.messages].reverse().slice(0, 90)
  const approvals = snapshot.tasks.filter((t) => t.status === 'approval')

  const name = (id: string) => {
    if (id === 'owner') return 'You'
    if (id === 'orchestrator') return 'Orchestrator'
    return snapshot.agents.find((a) => a.id === id)?.name ?? id.slice(0, 6)
  }

  return (
    <>
      {approvals.length ? (
        <>
          <div className="section-label">Needs your approval</div>
          {approvals.map((task) => (
            <div key={task.id} className="mail approval">
              <div className="mail-head">
                <span className="mail-type owner">approval</span>
                <span className="truncate">{task.title}</span>
              </div>
              <div className="mail-body clamp-3">{task.review}</div>
              <div className="task-actions">
                <TaskApproval task={task} sent="Sent back" />
              </div>
            </div>
          ))}
        </>
      ) : null}
      <div className="section-label">
        <span>Message log</span>
        <span>{snapshot.messages.length}</span>
      </div>
      {messages.length === 0 ? (
        <p className="rail-empty">No messages yet.</p>
      ) : (
        messages.map((m) => (
          <div key={m.id} className="mail">
            <div className="mail-head">
              <span className={`mail-type ${m.type}`}>{m.type}</span>
              <button className="ghost-link text-xs" onClick={() => m.sender !== 'owner' && m.sender !== 'orchestrator' && select(m.sender)}>
                {name(m.sender)}
              </button>
              <span>→ {name(m.recipient)}</span>
              <span className="mail-route">{time(m.createdAt)}</span>
            </div>
            <div className="mail-body">{m.content}</div>
          </div>
        ))
      )}
    </>
  )
}

function time(ts: number) {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
