import { useState } from 'react'
import type { AutopilotView, Clarification } from '../../../shared/types'
import { useStore } from '../store'

export type AutopilotPick = { engine: Parameters<typeof window.ventriee.autopilotRun>[0]['engine']; model: string; endpoint: string }

/** `projectId` when the project was made a moment ago and is not the open one yet. */
type RunOptions = { projectId?: string; confirmed?: boolean; answers?: Clarification[] }

/**
 * Drive the autopilot from the chat: the owner's message runs the whole pre-build chain.
 * A stopped run is kept here, so answering its questions resumes on the same brief instead
 * of starting over. Nothing renders by itself; the caller places `line` and `panel`.
 */
export function useAutopilot(projectId: string | undefined) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [last, setLast] = useState<{ projectId: string; text: string; view: AutopilotView } | null>(null)
  const mine = last && last.projectId === projectId ? last : null

  const run = async (text: string, pick: AutopilotPick, options: RunOptions = {}): Promise<AutopilotView | null> => {
    const { projectId: target = projectId, ...rest } = options
    if (!target || busyId) return null
    setBusyId(target)
    setLast(null)
    const result = await window.ventriee
      .autopilotRun({ projectId: target, text: text.slice(0, 8000), ...pick, ...rest })
      .catch((e: unknown) => ({ reason: 'error' as const, line: e instanceof Error ? e.message : String(e), questions: [], brief: '' }))
    setBusyId(null)
    setLast({ projectId: target, text, view: result })
    if (result.reason === 'done') useStore.getState().notify(result.line)
    return result
  }

  // Each of these goes on with the message the run stopped on.
  const again = (pick: AutopilotPick, options: RunOptions) => { if (mine) void run(mine.text, pick, options) }
  const answer = (answers: Clarification[], pick: AutopilotPick) => { if (answers.length) again(pick, { answers }) }
  /** Try a failed run again: its questions were already asked. */
  const retry = (pick: AutopilotPick) => again(pick, { answers: [] })
  /** The message looked like a question, but the owner wants it built. */
  const build = (pick: AutopilotPick) => again(pick, { confirmed: true })

  return { run, answer, retry, build, busy: Boolean(busyId && busyId === projectId), view: mine?.view ?? null, clear: () => setLast(null) }
}
