import { useEffect, useState } from 'react'
import { guard, useStore } from '../store'
import { IconExternal } from '../icons'

const CONNECT = 'Connect Vercel, and Supabase or Convex if you need a database, so this prototype lives in your own account.'

/** One-click deploy of the finished prototype to the owner's own Vercel account. `compact` fits a toolbar: the prompt moves into the tooltip. */
export function PutOnline({ projectId, compact }: { projectId: string; compact?: boolean }) {
  const snapshot = useStore((s) => s.snapshot)!
  const setPanel = useStore((s) => s.setPanel)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [vercelConnected, setVercelConnected] = useState(true)

  useEffect(() => {
    let alive = true
    void window.ventriee.hostUrl(projectId).then((u) => { if (alive) setUrl(u) })
    void window.ventriee.hostStatus().then((hosts) => { if (alive) setVercelConnected(hosts.find((h) => h.id === 'vercel')?.connected ?? false) })
    return () => { alive = false }
  }, [projectId])

  const deploy = async () => {
    if (busy) return
    setBusy(true)
    const u = await guard(() => window.ventriee.hostDeploy(projectId), 'Your prototype is online')
    if (u) setUrl(u)
    setBusy(false)
  }

  const openSettings = () => {
    // Simple mode swaps out the whole shell; leave it so the Settings panel can render.
    if (snapshot.settings.simpleMode) void guard(() => window.ventriee.saveSettings({ simpleMode: false }))
    setPanel('settings')
  }

  if (!vercelConnected) {
    return (
      <div className="put-online">
        {compact ? null : <span className="faint text-sm">{CONNECT}</span>}
        <button className="btn tiny" title={CONNECT} onClick={openSettings}>Connect accounts</button>
      </div>
    )
  }

  return (
    <div className="put-online">
      {url ? (
        <button className="preview-url mono truncate" title={url} onClick={() => void guard(() => window.ventriee.openExternal(url))}>
          <IconExternal width={12} height={12} aria-hidden /> {url.replace(/^https?:\/\//, '')}
        </button>
      ) : null}
      <button className="btn tiny" onClick={() => void deploy()} disabled={busy}>{busy ? 'Putting it online…' : url ? 'Update online version' : 'Put it online'}</button>
    </div>
  )
}
