import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useStore } from './store'
import { IconCheck, IconClose } from './icons'
import { guard } from './store'
import { notice } from './fx'
import { SEVERITY_ORDER } from '../../shared/security'
import type { CostForecastView, Task } from '../../shared/types'

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  narrow,
  wide,
  tabs,
  nav,
  actions
}: {
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  narrow?: boolean
  wide?: boolean
  tabs?: ReactNode
  /** A navigation column beside the body, for modals with many sections. */
  nav?: ReactNode
  actions?: ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="scrim" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${narrow ? ' narrow' : ''}${wide ? ' wide' : ''}${nav ? ' with-nav' : ''}`}>
        <div className="modal-head">
          <div className="grow">
            <div className="modal-title">{title}</div>
            {subtitle ? <div className="modal-sub">{subtitle}</div> : null}
          </div>
          <div className="modal-actions">
            {actions}
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <IconClose />
            </button>
          </div>
        </div>
        {tabs}
        {nav ? <div className="modal-split">{nav}<div className="modal-body">{children}</div></div> : <div className="modal-body">{children}</div>}
      </div>
    </div>
  )
}

export function Switch({ on, onClick, label, disabled }: { on: boolean; onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      className={`switch${on ? ' on' : ''}${disabled ? ' disabled' : ''}`}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      role="switch"
      aria-checked={on}
      aria-label={label}
    />
  )
}

/** Approve or send back a task that is waiting on the owner. Shared by the rail, the inspector and the mail tab. */
export function TaskApproval({ task, sent = 'Sent back for rework' }: { task: Task; sent?: string }) {
  return (
    <>
      <button className="btn tiny primary" onClick={() => void guard(() => window.ventriee.approveTask(task.id), 'Approved')}>
        <IconCheck /> Approve
      </button>
      <button
        className="btn tiny"
        onClick={() => {
          const reason = window.prompt('Why is this rejected?') ?? ''
          if (reason.trim()) void guard(() => window.ventriee.rejectTask(task.id, reason.trim()), sent)
        }}
      >
        Reject
      </button>
    </>
  )
}

/** R11 preview: what the given roles cost today. Null while unknown; the dispatch path re-costs the real plan. */
export function useCostForecast(projectId: string | undefined, roles: string[]): CostForecastView | null {
  const [forecast, setForecast] = useState<CostForecastView | null>(null)
  const key = roles.filter(Boolean).join(',')
  useEffect(() => {
    if (!projectId || !key) { setForecast(null); return }
    let alive = true
    void window.ventriee
      .costForecast(projectId, key.split(','))
      .then((f) => { if (alive) setForecast(f) }, () => { if (alive) setForecast(null) })
    return () => { alive = false }
  }, [projectId, key])
  return forecast
}

/** A composer textarea grows with its draft, up to max pixels. */
export function useAutoGrow(ref: RefObject<HTMLTextAreaElement | null>, draft: string, max: number) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, max)}px`
  }, [ref, draft, max])
}

export function ForecastLine({ forecast }: { forecast: CostForecastView | null }) {
  if (!forecast) return null
  return (
    <p className={`forecast${forecast.refusal ? ' forecast-blocked' : ''}`} role={forecast.refusal ? 'alert' : 'status'}>
      {forecast.refusal ? forecast.refusal : forecast.text}
    </p>
  )
}

/** One finding card: severity, title, location, evidence, then the panel's own lines. */
export function FindingCard({
  severity,
  title,
  meta,
  evidence,
  children
}: {
  severity: string
  title: string
  meta: ReactNode
  evidence?: string
  children: ReactNode
}) {
  return (
    <div className="security-finding">
      <div className="security-finding-head">
        <span className={`security-sev sev-${severity}`}>{severity}</span>
        <span className="resource-card-name">{title}</span>
      </div>
      <div className="dim text-xs">{meta}</div>
      {evidence ? <code className="resource-install">{evidence}</code> : null}
      {children}
    </div>
  )
}

/** The severity filter both review panels show beside their rescan button. */export function SeverityFilter({
  value,
  summary,
  total,
  onChange
}: {
  value: string
  summary: Record<string, number>
  total: number
  onChange: (severity: string) => void
}) {
  return (
    <div className="seg" role="group" aria-label="Filter by severity">
      <button className={value === 'all' ? 'on' : ''} onClick={() => onChange('all')}>All {total}</button>
      {SEVERITY_ORDER.filter((s) => summary[s] > 0).map((s) => (
        <button key={s} className={value === s ? `on sev-${s}` : `sev-${s}`} onClick={() => onChange(s)}>{s} {summary[s]}</button>
      ))}
    </div>
  )
}

export function Toast() {
  const toast = useStore((s) => s.toast)
  const dismiss = useStore((s) => s.dismissToast)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (toast) notice(box.current, toast.kind === 'error') }, [toast])
  if (!toast) return null
  return (
    <div ref={box} className={`toast${toast.kind === 'error' ? ' error' : ''}`} role="status" onClick={dismiss}>
      <span>{toast.text}</span>
    </div>
  )
}

type ProjectProfile = { id: string; label: string; description: string; template: 'empty' | 'static' | 'react-vite' | 'express-api' | 'fastapi' }
const PROJECT_PROFILES: ProjectProfile[] = [
  { id: 'full', label: 'Full Project', description: 'Research → frontend → backend → DB → deploy → SEO. The complete agency pipeline.', template: 'react-vite' },
  { id: 'mvp', label: 'Prototype / MVP', description: 'Fast frontend + mock API. Ship something reviewable in days.', template: 'react-vite' },
  { id: 'landing', label: 'Landing Page', description: 'Single-page marketing site. Full SEO/AEO treatment included.', template: 'static' },
  { id: 'feature', label: 'Full-Stack Feature', description: 'Add one feature to an existing product. Backend + frontend only.', template: 'express-api' },
  { id: 'custom', label: 'Custom', description: 'Pick agents and templates manually. Full control.', template: 'empty' },
]

export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const snapshot = useStore((s) => s.snapshot)
  const clients = snapshot?.clients ?? []
  const [step, setStep] = useState<'profile' | 'details'>('profile')
  const [profile, setProfile] = useState<ProjectProfile | null>(null)
  const [clientId, setClientId] = useState<string>('')
  const [name, setName] = useState('')
  const [path, setPath] = useState('')
  const [description, setDescription] = useState('')
  const [template, setTemplate] = useState<'empty' | 'static' | 'react-vite' | 'express-api' | 'fastapi'>('empty')
  const [busy, setBusy] = useState(false)

  const selectProfile = (p: ProjectProfile) => {
    setProfile(p)
    setTemplate(p.template)
    setStep('details')
  }

  const submit = async () => {
    if (!name.trim() || !path.trim() || busy) return
    if (useStore.getState().editorDirty && !window.confirm('Discard unsaved code edits and create a project?')) return
    setBusy(true)
    const project = await guard(
      () => window.ventriee.createProject({ name, path, description, template, clientId: clientId || null }),
      'Project created'
    )
    setBusy(false)
    if (project) onClose()
  }

  if (step === 'profile') {
    return (
      <Modal title="New project" subtitle="Choose a project profile to get started." onClose={onClose}>
        <div className="profile-grid">
          {PROJECT_PROFILES.map((p) => (
            <button key={p.id} className="profile-card" onClick={() => selectProfile(p)}>
              <div className="profile-card-label">{p.label}</div>
              <div className="profile-card-desc">{p.description}</div>
            </button>
          ))}
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      title={profile ? `New project — ${profile.label}` : 'New project'}
      subtitle="A workspace folder and a squad are created for you."
      onClose={onClose}
      narrow
    >
      {clients.length > 0 ? (
        <div className="field">
          <label className="field-label" htmlFor="proj-client">Client (optional)</label>
          <select id="proj-client" className="select" value={clientId} onChange={(e) => setClientId(e.target.value)}>
            <option value="">No client / internal</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.niche ? ` — ${c.niche}` : ''}</option>)}
          </select>
        </div>
      ) : null}
      <div className="field">
        <label className="field-label" htmlFor="proj-name">Project name</label>
        <input id="proj-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Client site refresh" autoFocus />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="proj-template">Start from</label>
        <select id="proj-template" className="select" value={template} onChange={(e) => setTemplate(e.target.value as typeof template)}>
          <option value="empty">Empty folder (or an existing project)</option>
          <option value="static">Static website (HTML, CSS, JS)</option>
          <option value="react-vite">React + Vite app</option>
          <option value="express-api">Node API (Express)</option>
          <option value="fastapi">Python API (FastAPI)</option>
        </select>
        {template !== 'empty' ? <p className="hint">Starter files are written only into an empty folder. Dependencies install when you start the preview or run the install in a terminal.</p> : null}
      </div>
      <div className="field">
        <label className="field-label" htmlFor="proj-path">Workspace folder</label>
        <div className="row">
          <input id="proj-path" className="input mono" value={path} onChange={(e) => setPath(e.target.value)} placeholder={'D:\\Work\\client-site'} />
          <button
            className="btn flex-none"
            onClick={async () => {
              const picked = await guard(() => window.ventriee.pickFolder())
              if (picked) {
                setPath(picked)
                if (!name.trim()) setName(picked.split(/[\\/]/).filter(Boolean).pop() ?? '')
              }
            }}
          >
            Browse
          </button>
        </div>
        <div className="hint">Agents are restricted to this folder. It is created if missing.</div>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="proj-desc">Brief (optional)</label>
        <textarea
          id="proj-desc"
          className="textarea"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="What this project is, who it is for, and what counts as done."
        />
      </div>
      <div className="modal-foot">
        <p className="hint">Creating a project seeds the 14 default workers and the memory files for this project.</p>
        <button className="btn ghost" onClick={() => setStep('profile')}>← Back</button>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={submit} disabled={!name.trim() || !path.trim() || busy}>
          {busy ? 'Creating…' : 'Create project'}
        </button>
      </div>
    </Modal>
  )
}
