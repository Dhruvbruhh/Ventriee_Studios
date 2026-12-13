import { useEffect, useState, type CSSProperties } from 'react'
import { IconUpdate } from '../icons'
import { guard, useStore } from '../store'
import type { UpdateState } from '../../../shared/types'

export function useUpdateState(): UpdateState | null {
  const [state, setState] = useState<UpdateState | null>(null)
  useEffect(() => {
    void window.ventriee.updateState().then(setState).catch(() => {})
    return window.ventriee.onUpdate(setState)
  }, [])
  return state
}

export async function installUpdate() {
  if (useStore.getState().editorDirty && !window.confirm('Some code files have unsaved changes. Restart to update anyway and lose those edits?')) return
  await guard(() => window.ventriee.updateInstall())
}

export const AUTO_SECONDS = 10
/** A downloaded update installs on its own unless files are unsaved or the owner chose Later. */
export const canAutoInstall = (state: UpdateState | null, dirty: boolean, later: boolean) => state?.status === 'ready' && !dirty && !later

/** What the top bar icon says for each state. */
export function updateLabel({ status, current, version, percent }: UpdateState): string {
  if (status === 'ready') return `Restart to update to ${version}`
  if (status === 'manual') return `Download version ${version}`
  if (status === 'downloading') return `Downloading update ${version} (${percent ?? 0}%)`
  if (status === 'checking') return 'Checking for updates'
  if (status === 'error') return 'Could not check for updates. Try again'
  return `Check for updates (version ${current})`
}

/** The top bar's update icon: checks on click, fills while downloading, and restarts into a downloaded update. */
export function UpdateButton() {
  const state = useUpdateState()
  if (!state || state.status === 'unsupported') return null
  const { status } = state
  const label = updateLabel(state)
  const look = { className: `icon-btn update-btn is-${status}`, title: label, 'aria-label': label, style: { '--done': `${state.percent ?? 0}%` } as CSSProperties }
  if (status === 'manual' && state.url) return <a {...look} href={state.url} target="_blank" rel="noreferrer"><IconUpdate /></a>
  const click = async () => {
    if (status === 'ready') { await installUpdate(); return }
    const now = await guard(() => window.ventriee.updateCheck())
    if (now?.status === 'current') useStore.getState().notify(`You have the latest version (${now.current}).`)
    if (now?.status === 'error') useStore.getState().notify(`Could not check for updates: ${now.message ?? 'unknown error'}`, 'error')
  }
  return <button {...look} disabled={status === 'checking' || status === 'downloading'} onClick={() => void click()}><IconUpdate /></button>
}

/** A small toast: download progress, then a countdown to restart into the new version. */
export function UpdateNotice() {
  const state = useUpdateState()
  const dirty = useStore((s) => s.editorDirty)
  const [later, setLater] = useState(false)
  const [left, setLeft] = useState(AUTO_SECONDS)
  const [blocked, setBlocked] = useState('')
  const auto = canAutoInstall(state, dirty, later) && !blocked
  useEffect(() => {
    if (!auto) { setLeft(AUTO_SECONDS); return }
    if (left > 0) { const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t) }
    // A running agent blocks the restart (main says why); wait for it and try again.
    void window.ventriee.updateInstall().catch((e: unknown) => {
      setBlocked(String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      setTimeout(() => setBlocked(''), 60_000)
    })
  }, [auto, left])

  if (later) return null // the top bar icon still offers the restart
  if (state?.status !== 'downloading' && state?.status !== 'ready') return null
  const text = state.status === 'downloading' ? `Downloading update ${state.version} · ${state.percent ?? 0}%`
    : blocked ? `Update ${state.version} ready · ${blocked}`
    : dirty ? `Update ${state.version} ready · installs once your files are saved`
    : `Updating to ${state.version} in ${left}s`
  return <div className="update-toast" role="status" aria-live="polite">
    <span>{text}</span>
    {state.status === 'ready' ? <>
      <button className="btn tiny primary" onClick={() => void installUpdate()}>Now</button>
      <button className="btn tiny" onClick={() => setLater(true)} title="Installs the next time you close the app">Later</button>
    </> : null}
  </div>
}
