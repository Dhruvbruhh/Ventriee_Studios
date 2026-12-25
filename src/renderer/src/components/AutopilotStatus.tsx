import { IconSpark } from '../icons'
import { QuestionsForm } from './Clarify'
import { StatusIsland, type IslandTask } from './kokonutui/status-island'
import type { AutopilotView, Clarification } from '../../../shared/types'

/** One calm line for a run that needs no decision, and a panel only when it does. */
export function AutopilotStatus({ view, onAnswer, onDismiss, onRetry, onBuild }: {
  view: AutopilotView
  onAnswer: (answers: Clarification[]) => void
  onDismiss: () => void
  onRetry: () => void
  /** Offered when the message was only answered, in case it was meant as an order. Left out, nothing shows. */
  onBuild?: () => void
}) {
  if (view.reason === 'skipped') return onBuild ? (
    <div className="ask-options"><span className="dim text-sm">I only answered that. Want me to make it?</span><button className="btn" onClick={onBuild}>Yes, build it</button></div>
  ) : null

  if (view.reason !== 'questions') {
    if (view.reason === 'error') return (
      <section className="simple-plan" role="alert">
        <div>{view.line}</div>
        <div className="simple-plan-actions">
          <button className="btn primary" onClick={onRetry}>Try again</button>
          <button className="btn" onClick={onDismiss}>Not now</button>
        </div>
        {view.detail && !view.line.includes(view.detail) ? <details className="faint text-sm"><summary>Technical details</summary><div className="mono">{view.detail}</div></details> : null}
      </section>
    )
    const task: IslandTask = {
      id: view.brief || 'autopilot',
      label: view.line,
      status: 'done'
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
