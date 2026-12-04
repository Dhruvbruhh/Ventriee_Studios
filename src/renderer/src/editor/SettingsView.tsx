import { useState } from 'react'
import LiquidSlider from '../components/kokonutui/liquid-slider'

interface Settings {
  editorFontSize?: number
  editorTabSize?: number
  editorWordWrap?: boolean
  editorMinimap?: boolean
  editorTheme?: string
  autoSave?: 'off' | 'afterDelay'
  formatOnSave?: boolean
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, Number.isFinite(value) ? value : min))
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="settings-row"><span className="settings-label">{label}{hint ? <small>{hint}</small> : null}</span><span className="settings-control">{children}</span></label>
}

/** A searchable, live-applying settings page in the editor area (V21). */
export function SettingsView({ settings, onChange, onClose }: {
  settings: Settings; onChange: (patch: Partial<Settings>) => void; onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [draft, setDraft] = useState(settings)
  const filter = q.trim().toLowerCase()
  const modified = (Object.keys(draft) as (keyof Settings)[]).some((k) => draft[k] !== settings[k])
  const set = (patch: Partial<Settings>) => { setDraft((d) => ({ ...d, ...patch })); onChange(patch) }
  const rows: Array<{ label: string; hint: string; match: string; node: React.ReactNode }> = [
    {
      label: 'Editor: Font Size', hint: 'Pixels; the editor font', match: 'font',
      node: <LiquidSlider label="Font size" unit="px" min={8} max={32} step={1}
        value={draft.editorFontSize ?? 13}
        onValueChange={(v) => set({ editorFontSize: clamp(v, 8, 32) })} />,
    },
    {
      label: 'Editor: Tab Size', hint: 'Spaces per tab', match: 'tab',
      node: <LiquidSlider label="Tab size" unit="spaces" min={1} max={8} step={1}
        value={draft.editorTabSize ?? 2}
        onValueChange={(v) => set({ editorTabSize: clamp(v, 1, 8) })} />,
    },
    {
      label: 'Editor: Word Wrap', hint: 'Wrap long lines', match: 'wrap',
      node: <input type="checkbox" checked={draft.editorWordWrap ?? false} onChange={(e) => set({ editorWordWrap: e.target.checked })} />,
    },
    {
      label: 'Editor: Minimap', hint: 'Overview scrollbar map', match: 'minimap map',
      node: <input type="checkbox" checked={draft.editorMinimap ?? true} onChange={(e) => set({ editorMinimap: e.target.checked })} />,
    },
    {
      label: 'Editor: Theme', hint: 'Monaco color theme', match: 'theme color',
      node: <select className="select" value={draft.editorTheme ?? 'ventriee'} onChange={(e) => set({ editorTheme: e.target.value })}>
        <option value="ventriee">Ventriee</option><option value="vs-dark">Dark</option><option value="vs">Light</option><option value="hc-black">High contrast</option>
      </select>,
    },
    {
      label: 'Files: Auto Save', hint: 'off or one second after typing', match: 'auto save files',
      node: <select className="select" value={draft.autoSave ?? 'off'} onChange={(e) => set({ autoSave: e.target.value as 'off' | 'afterDelay' })}>
        <option value="off">off</option><option value="afterDelay">afterDelay</option>
      </select>,
    },
    {
      label: 'Files: Format on Save', hint: 'Prettier / language formatter', match: 'format save',
      node: <input type="checkbox" checked={draft.formatOnSave ?? false} onChange={(e) => set({ formatOnSave: e.target.checked })} />,
    },
  ]
  const shown = rows.filter((r) => !filter || r.match.includes(filter) || r.label.toLowerCase().includes(filter))
  return <div className="settings-view" aria-label="Settings">
    <div className="settings-head"><input className="input" autoFocus aria-label="Search settings" placeholder="Search settings" value={q} onChange={(e) => setQ(e.target.value)} />
      {modified ? <span className="badge settings-modified">Modified</span> : null}
      <button className="btn tiny" onClick={onClose}>Close settings</button></div>
    <div className="settings-body">{shown.length ? shown.map((r) => <Field key={r.label} label={r.label} hint={r.hint}>{r.node}</Field>) : <p className="tree-note">No matching settings.</p>}</div>
  </div>
}
