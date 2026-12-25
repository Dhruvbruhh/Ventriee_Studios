import type { Clarification } from '../../shared/types'
import { plainFailure } from '../../shared/failover'
import type { ChatIntent } from './intent'

/** The stages autopilot runs, in order. Each is one call into a function the caller injects. */
export type AutopilotStage = 'clarify' | 'prompt' | 'enhance' | 'assign'

export interface AutopilotDeps<T> {
  /** Questions the brief cannot answer safely. Questions stop the run; none continues it. */
  clarify: (brief: string) => Promise<Clarification[]>
  createPrompt: (brief: string) => Promise<T>
  enhance: (created: T) => Promise<T>
  assign: (prompt: T) => Promise<T>
  /** Called once after every stage that finished, so the chat can show one progress line. */
  report: (stage: AutopilotStage) => void
}

export type AutopilotResult<T> =
  | { reason: 'done'; stages: AutopilotStage[]; value: T }
  | { reason: 'questions'; stages: AutopilotStage[]; questions: Clarification[]; brief: string }
  | { reason: 'error'; stages: AutopilotStage[]; stoppedAt: AutopilotStage; error: string }

export interface AutopilotInput {
  brief: string
  /** A prompt doc already created by hand: the run enhances it instead of creating a second one. */
  prompt?: unknown
}

/**
 * What to do with this message: answer it in the chat, plan a repair of what exists, or plan
 * a new build. A question must never be turned into work the owner did not ask for.
 */
export function autopilotAction(intent: ChatIntent): 'skip' | 'fix' | 'build' {
  if (intent === 'question') return 'skip'
  if (intent === 'fix') return 'fix'
  return 'build'
}

const text = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * Run the whole pre-build chain without a click per step: clarify, prompt, enhance, assign.
 * Stops only for questions the brief cannot answer, or for a failure the caller must explain.
 * Never throws: a stopped run is a result, not an exception.
 */
export async function runAutopilot<T>(deps: AutopilotDeps<T>, input: AutopilotInput): Promise<AutopilotResult<T>> {
  const stages: AutopilotStage[] = []
  const step = async <R>(stage: AutopilotStage, run: () => Promise<R>): Promise<{ ok: true; value: R } | { ok: false; result: AutopilotResult<T> }> => {
    try {
      const value = await run()
      stages.push(stage)
      deps.report(stage)
      return { ok: true, value }
    } catch (e) {
      return { ok: false, result: { reason: 'error', stages, stoppedAt: stage, error: text(e) } }
    }
  }

  const asked = await step('clarify', () => deps.clarify(input.brief))
  if (!asked.ok) return asked.result
  // A brief that already says enough must not be held up by a default question set.
  if (asked.value.length > 0) return { reason: 'questions', stages, questions: asked.value, brief: input.brief }

  let prompt: T
  if (input.prompt === undefined) {
    const created = await step('prompt', () => deps.createPrompt(input.brief))
    if (!created.ok) return created.result
    prompt = created.value
  } else {
    stages.push('prompt')
    prompt = input.prompt as T
  }

  const enhanced = await step('enhance', () => deps.enhance(prompt))
  if (!enhanced.ok) return enhanced.result

  const assigned = await step('assign', () => deps.assign(enhanced.value))
  if (!assigned.ok) return assigned.result

  return { reason: 'done', stages, value: assigned.value }
}

const DOING: Record<AutopilotStage, string> = {
  clarify: 'reading your idea',
  prompt: 'writing the plan',
  enhance: 'checking the plan',
  assign: 'splitting the plan into steps'
}

/** One calm line per outcome, for the chat. No markdown and no jargon. */
export function autopilotLine(result: AutopilotResult<unknown>): string {
  if (result.reason === 'done') return 'The plan is ready. Starting the build.'
  if (result.reason === 'questions') {
    const count = result.questions.length
    return `${count} question${count === 1 ? '' : 's'} before building. Tap an answer, or let me decide.`
  }
  return `I stopped while ${DOING[result.stoppedAt]}. ${plainFailure(result.error)}`
}
