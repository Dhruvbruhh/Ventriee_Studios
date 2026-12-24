import { useCallback, useEffect, useState } from 'react'
import { Modal } from '../shell'
import { cleanError, useStore } from '../store'
import type { MediaJobRequest, MediaJobResult, MediaProviderInfo } from '../../../shared/media'

const EMPTY: MediaJobRequest = {
  path: 'public/media/hero.png',
  modality: 'image',
  width: 1536,
  height: 1024,
  durationSec: null,
  aspectRatio: '3:2',
  prompt: '',
  style: ''
}

/**
 * Creative media production (Part 12). The brief and the capability decision come
 * before any spend: the owner sees exactly what would be produced, by which
 * provider, at what price, and why it cannot be produced yet when it cannot.
 */
export function MediaPanel({ onClose }: { onClose: () => void }) {
  const snapshot = useStore((s) => s.snapshot)
  const project = snapshot?.projects.find((p) => p.id === snapshot.activeProjectId) ?? null
  const [providers, setProviders] = useState<MediaProviderInfo[]>([])
  const [draft, setDraft] = useState<MediaJobRequest>(EMPTY)
  const [result, setResult] = useState<MediaJobResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'brief' | 'generate' | null>(null)

  useEffect(() => {
    window.ventriee.mediaProviders().then(setProviders).catch((e) => setError(cleanError(e)))
  }, [])

  const set = <K extends keyof MediaJobRequest>(key: K, value: MediaJobRequest[K]) => setDraft((d) => ({ ...d, [key]: value }))

  const run = useCallback(async (generate: boolean) => {
    if (!project || busy) return
    setBusy(generate ? 'generate' : 'brief')
    setError('')
    try {
      setResult(await (generate ? window.ventriee.mediaGenerate(project.id, draft) : window.ventriee.mediaBrief(project.id, draft)))
    } catch (e) {
      setError(cleanError(e))
    } finally {
      setBusy(null)
    }
  }, [project, busy, draft])

  const configured = providers.filter((p) => p.capabilities.some((c) => c.produces && p.configured))

  return (
    <Modal title="Creative media" subtitle={project ? `Produce an image, video or audio asset for ${project.name}. The brief is checked before anything is sent.` : 'Open a project to produce media for it.'} onClose={onClose} wide>
      {!project ? <p className="dim text-sm">Select a project first.</p> : (
        <>
          <div className="section-label">Providers</div>
          {providers.length === 0 ? <p className="dim text-sm">Reading the provider list…</p> : (
            <div className="security-list">
              {providers.map((p) => (
                <div className="security-finding" key={p.id}>
                  <div className="security-finding-head">
                    <span className="resource-card-name">{p.label}</span>
                    <span className="dim text-xs">{p.configured ? 'key configured' : p.envKey ? `needs ${p.envKey}` : 'no key needed'}</span>
                  </div>
                  <div className="dim text-xs">
                    {p.capabilities.map((c) => `${c.modality}: ${c.produces ? 'produces' : 'not implemented'}${c.aspectRatios.length ? ` (${c.aspectRatios.join(', ')})` : ''}${c.maxWidth ? `, up to ${c.maxWidth}px` : ''}`).join(' · ')}
                  </div>
                  {p.note ? <div className="text-xs"><strong>Why not:</strong> {p.note}</div> : null}
                </div>
              ))}
            </div>
          )}
          {configured.length === 0 ? (
            <p className="dim text-xs section-note">
              No provider can produce anything yet. Add an OpenAI key in Settings → Connectors for images, or set RUNWAY_API_KEY, LUMA_AGENTS_API_KEY, HIGGSFIELD_API_KEY (<code>key id:secret</code>) or MESHY_API_KEY in the environment for video and 3D. The brief below still works and states why it cannot run.
            </p>
          ) : null}

          <div className="section-label space-above">Job</div>
          <div className="media-form">
            <div className="field wide">
              <label className="field-label">Output path in the project</label>
              <input className="input" aria-label="Output path in the project" value={draft.path} onChange={(e) => set('path', e.target.value)} />
            </div>
            <div className="field wide">
              <label className="field-label">What it should show</label>
              <textarea className="input" aria-label="What it should show" rows={3} value={draft.prompt} onChange={(e) => set('prompt', e.target.value)} placeholder="A long, low-lit lobby with stone columns, evening light through tall windows" />
            </div>
            <div className="field wide">
              <label className="field-label">Visual direction</label>
              <textarea className="input" aria-label="Visual direction" rows={2} value={draft.style} onChange={(e) => set('style', e.target.value)} placeholder="Warm stone and brass, calm, editorial photography" />
            </div>
            <div className="field">
              <label className="field-label">Modality</label>
              <select className="input" aria-label="Modality" value={draft.modality} onChange={(e) => { const m = e.target.value as MediaJobRequest['modality']; setDraft((d) => ({ ...d, modality: m, durationSec: m === 'video' ? d.durationSec ?? 5 : null, path: m === 'video' ? d.path.replace(/\.[a-z0-9]+$/i, '') + '.mp4' : m === '3d' ? d.path.replace(/\.[a-z0-9]+$/i, '') + '.glb' : d.path })) }}>
                {['image', 'video', 'audio', '3d'].map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="field-label">Aspect ratio</label>
              <select className="input" aria-label="Aspect ratio" value={draft.aspectRatio} onChange={(e) => set('aspectRatio', e.target.value)}>
                {['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'].map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="field-label">Width</label>
              <input className="input" aria-label="Width" type="number" value={draft.width} onChange={(e) => set('width', Number(e.target.value))} />
            </div>
            <div className="field">
              <label className="field-label">Height</label>
              <input className="input" aria-label="Height" type="number" value={draft.height} onChange={(e) => set('height', Number(e.target.value))} />
            </div>
            {draft.modality === 'video' ? (
              <div className="field">
                <label className="field-label">Seconds</label>
                <input className="input" aria-label="Seconds" type="number" value={draft.durationSec ?? 5} onChange={(e) => set('durationSec', Number(e.target.value))} />
              </div>
            ) : null}
          </div>

          <div className="resources-toolbar space-above">
            <button className="btn" onClick={() => void run(false)} disabled={Boolean(busy)}>{busy === 'brief' ? 'Checking…' : 'Preview the brief'}</button>
            <button className="btn primary" onClick={() => void run(true)} disabled={Boolean(busy) || !draft.prompt.trim()}>{busy === 'generate' ? 'Producing…' : 'Generate'}</button>
          </div>
          {error ? <p className="err-text text-sm section-note">{error}</p> : null}
          {result ? (
            <>
              {result.path ? <p className="text-sm section-note">Written to <code>{result.path}</code>.</p> : null}
              {result.error ? <p className="err-text text-sm section-note">{result.error}</p> : null}
              <pre className="inset-form text-xs media-brief">{result.brief}</pre>
            </>
          ) : null}
        </>
      )}
    </Modal>
  )
}
