import { useEffect, useMemo, useState } from 'react'
import { guard, useStore } from '../store'
import { IconCheck, IconCopy, IconRefresh, IconSpark } from '../icons'
import SmoothTab from './kokonutui/smooth-tab'
import { plannerModel, type ResolvedModel } from './ModelPicker'
import { AddProviderDialog } from './AddProviderDialog'
import { AssignDialog, RecentAssignments } from './AssignDialog'
import { BackgroundSection, EnvironmentSection } from './PlanSide'
import type { PromptDoc } from '../../../shared/types'

/**
 * The right-hand column of the Chat page: where the work happens, the development
 * prompt and what was assigned. With autopilot on the chat hides it and this renders
 * as its own page instead, so nothing becomes unreachable.
 */
export function BuildPanel() {
  const snapshot = useStore((s) => s.snapshot)!
  const settings = snapshot.settings
  const prompts = snapshot.prompts
  const [adding, setAdding] = useState(false)
  const [assigning, setAssigning] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const active = prompts.find((p) => p.id === selectedId) ?? (prompts.length ? prompts[prompts.length - 1] : null)

  useEffect(() => {
    if (selectedId && !prompts.some((p) => p.id === selectedId)) setSelectedId(null)
  }, [prompts, selectedId])

  const planner = plannerModel(settings)

  return (
    <>
      <EnvironmentSection />
      <PromptPanel
        prompts={prompts}
        active={active}
        onSelect={setSelectedId}
        onAssign={() => setAssigning(true)}
        onAddProvider={() => setAdding(true)}
        planner={planner}
      />
      <RecentAssignments assignments={snapshot.assignments} />
      <BackgroundSection />

      {adding ? <AddProviderDialog onClose={() => setAdding(false)} /> : null}
      {assigning && active ? (
        <AssignDialog
          prompt={active}
          onClose={() => setAssigning(false)}
          onAssigned={(result) => {
            setAssigning(false)
            useStore.getState().notify(`Assigned. ${result.taskCount || 'Planning'} ${result.taskCount === 1 ? 'task' : 'tasks'} queued.`)
            useStore.getState().setWorkspace('office')
            useStore.getState().setRailTab('plan')
          }}
        />
      ) : null}
    </>
  )
}

function PromptPanel({
  prompts,
  active,
  onSelect,
  onAssign,
  onAddProvider,
  planner
}: {
  prompts: PromptDoc[]
  active: PromptDoc | null
  onSelect: (id: string | null) => void
  onAssign: () => void
  onAddProvider: () => void
  planner: ResolvedModel
}) {
  const [body, setBody] = useState(active?.body ?? '')
  const [compare, setCompare] = useState(false)
  const [busy, setBusy] = useState<'enhance' | 'save' | null>(null)

  useEffect(() => {
    setBody(active?.body ?? '')
    setCompare(false)
  }, [active?.id, active?.body])

  const original = useMemo(() => {
    if (!active) return null
    if (!active.parentId) return active
    return prompts.find((p) => p.id === active.parentId) ?? null
  }, [active, prompts])

  if (!active) {
    return (
      <div className="prompt-panel empty">
        <div className="section-label">Development prompt</div>
        <p className="faint text-sm lh-relaxed">
          Nothing generated yet. Talk through the idea, then press <strong>Create prompt</strong>. The prompt
          is built from this project's conversation and stays editable.
        </p>
      </div>
    )
  }

  const dirty = body !== active.body

  const enhance = async () => {
    const projectId = useStore.getState().snapshot!.activeProjectId!
    setBusy('enhance')
    const doc = await guard(
      () =>
        window.ventriee.promptEnhance({
          projectId,
          promptId: active.id,
          engine: planner.engine,
          model: planner.model,
          endpoint: planner.endpoint
        }),
      'Enhanced version ready to compare'
    )
    setBusy(null)
    if (doc) onSelect(doc.id)
  }

  const save = async () => {
    const projectId = useStore.getState().snapshot!.activeProjectId!
    setBusy('save')
    const doc = await guard(
      () => window.ventriee.promptSave({ projectId, promptId: active.id, body, source: 'edited' }),
      'Saved as a new revision'
    )
    setBusy(null)
    if (doc) onSelect(doc.id)
  }

  const restore = async () => {
    if (!original) return
    const projectId = useStore.getState().snapshot!.activeProjectId!
    const doc = await guard(
      () =>
        window.ventriee.promptSave({
          projectId,
          promptId: active.id,
          body: original.body,
          source: 'restored'
        }),
      'Original text restored as a new revision'
    )
    if (doc) onSelect(doc.id)
  }

  return (
    <div className="prompt-panel">
      <div className="prompt-head">
        <div>
          <div className="section-label m-0">Development prompt</div>
          <div className="prompt-title">{active.title || 'Untitled prompt'}</div>
        </div>
        <span className={`badge${active.source === 'enhanced' ? ' ok' : active.source === 'generated' ? ' accent' : ''}`}>
          v{active.version} {active.source}
        </span>
      </div>

      {prompts.length > 1 ? (
        <SmoothTab
          label="Prompt versions"
          value={active.id}
          onChange={(id) => onSelect(id)}
          items={prompts.map((p) => ({
            id: p.id,
            title: `v${p.version}`,
            content: (
              <div>
                <div className="flex gap-8 items-center">
                  <span className={`badge${p.source === 'enhanced' ? ' ok' : p.source === 'generated' ? ' accent' : ''}`}>v{p.version} {p.source}</span>
                  <span className="dim text-xs">{new Date(p.createdAt).toLocaleString()}</span>
                  {original && p.id === active.id && active.parentId ? (
                    <button className="btn tiny" onClick={() => setCompare((v) => !v)}>{compare ? 'Editing' : 'Compare'}</button>
                  ) : null}
                </div>
                <p className="dim text-sm lh-relaxed">{p.body.slice(0, 200)}{p.body.length > 200 ? '…' : ''}</p>
              </div>
            )
          }))}
        />
      ) : null}

      {compare && original ? (
        <div className="compare">
          <div className="compare-col">
            <div className="compare-label">Original · v{original.version}</div>
            <div className="compare-body">{original.body}</div>
          </div>
          <div className="compare-col">
            <div className="compare-label">Enhanced · v{active.version}</div>
            <div className="compare-body">{active.body}</div>
          </div>
        </div>
      ) : (
        <textarea
          className="prompt-editor"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          spellCheck={false}
          aria-label="Prompt editor"
        />
      )}

      <div className="prompt-actions">
        <button className="btn" onClick={enhance} disabled={busy !== null}>
          <IconSpark width={12} height={12} /> {busy === 'enhance' ? 'Enhancing…' : 'Enhance'}
        </button>
        <button className="btn" onClick={() => void navigator.clipboard.writeText(body)} title="Copy the prompt">
          <IconCopy width={12} height={12} /> Copy
        </button>
        {dirty ? (
          <button className="btn" onClick={save} disabled={busy !== null}>
            {busy === 'save' ? 'Saving…' : 'Save edit'}
          </button>
        ) : null}
        {original && active.parentId ? (
          <button className="btn" onClick={restore} title="Restore the parent revision as a new version">
            <IconRefresh width={12} height={12} /> Restore
          </button>
        ) : null}
        <button className="btn primary ml-auto" onClick={onAssign} disabled={!active.body.trim() || dirty}>
          <IconCheck width={12} height={12} /> Assign
        </button>
      </div>
      {dirty ? <p className="hint">Unsaved edit. Save it as a revision before assigning, or the approved text stays unchanged.</p> : null}
      {!dirty && active.body.trim() ? <p className="hint">Nothing is overwritten: every edit, enhancement and restore is a new version.</p> : null}
      <button className="ghost-link self-start space-above" onClick={onAddProvider}>
        Change which model writes prompts
      </button>
    </div>
  )
}
