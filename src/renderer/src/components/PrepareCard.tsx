import { useEffect, useState } from 'react'
import { guard } from '../store'
import type { PrepState } from '../../../shared/types'
import { IDEA_CHARS } from '../../../shared/projectSpec'
import { suggestedSkills } from '../../../shared/stackAdvisor'

/**
 * Project preparation in the AI workspace: requirements, recommended stack with
 * alternatives and trade-offs, owner approval, skills.sh discovery and install,
 * documentation registry. Everything here is deterministic on the main side;
 * only the skill search reaches the network (the skills.sh CLI). It starts by itself on approval.
 */
export function PrepareCard({ projectId, idea, onState, initial = null }: { projectId: string; idea: string; onState?: (s: PrepState | null) => void; initial?: PrepState | null }) {
  const [state, setState] = useState<PrepState | null>(initial)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)

  const apply = (s: PrepState | null | undefined) => {
    if (s === undefined) return
    setState(s)
    onState?.(s)
  }
  const run = async (label: string, fn: () => Promise<PrepState>, done?: string) => {
    setBusy(label)
    const next = await guard(fn, done)
    if (next) apply(next)
    setBusy(null)
    return next
  }
  const discover = async () => {
    const next = await run('discover', () => window.ventriee.prepDiscover(projectId))
    if (next) setPicked(new Set(suggestedSkills(next.skills.queries, next.skills.candidates, `${next.spec.idea} ${next.recommendation.layers.map((l) => l.pick.name).join(' ')}`)))
  }

  useEffect(() => {
    let live = true
    void window.ventriee.prepGet(projectId).then((s) => {
      if (!live) return
      // An approved architecture stays; an unapproved analysis of an older idea is redone.
      if (s && (s.approvedAt || s.spec.idea === idea.replace(/\s+/g, ' ').trim().slice(0, IDEA_CHARS))) return apply(s)
      if (idea.trim().length >= 8) void run('analyze', () => window.ventriee.prepAnalyze({ projectId, idea }))
      else apply(null)
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  if (!state) return busy ? <section className="simple-stack prep"><span className="faint text-sm">Reading the idea…</span></section> : null
  const { spec, recommendation: rec } = state
  const approved = Boolean(state.approvedAt)

  return (
    <section className="simple-stack prep" aria-label="Project preparation">
      <div className="flex gap-8">
        <div className="section-label">Requirements</div>
        <button className="btn ml-auto" disabled={busy !== null || idea.trim().length < 8} title="Analyze the current conversation again (clears the approval)"
          onClick={() => void run('analyze', () => window.ventriee.prepAnalyze({ projectId, idea }))}>Re-analyze</button>
      </div>
      <div className="prep-chips">
        <span className="chip">{spec.category}</span>
        {spec.platforms.map((p) => <span key={p} className="chip">{p}</span>)}
        <span className="chip">scale: {spec.scale}</span>
        {spec.capabilities.map((c) => <span key={c} className="chip faint">{c}</span>)}
      </div>
      {spec.features.length ? <div className="faint text-sm">Features: {spec.features.join(' · ')}</div> : null}

      {spec.questions.length && !approved ? (
        <div className="prep-questions">
          {spec.questions.map((q) => (
            <label key={q.id} className="prep-q">
              <span className="text-sm">{q.question}</span>
              <input className="input" placeholder={q.default} value={answers[q.id] ?? state.answers[q.id] ?? ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />
            </label>
          ))}
          <button className="btn" disabled={busy !== null} onClick={() => void run('analyze', () => window.ventriee.prepAnalyze({ projectId, idea: spec.idea, answers: { ...state.answers, ...answers } }), 'Requirements updated')}>Apply answers</button>
        </div>
      ) : null}

      <div className="section-label">Recommended stack</div>
      <table className="prep-table">
        <thead><tr><th>Layer</th><th>Choice</th><th>Why</th><th>Cost</th><th>Lock-in</th></tr></thead>
        <tbody>
          {rec.layers.map((l) => (
            <tr key={l.layer}>
              <td>{l.layer}</td>
              <td>
                <select className="input" value={l.pick.id} disabled={busy !== null} aria-label={`${l.layer} choice`}
                  onChange={(e) => void run('choose', () => window.ventriee.prepChoose({ projectId, layer: l.layer, optionId: e.target.value }))}>
                  {[l.pick, ...l.alternatives].map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
                <div className="faint text-xs">+ {l.pick.pros[0]} · − {l.pick.cons[0]}</div>
              </td>
              <td className="text-sm">{l.reason}</td>
              <td className="text-sm">{l.pick.costNote}</td>
              <td className="text-sm">{l.pick.lockIn}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <details>
        <summary className="text-sm">Trade-offs and cost</summary>
        <ul className="text-sm">{rec.tradeOffs.map((t) => <li key={t}>{t}</li>)}</ul>
        <p className="text-sm">{rec.monthlyCost}</p>
      </details>

      {!approved ? (
        <div className="simple-plan-actions">
          <button className="btn primary" disabled={busy !== null} onClick={() => void run('approve', () => window.ventriee.prepApprove(projectId), 'Architecture approved and saved to docs/ventriee/').then((next) => next && discover())}>Approve this architecture</button>
          <span className="faint text-sm">Change any layer above first. Nothing is built until you approve.</span>
        </div>
      ) : (
        <>
          <div className="section-label">Skills (skills.sh)</div>
          {state.skills.installed.length ? (
            <ul className="text-sm">{state.skills.installed.map((s) => <li key={s.ref}>✓ {s.ref} · scan {s.scan}{s.executable ? ' · has scripts (never run automatically)' : ''} · {s.commit.slice(0, 7)} · {s.license}</li>)}</ul>
          ) : null}
          {state.skills.candidates.length ? (
            <div className="prep-skills">
              {state.skills.candidates.map((c) => (
                <label key={c.ref} className={`prep-skill${c.ok ? '' : ' faint'}`}>
                  <input type="checkbox" disabled={!c.ok} checked={picked.has(c.ref)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(c.ref); else n.delete(c.ref); setPicked(n) }} />
                  <a href={c.url} target="_blank" rel="noreferrer">{c.ref}</a>
                  <span className="faint text-xs">{c.installs.toLocaleString()} installs · for “{c.query}” {c.notes.length ? `· ${c.notes.join('; ')}` : ''}</span>
                </label>
              ))}
            </div>
          ) : null}
          {state.skills.errors.length ? <div className="warn text-sm">{state.skills.errors.join(' · ')}</div> : null}
          <div className="flex gap-8">
            <button className="btn" disabled={busy !== null} onClick={() => void discover()}>{busy === 'discover' ? 'Searching skills.sh…' : 'Find skills'}</button>
            {picked.size ? <button className="btn primary" disabled={busy !== null} onClick={() => void run('install', () => window.ventriee.prepInstall({ projectId, refs: [...picked] }), 'Skills installed').then(() => setPicked(new Set()))}>{busy === 'install' ? 'Installing…' : `Install ${picked.size} selected`}</button> : null}
          </div>

          <div className="section-label">Documentation</div>
          <ul className="text-sm prep-resources">
            {state.resources.map((r) => (
              <li key={r.url}><a href={r.url} target="_blank" rel="noreferrer">{r.title}</a> <span className={r.status === 'ok' ? 'ok' : r.status === 'unreachable' ? 'warn' : 'faint'}>{r.status}</span></li>
            ))}
          </ul>
          <button className="btn" disabled={busy !== null} onClick={() => void run('check', () => window.ventriee.prepCheckResources(projectId))}>{busy === 'check' ? 'Checking…' : 'Check links'}</button>
        </>
      )}
    </section>
  )
}
