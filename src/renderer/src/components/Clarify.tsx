import { useState } from 'react'
import { IconSpark } from '../icons'
import type { Clarification } from '../../../shared/types'

/**
 * Ask the planner what a brief is missing before planning it. `ask` resolves the
 * questions, then calls `go` straight away when there are none (clear brief, setting
 * off, no engine) or once the owner answers. Render `panel` where the questions belong.
 */
export function useClarify(projectId: string | undefined) {
  const [pending, setPending] = useState<{ questions: Clarification[]; go: (answers: Clarification[]) => void } | null>(null)
  const [checking, setChecking] = useState(false)

  const ask = async (brief: string, go: (answers: Clarification[]) => void) => {
    if (!projectId) return
    setChecking(true)
    const questions = await window.ventriee.clarifyBrief({ projectId, brief }).catch(() => [] as Clarification[])
    setChecking(false)
    if (questions.length) setPending({ questions, go })
    else go([])
  }

  const panel = pending ? (
    <ClarifyPanel
      questions={pending.questions}
      onDone={(answers) => { setPending(null); pending.go(answers) }}
      onCancel={() => setPending(null)}
    />
  ) : null

  return { ask, checking, pending: Boolean(pending), panel }
}

/** Editable list of suggested answers, shared by the planner and autopilot question panels. */
export function QuestionsForm({
  heading,
  idPrefix,
  answersTitle,
  cancelLabel,
  questions,
  onDone,
  onCancel
}: {
  heading?: string
  idPrefix: string
  answersTitle: string
  cancelLabel: string
  questions: Clarification[]
  onDone: (answers: Clarification[]) => void
  onCancel: () => void
}) {
  const [answers, setAnswers] = useState(questions.map((q) => q.answer))
  const answered = () => questions.map((q, i) => ({ question: q.question, answer: answers[i] }))

  return (
    <>
      {heading ? <div className="simple-plan-head"><IconSpark width={14} height={14} /> {heading}</div> : null}
      {questions.map((q, i) => (
        <div key={i} className="field">
          <label className="field-label" htmlFor={`${idPrefix}-${i}`}>{q.question}</label>
          <input
            id={`${idPrefix}-${i}`}
            className="input"
            value={answers[i]}
            onChange={(e) => setAnswers((prev) => prev.map((a, j) => (j === i ? e.target.value : a)))}
          />
        </div>
      ))}
      <div className="simple-plan-actions">
        <button className="btn primary" onClick={() => onDone(answered())}>Continue</button>
        <button className="btn" onClick={() => onDone(questions)} title={answersTitle}>Use defaults</button>
        <button className="btn" onClick={onCancel}>{cancelLabel}</button>
      </div>
    </>
  )
}

function ClarifyPanel({ questions, onDone, onCancel }: {
  questions: Clarification[]; onDone: (answers: Clarification[]) => void; onCancel: () => void
}) {
  return (
    <section className="simple-plan" aria-label="Questions before planning">
      <QuestionsForm
        heading="A few questions before I plan"
        idPrefix="clarify"
        answersTitle="Plan with the suggested answers"
        cancelLabel="Cancel"
        questions={questions}
        onDone={onDone}
        onCancel={onCancel}
      />
    </section>
  )
}
