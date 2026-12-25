import type { CSSProperties } from 'react'
import type { Agent } from '../../../shared/types'
import { moodFor, useFace, type Mood } from '../office/faces'

/** An agent's face from the installed team pack, or its initials when no pack gives that role one.
 *  `pip` shows the live status dot; `mood` overrides the mood the status implies (a past run keeps its own). */
export function AgentAvatar({ agent, name = agent?.name ?? '?', tiny, pip, mood }: { agent: Agent | undefined; name?: string; tiny?: boolean; pip?: boolean; mood?: Mood }) {
  const face = useFace(agent?.role ?? '', mood ?? (agent && moodFor(agent.status, false)) ?? 'smile')
  return <span className={`avatar${tiny ? ' tiny' : ''}${face ? ' avatar-face' : ''}`} title={name} style={{ ['--who' as string]: agent?.color ?? 'var(--faint)' } as CSSProperties}>
    {face ? <img src={face} alt="" /> : name.slice(0, 2).toUpperCase()}
    {pip && agent ? <span className={`status-pip ${agent.status}`} /> : null}
  </span>
}
