import { useCallback, useEffect, useState } from 'react'
import { guard, cleanError } from '../store'

/** The parts graphify names, closest first: "NODE sendMail() [src=src/mail.ts loc=L2 community=x]". */
export const mapHits = (out: string) =>
  [...out.matchAll(/^NODE (.+?) \[src=(.*?) loc=L?(\d*)/gm)].map(([, name, file, line]) => ({ name, where: line ? `${file}:${line}` : file }))

/** The code map of the project: make it, look at it, ask it where something is. */
export function GraphPanel({ projectId, path }: { projectId: string; path: string }) {
  const [status, setStatus] = useState<{ installed: boolean; indexed: boolean; nodes: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [question, setQuestion] = useState('')
  const [found, setFound] = useState<ReturnType<typeof mapHits> | null>(null)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try { setStatus(await window.ventriee.graphifyStatus(projectId)); setError('') }
    catch (reason) { setError(cleanError(reason)) }
  }, [projectId])
  useEffect(() => { void refresh() }, [refresh])

  const build = async () => {
    setBusy(true); setFound(null)
    const result = await guard(() => window.ventriee.graphifyBuild(projectId))
    setBusy(false)
    if (result?.ok === false) setError(result.out)
    await refresh()
  }

  const ask = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!question.trim() || busy) return
    setBusy(true); setError(''); setFound(null)
    const result = await guard(() => window.ventriee.graphifyQuery(projectId, question.trim()))
    setBusy(false)
    if (result) { if (result.ok) setFound(mapHits(result.out)); else setError(result.out) }
  }

  return (
    <div className="graph-panel">
      {error ? <p className="editor-error" role="alert">{error}</p> : null}
      {!status ? <p className="code-empty" role="status">Looking for the map…</p> : !status.indexed ? (
        <div className="code-empty">
          <p>No map of this project yet. It is made on this computer and nothing is sent anywhere. Ventriee also makes it by itself during a build.{status.installed ? '' : ' The first time sets up graphify (about 210 MB).'}</p>
          <button className="btn primary" disabled={busy} onClick={() => void build()}>{busy ? 'Making the map…' : 'Make the map'}</button>
        </div>
      ) : (
        <>
          <p className="graph-row dim">{status.nodes} parts mapped. <button className="btn tiny" onClick={() => void guard(() => window.ventriee.openPath(`${path}/graphify-out/graph.html`))}>See the map</button> <button className="btn tiny" disabled={busy} onClick={() => void build()}>{busy ? 'Rebuilding…' : 'Rebuild'}</button></p>
          <form onSubmit={ask} className="graph-query">
            <input className="input" aria-label="Ask the code map" placeholder="Where is the contact form?" value={question} onChange={(e) => setQuestion(e.target.value)} />
            <button className="btn primary" disabled={busy || !question.trim()}>Ask</button>
          </form>
          {found?.length ? <ul className="graph-found">{found.map((f) => <li key={`${f.name} ${f.where}`}><strong>{f.name}</strong><span>{f.where}</span></li>)}</ul>
            : found ? <p className="graph-row dim">Nothing on the map matches that. Try the name of a page, a button or a file.</p> : null}
        </>
      )}
    </div>
  )
}
