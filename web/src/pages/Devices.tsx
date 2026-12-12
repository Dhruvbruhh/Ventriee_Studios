import { useEffect, useRef, useState } from 'react'
import { useSession } from '../state/session'
import { useAsync } from '../lib/useAsync'
import { enqueueCommand, listCommands, listDevices, listProjects } from '../lib/api'
import { supabase } from '../lib/supabase'
import { Badge, Button, EmptyState, ErrorState, Field, Modal, Spinner } from '../components/ui'
import { commandStatusLabel, isOnline } from '../lib/devices'
import { formatDateTime } from '../lib/format'
import type { Device } from '../lib/types'

const PLATFORM: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }

export function Devices() {
  const { workspace } = useSession()
  const orgId = workspace.orgId
  const [connected, setConnected] = useState<Device | null>(null)
  const state = useAsync(async () => {
    if (!orgId) return { devices: [] as Device[] }
    return { devices: await listDevices(orgId) }
  }, [orgId])

  useRealtime(['devices'], state.reload)

  if (state.loading) return <Spinner />
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />
  const { devices } = state.data!

  return (
    <div>
      <h1 className="page-title">IDE Devices</h1>
      <p className="page-sub">{workspace.name} — connect to your team's desktop IDEs</p>

      {devices.length === 0 ? (
        <div className="card">
          <EmptyState title="No devices in this workspace" hint="Devices appear once a team member signs into the desktop app with this organization selected." />
        </div>
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <table>
            <thead><tr><th>Device</th><th>Platform</th><th>Version</th><th>Status</th><th>Remote</th><th>Last seen</th><th /></tr></thead>
            <tbody>
              {devices.map((d) => (
                <tr key={d.id}>
                  <td style={{ fontWeight: 600 }}>{d.name}</td>
                  <td className="muted">{PLATFORM[d.platform] ?? (d.platform || '—')}</td>
                  <td className="muted">{d.app_version || '—'}</td>
                  <td><Badge tone={isOnline(d.last_seen_at) ? 'ok' : 'default'}><span className={`dot ${isOnline(d.last_seen_at) ? 'on' : ''}`} />{isOnline(d.last_seen_at) ? 'Online' : 'Offline'}</Badge></td>
                  <td><Badge tone={d.remote_enabled ? 'accent' : 'default'}>{d.remote_enabled ? 'Enabled' : 'Off'}</Badge></td>
                  <td className="muted">{formatDateTime(d.last_seen_at)}</td>
                  <td><Button size="sm" onClick={() => setConnected(d)}>Connect</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {connected && <ConnectModal device={connected} onClose={() => setConnected(null)} />}
    </div>
  )
}

function ConnectModal({ device, onClose }: { device: Device; onClose: () => void }) {
  const [type, setType] = useState('project.status')
  const [payload, setPayload] = useState('')
  const [projectId, setProjectId] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<string | null>(null)
  const state = useAsync(() => listCommands(device.id), [device.id])

  const HIGH_RISK = type === 'run.start' || type === 'run.stop'

  useEffect(() => {
    if (!device.org_id) { setProjects([]); return }
    void listProjects(device.org_id).then(setProjects).catch(() => setProjects([]))
  }, [device.org_id])

  async function submit() {
    if (HIGH_RISK && !confirm) { setError('This action is high-risk and needs explicit confirmation'); return }
    setBusy(true); setError(null); setSent(null)
    const p: Record<string, unknown> = {}
    if (projectId) p.projectId = projectId
    if (type === 'run.start') {
      if (!payload.trim()) { setError('Provide an instruction for the agent'); setBusy(false); return }
      p.instruction = payload.trim()
    }
    try {
      await enqueueCommand({ deviceId: device.id, orgId: device.org_id, type, payload: p, requiresConfirmation: HIGH_RISK })
      setSent(`Sent ${type} to ${device.name}`)
      setPayload(''); setConfirm(false); state.reload()
    } catch (e) { setError(e instanceof Error ? e.message : 'Command failed') }
    setBusy(false)
  }

  const commands = state.data ?? []

  return (
    <Modal title={`Connect · ${device.name}`} onClose={onClose} wide
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" disabled={busy} onClick={() => void submit()}>{busy ? 'Sending…' : 'Send command'}</Button></>}>
      <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        <Badge tone={isOnline(device.last_seen_at) ? 'ok' : 'default'}>{isOnline(device.last_seen_at) ? 'Online' : 'Offline'}</Badge>
        <Badge tone={device.remote_enabled ? 'accent' : 'default'}>{device.remote_enabled ? 'Remote enabled' : 'Remote off'}</Badge>
        <span className="faint" style={{ fontSize: 12 }}>last seen {formatDateTime(device.last_seen_at)}</span>
      </div>

      {error && <div className="form-error">{error}</div>}
      {sent && <div className="form-error" style={{ background: 'var(--ok-soft)', color: 'var(--ok)' }}>{sent}</div>}

      <div className="row" style={{ alignItems: 'flex-start' }}>
        <Field label="Command">
          <select style={{ width: 'auto' }} value={type} onChange={(e) => { setType(e.target.value); setError(null) }}>
            <option value="project.status">project.status — is it working?</option>
            <option value="preview.open">preview.open — open live preview</option>
            <option value="run.start">run.start — start an agent run</option>
            <option value="run.stop">run.stop — stop the current run</option>
          </select>
        </Field>
        {projects.length > 0 && (
          <Field label="Project">
            <select style={{ width: 'auto' }} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">— default / fallback —</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
      </div>

      {type === 'run.start' && (
        <Field label="Instruction (high-risk, requires confirmation)">
          <textarea value={payload} autoFocus onChange={(e) => setPayload(e.target.value)} placeholder="e.g. Fix the failing build on the login page" />
        </Field>
      )}
      {HIGH_RISK && (
        <label className="row" style={{ marginBottom: 8, cursor: 'pointer' }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
          <span style={{ fontSize: 13 }}>I understand this sends a control command to a teammate's machine</span>
        </label>
      )}

      <div style={{ marginTop: 16 }}>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 8 }}>Recent commands</div>
        {commands.length === 0 ? (
          <div className="muted" style={{ fontSize: 13 }}>No commands yet.</div>
        ) : (
          <table>
            <thead><tr><th>Type</th><th>Status</th><th>Info</th><th>When</th></tr></thead>
            <tbody>
              {commands.map((c) => (
                <tr key={c.id}>
                  <td style={{ fontFamily: 'monospace', fontSize: 12.5 }}>{c.type}</td>
                  <td><Badge tone={c.status === 'done' ? 'ok' : c.status === 'failed' ? 'danger' : c.status === 'running' ? 'accent' : 'default'}>{commandStatusLabel(c.status)}</Badge></td>
                  <td className="muted" style={{ fontSize: 12.5, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.error || (c.status === 'done' ? JSON.stringify(c.result).slice(0, 120) : '')}
                  </td>
                  <td className="faint" style={{ fontSize: 12 }}>{formatDateTime(c.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Modal>
  )
}

/** Subscribe to Postgres changes on `tables` and call reload. Stable across renders. */
function useRealtime(tables: readonly string[], reload: () => void) {
  const reloadRef = useRef(reload)
  reloadRef.current = reload
  const key = tables.join(',')
  useEffect(() => {
    const ch = supabase.channel(`rt-${key}`)
    for (const t of tables) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => reloadRef.current())
    }
    ch.subscribe()
    return () => { void supabase.removeChannel(ch) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}
