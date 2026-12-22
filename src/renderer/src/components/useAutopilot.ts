import { useState } from 'react'
import type { AutopilotView, Clarification } from '../../../shared/types'
import { useStore } from '../store'

export type AutopilotPick = { engine: Parameters<typeof window.ventriee.autopilotRun>[0]['engine']; model: string; endpoint: string }

/**
 * Drive the autopilot from the chat: the owner's message runs the whole pre-build chain.
 * A stopped run is kept here, so answering its questions resumes on the same brief instead
 * of starting over. Nothing renders by itself; the caller places `line` and `panel`.
 */
export function useAutopilot(projectId: string | undefined) {
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<AutopilotView | null>(null)

  const run = async (text: string, pick: AutopilotPick, brief?: string): Promise<AutopilotView | null> => {
    if (!projectId || busy) return null
    setBusy(true)
    const result = await window.ventriee
      .autopilotRun({ projectId, text: (brief ?? text).slice(0, 8000), ...pick })
      .catch((e: unknown) => ({ reason: 'error' as const, line: e instanceof Error ? e.message : String(e), questions: [], brief: '' }))
    setBusy(false)
    setView(result)
    if (result.reason === 'done') useStore.getState().notify(result.line)
    return result
  }

  // Answering sends the same brief back with the answers folded in, so the run continues.
  const answer = (answers: Clarification[], pick: AutopilotPick) => {
    if (!view || !answers.length) return
    const answered = `${view.brief}\n\n${answers.map((a) => `Q: ${a.question}\nA: ${a.answer}`).join('\n')}`
    setView(null)
    void run(answered, pick, answered)
  }

  return { run, answer, busy, view, clear: () => setView(null) }
}
