import { useMemo, useState } from 'react'
import { IconCheck } from '../icons'
import { ForecastLine, Modal, useCostForecast } from '../shell'
import { guard, useStore } from '../store'
import { ModelPicker, resolveModel, type ResolvedModel } from './ModelPicker'
import { AddProviderDialog } from './AddProviderDialog'
import { useClarify } from './Clarify'
import AIHandoff from './kokonutui/ai-handoff'
import type { HandoffAgent } from './kokonutui/ai-handoff'
import type { Assignment, Clarification, PromptDoc } from '../../../shared/types'

export function AssignDialog({
  prompt,
  onClose,
  onAssigned
}: {
  prompt: PromptDoc
  onClose: () => void
  onAssigned: (result: { jobId: string; taskCount: number }) => void
}) {
  const snapshot = useStore((s) => s.snapshot)!
  const project = snapshot.projects.find((p) => p.id === snapshot.activeProjectId)
  const agents = useMemo(() => snapshot.agents.filter((a) => a.enabled), [snapshot.agents])
  const orchestrator = agents.find((a) => a.role === 'orchestrator') ?? null

  // The orchestrator itself never codes; it plans and dispatches.
  const workers = agents.filter((a) => a.role !== 'orchestrator')

  const [selected, setSelected] = useState<string[]>([])
  const [picks, setPicks] = useState<Record<string, ResolvedModel>>({})
  const [mode, setMode] = useState<'orchestrator' | 'manual'>('orchestrator')
  const [note, setNote] = useState('')
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const move = (id: string, delta: number) => {
    setSelected((prev) => {
      const i = prev.indexOf(id)
      const j = i + delta
      if (i < 0 || j < 0 || j >= prev.length) return prev
      const next = [...prev]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  }

  const clarify = useClarify(project?.id)

  // R11: the forecast needs to name roles, and in orchestrator mode the plan
  // does not exist yet, so the selected team (or the whole team) is the best
  // honest set. In manual mode it is exactly the workers that will run.
  const roles = mode === 'manual' || selected.length
    ? selected.map((id) => agents.find((a) => a.id === id)?.role ?? '')
    : workers.map((a) => a.role)
  const forecast = useCostForecast(project?.id, roles)

  const go = () => {
    if (!project || (mode === 'manual' && !selected.length) || clarify.checking || forecast?.refusal) return
    if (mode === 'orchestrator') void clarify.ask(prompt.body, assign)
    else void assign([])
  }

  const assign = async (clarifications: Clarification[]) => {
    if (!project) return
    setBusy(true)
    const result = await guard(() =>
      window.ventriee.assignPrompt({
        projectId: project.id,
        promptId: prompt.id,
        mode,
        agents: selected.map((agentId) => {
          const pick = picks[agentId]
          return pick
            ? { agentId, model: pick.model, providerId: pick.providerId, engine: pick.engine, endpoint: pick.endpoint }
            : { agentId }
        }),
        note: note.trim() || undefined,
        clarifications
      })
    )
    setBusy(false)
    if (result) onAssigned(result)
  }

  return (
    <>
      <Modal
        title="Assign the approved prompt"
        subtitle={`${prompt.title || 'Prompt'} · version ${prompt.version}. Selected workers receive this text plus the project conversation.`}
        onClose={onClose}
        actions={
          <>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn primary" onClick={go} disabled={busy || clarify.checking || clarify.pending || Boolean(forecast?.refusal) || (mode === 'manual' && !selected.length)}>
              {busy ? 'Starting…' : clarify.checking ? 'Checking the brief…' : forecast?.refusal ? 'Over budget' : mode === 'manual' ? `Assign in order (${selected.length})` : selected.length ? `Assign to ${selected.length} worker${selected.length === 1 ? '' : 's'}` : 'Let the orchestrator build the team'}
            </button>
          </>
        }
      >
        {clarify.panel}
        {workers.length ? (
          <div className="space-above">
            <AIHandoff
              agents={workers.map((a): HandoffAgent => ({ name: a.name, initials: a.name.slice(0, 1), tone: 'bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200' }))}
              team="Workers"
              shared={[prompt.title || 'Prompt']}
              status="waiting"
              position={workers.length}
              waitHint={`${workers.length} worker${workers.length === 1 ? '' : 's'} ready`}
            />
          </div>
        ) : null}
        <div className="assign-modes" role="radiogroup" aria-label="Assignment mode">
          <button
            className={`assign-mode${mode === 'orchestrator' ? ' on' : ''}`}
            onClick={() => setMode('orchestrator')}
            role="radio"
            aria-checked={mode === 'orchestrator'}
          >
            <span className="assign-mode-title">Orchestrator breaks it down</span>
            <span className="assign-mode-sub">
              {orchestrator ? `${orchestrator.name} plans the subtasks and hires the roles they need, or dispatches only the workers you pick.` : 'No enabled orchestrator; the deterministic planner is used.'}
            </span>
          </button>
          <button
            className={`assign-mode${mode === 'manual' ? ' on' : ''}`}
            onClick={() => setMode('manual')}
            role="radio"
            aria-checked={mode === 'manual'}
          >
            <span className="assign-mode-title">One task per worker, in order</span>
            <span className="assign-mode-sub">No planning step. Each selected worker gets the prompt directly, chained top to bottom.</span>
          </button>
        </div>

        {mode === 'orchestrator' ? <div className="run-modes" role="radiogroup" aria-label="How tasks run">
          <span className="section-label m-0">How tasks run</span>
          {([['sequential', 'One at a time', 'Plan order, one worker at a time. Slowest, easiest to follow.'],
            ['hybrid', 'Hybrid', 'Parallel where tasks are independent, chained where one needs another. Recommended.'],
            ['parallel', 'All at once', 'Every task starts together and teammates coordinate by message. Fastest; later tasks may start before what they need exists.']] as const)
            .map(([value, title, sub]) => <button key={value} role="radio" aria-checked={snapshot.settings.runMode === value} className={`run-mode${snapshot.settings.runMode === value ? ' on' : ''}`}
              onClick={() => void guard(() => window.ventriee.saveSettings({ runMode: value }))} title={sub}><b>{title}</b><span>{sub}</span></button>)}
        </div> : null}

        <div className="assign-head">
          <span className="section-label m-0">Team</span>
          <div className="flex gap-4">
            <button className="ghost-link" onClick={() => setSelected(workers.map((a) => a.id))}>Select all</button>
            <button className="ghost-link" onClick={() => setSelected([])}>Clear</button>
          </div>
        </div>

        <div className="assign-list">
          {workers.map((agent) => {
            const on = selected.includes(agent.id)
            const hasOverride = Boolean(picks[agent.id])
            return (
              <div key={agent.id} className={`assign-row${on ? ' on' : ''}`}>
                <button className="assign-check" onClick={() => toggle(agent.id)} aria-pressed={on} aria-label={`${on ? 'Deselect' : 'Select'} ${agent.name}`}>
                  <span className={`check-box${on ? ' on' : ''}`}>{on ? <IconCheck width={12} height={12} aria-hidden /> : null}</span>
                </button>
                <span className="avatar tiny" style={{ ['--who' as string]: agent.color }}>{agent.name.slice(0, 1)}</span>
                <button className="assign-who" onClick={() => toggle(agent.id)}>
                  <span className="assign-name">{agent.name}</span>
                  <span className="assign-title">{agent.title}</span>
                </button>
                <span className="assign-order">
                  {on && mode === 'manual' ? (
                    <>
                      <button className="ord-btn" onClick={() => move(agent.id, -1)} disabled={selected.indexOf(agent.id) === 0} aria-label="Move up">↑</button>
                      <span className="ord-n">{selected.indexOf(agent.id) + 1}</span>
                      <button className="ord-btn" onClick={() => move(agent.id, 1)} disabled={selected.indexOf(agent.id) === selected.length - 1} aria-label="Move down">↓</button>
                    </>
                  ) : null}
                </span>
                <span className="assign-model">
                  <ModelPicker
                    compact
                    disabled={!on}
                    value={picks[agent.id] ?? null}
                    onPick={(option) => setPicks({ ...picks, [agent.id]: resolveModel(option, snapshot.providerConfigs) })}
                    onAddProvider={() => setAdding(true)}
                  />
                  {hasOverride ? (
                    <button className="ghost-link" onClick={() => { const next = { ...picks }; delete next[agent.id]; setPicks(next) }} title="Use this worker's saved model">
                      reset
                    </button>
                  ) : (
                    <span className="assign-current" title={`Current: ${agent.engine} ${agent.model || 'engine default'}`}>
                      {agent.model || agent.engine}
                    </span>
                  )}
                </span>
              </div>
            )
          })}
        </div>

        <div className="field space-above">
          <label className="field-label" htmlFor="asg-note">Note for every worker (optional)</label>
          <input
            id="asg-note"
            className="input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Start with the data model, do not touch the marketing page yet."
          />
        </div>

        <p className="hint">
          The choice is saved to each worker, so it runs on that model for this task and every task after it.
          Every session records the model it actually used.
        </p>
        <ForecastLine forecast={forecast} />
      </Modal>

      {adding ? <AddProviderDialog onClose={() => setAdding(false)} /> : null}
    </>
  )
}

export function RecentAssignments({ assignments }: { assignments: Assignment[] }) {
  if (!assignments.length) return null
  return (
    <div className="assign-history">
      <div className="section-label">Assignment history</div>
      {[...assignments].reverse().slice(0, 6).map((a) => (
        <div key={a.id} className="kv-row">
          <span className="kv-row-main">
            <span className="kv-row-title">
              {a.mode === 'manual' ? 'Manual order' : 'Orchestrator plan'}
              <span className="badge">{a.agents.length} worker{a.agents.length === 1 ? '' : 's'}</span>
            </span>
            <span className="kv-row-sub">{a.agents.map((x) => x.name).join(', ')}</span>
          </span>
          <span className="faint text-xs">{new Date(a.createdAt).toLocaleString()}</span>
        </div>
      ))}
    </div>
  )
}
