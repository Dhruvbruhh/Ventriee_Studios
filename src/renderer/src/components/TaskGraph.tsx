import './task-graph.css'
import { useEffect, useMemo, useState } from 'react'
import { layoutTasks } from '../lib/taskGraph'
import type { Agent, SessionRecord, Task } from '../../../shared/types'

const NODE_W = 190
const NODE_H = 84
const GAP_X = 44
const GAP_Y = 14

export function TaskGraph({
  tasks,
  agents,
  sessions,
  onOpen,
  openId
}: {
  tasks: Task[]
  agents: Agent[]
  sessions: SessionRecord[]
  onOpen: (taskId: string) => void
  openId: string | null
}) {
  const [litId, setLitId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const anyRunning = sessions.some((s) => s.status === 'running')

  // Ticking every second only matters while a session is still running.
  useEffect(() => {
    if (!anyRunning) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [anyRunning])

  const layout = useMemo(() => layoutTasks(tasks), [tasks])
  const byTask = useMemo(() => {
    const map = new Map<string, SessionRecord[]>()
    for (const s of sessions) {
      if (!s.taskId) continue
      const list = map.get(s.taskId)
      if (list) list.push(s)
      else map.set(s.taskId, [s])
    }
    return map
  }, [sessions])

  if (!tasks.length) return <p className="tg-empty">No tasks yet.</p>

  const width = layout.cols * NODE_W + (layout.cols - 1) * GAP_X
  const height = layout.rows * NODE_H + (layout.rows - 1) * GAP_Y
  const pos = new Map(layout.nodes.map((n) => [n.id, n]))
  const at = (id: string) => {
    const n = pos.get(id)!
    return { x: n.col * (NODE_W + GAP_X), y: n.row * (NODE_H + GAP_Y) }
  }
  const taskById = new Map(tasks.map((t) => [t.id, t]))

  return (
    <div className="tg-box">
      <div className="tg-canvas" style={{ width, height }}>
        <svg className="tg-svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          {layout.edges.map((edge) => {
            const a = at(edge.from)
            const b = at(edge.to)
            const x1 = a.x + NODE_W
            const y1 = a.y + NODE_H / 2
            const x2 = b.x
            const y2 = b.y + NODE_H / 2
            const mid = (x1 + x2) / 2
            const done = taskById.get(edge.from)?.status === 'done'
            const lit = litId !== null && (edge.from === litId || edge.to === litId)
            return (
              <path
                key={`${edge.from}-${edge.to}`}
                className={`tg-edge${done ? ' done' : ''}${lit ? ' lit' : ''}`}
                d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`}
              />
            )
          })}
        </svg>
        {tasks.map((task) => {
          const p = at(task.id)
          const worker = task.agentId ? agents.find((a) => a.id === task.agentId)?.name ?? 'unassigned' : 'unassigned'
          const mine = byTask.get(task.id) ?? []
          const latest = mine.reduce<SessionRecord | null>(
            (acc, s) => (!acc || s.startedAt > acc.startedAt ? s : acc),
            null
          )
          const parts: string[] = []
          if (mine.length) {
            const ms = mine.reduce((sum, s) => sum + Math.max(0, (s.endedAt ?? now) - s.startedAt), 0)
            parts.push(duration(ms))
          }
          const tokens = mine.reduce((sum, s) => sum + s.inputTokens + s.outputTokens, 0)
          if (tokens > 0) parts.push(`${tokensLabel(tokens)} tokens`)
          if (task.attempts > 1) parts.push(`try ${task.attempts}`)
          // last, because a long model name is the part that may be cut off
          if (latest?.model) parts.push(latest.model)
          return (
            <button
              key={task.id}
              type="button"
              className={`tg-node tg-st-${task.status}`}
              style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H }}
              aria-label={`${task.title}, ${task.status}, ${worker}`}
              title={parts.join(' · ')}
              aria-pressed={openId === task.id}
              onClick={() => onOpen(task.id)}
              onMouseEnter={() => setLitId(task.id)}
              onMouseLeave={() => setLitId(null)}
              onFocus={() => setLitId(task.id)}
              onBlur={() => setLitId(null)}
            >
              <span className="tg-title">{task.title}</span>
              <span className="tg-sub">
                {worker} · {task.status}
              </span>
              {parts.length ? <span className="tg-meta">{parts.join(' · ')}</span> : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function duration(ms: number) {
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (h) return `${h}h ${m}m`
  if (m) return `${m}m ${total % 60}s`
  return `${total}s`
}

function tokensLabel(n: number) {
  if (n < 1000) return String(n)
  return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
}
