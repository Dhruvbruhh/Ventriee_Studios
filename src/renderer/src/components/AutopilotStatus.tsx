import { IconSpark } from '../icons'
import { QuestionsForm } from './Clarify'
import { StatusIsland, type IslandTask } from './kokonutui/status-island'
import type { AutopilotView, Clarification } from '../../../shared/types'

/** One calm line for a run that needs no decision, and a questions panel only when it does. */
export function AutopilotStatus({ view, onAnswer, onDismiss }: {
  view: AutopilotView
  onAnswer: (answers: Clarification[]) => void
  onDismiss: () => void
}) {
  if (view.reason === 'skipped') return null

  if (view.reason !== 'questions') {
    const failed = view.reason === 'error'
    const task: IslandTask = {
      id: view.brief || 'autopilot',
      label: view.line,
      status: failed ? 'error' : 'done'
    }
    return <StatusIsland tasks={[task]} />
  }

  return (
    <section className="simple-plan" aria-label="Questions before building">
      <div className="simple-plan-head"><IconSpark width={14} height={14} /> A few questions before I build</div>
      <AutopilotQuestions key={view.brief} questions={view.questions} onDone={onAnswer} onCancel={onDismiss} />
    </section>
  )
}

function AutopilotQuestions({ questions, onDone, onCancel }: {
  questions: Clarification[]; onDone: (answers: Clarification[]) => void; onCancel: () => void
}) {
  return (
    <QuestionsForm
      idPrefix="autopilot"
      answersTitle="Build with the suggested answers"
      cancelLabel="Not now"
      questions={questions}
      onDone={onDone}
      onCancel={onCancel}
    />
  )
}
