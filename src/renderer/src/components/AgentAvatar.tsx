import type { CSSProperties } from 'react'
import type { Agent } from '../../../shared/types'
import { moodFor, useFace } from '../office/faces'

type Who = Pick<Agent, 'role' | 'name' | 'color'> & Partial<Pick<Agent, 'status'>>

/**
 * One avatar for every agent list: the installed pack's face for the role, in the
 * mood its status calls for, or the coloured initials when no pack has that role.
 */
export function AgentAvatar({ agent, name, tiny, pip }: { agent?: Who | null; name?: string; tiny?: boolean; pip?: boolean }) {
  const label = agent?.name ?? name ?? '?'
  const face = useFace(agent?.role ?? '', (agent?.status && moodFor(agent.status, false)) || 'smile')
  const cls = `avatar${tiny ? ' tiny' : ''}${face ? ' avatar-face' : ''}`
  const status = pip && agent?.status ? <span className={`status-pip ${agent.status}`} /> : null
  return face
    ? <span className={cls} title={label}><img src={face} alt="" />{status}</span>
    : <span className={cls} title={label} style={{ ['--who' as string]: agent?.color ?? 'var(--faint)' } as CSSProperties}>{label.slice(0, 2).toUpperCase()}{status}</span>
}
