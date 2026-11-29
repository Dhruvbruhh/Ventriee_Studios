import { useState } from 'react'
import { IconCheck, IconSpark } from '../icons'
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
    return (
      <p className={`autopilot-line${failed ? ' autopilot-line-error' : ''}`} role={failed ? 'alert' : 'status'}>
        <IconCheck width={13} height={13} aria-hidden /> {view.line}
      </p>
    )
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
  const [answers, setAnswers] = useState(questions.map((q) => q.answer))
  return (
    <>
      {questions.map((q, i) => (
        <div key={i} className="field">
          <label className="field-label" htmlFor={`autopilot-${i}`}>{q.question}</label>
          <input
            id={`autopilot-${i}`}
            className="input"
            value={answers[i]}
            onChange={(e) => setAnswers((prev) => prev.map((a, j) => (j === i ? e.target.value : a)))}
          />
        </div>
      ))}
      <div className="simple-plan-actions">
        <button className="btn primary" onClick={() => onDone(questions.map((q, i) => ({ question: q.question, answer: answers[i] })))}>Continue</button>
        <button className="btn" onClick={() => onDone(questions)} title="Build with the suggested answers">Use defaults</button>
        <button className="btn" onClick={onCancel}>Not now</button>
      </div>
    </>
  )
}
