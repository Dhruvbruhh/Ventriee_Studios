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
  // null: the owner has not picked, so the suggested answer stands.
  const [picks, setPicks] = useState<Array<string | null>>(questions.map(() => null))
  const pick = (i: number, value: string | null) => setPicks((prev) => prev.map((p, j) => (j === i ? value : p)))
  const answered = () => questions.map((q, i) => ({ question: q.question, answer: picks[i]?.trim() || q.answer }))

  return (
    <>
      {heading ? <div className="simple-plan-head"><IconSpark width={14} height={14} /> {heading}</div> : null}
      {questions.map((q, i) => (
        <div key={i} className="field" role="group" aria-labelledby={`${idPrefix}-${i}-q`}>
          <div id={`${idPrefix}-${i}-q`} className="ask-question">{q.question}</div>
          <div className="ask-options">
            {(q.options ?? []).map((o) => (
              <button key={o} type="button" className="btn" aria-pressed={picks[i] === o} onClick={() => pick(i, o)}>{o}</button>
            ))}
            <button type="button" className="btn" aria-pressed={picks[i] === null} title={q.answer ? `I would pick: ${q.answer}` : undefined} onClick={() => pick(i, null)}>You decide</button>
          </div>
          <input
            className="input"
            aria-label={`Your own answer: ${q.question}`}
            placeholder="Or type your own answer"
            value={picks[i] === null || q.options?.includes(picks[i]!) ? '' : picks[i]!}
            onChange={(e) => pick(i, e.target.value || null)}
          />
        </div>
      ))}
      <div className="simple-plan-actions">
        <button className="btn primary" onClick={() => onDone(answered())}>Continue</button>
        <button className="btn" onClick={() => onDone(questions)} title={answersTitle}>Decide everything for me</button>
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
