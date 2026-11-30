import { useCallback, useEffect, useState } from 'react'
import { IconExternal } from '../icons'
import type { GitAction, GitChange, GitState } from '../../../shared/workspace'
import { useStore, cleanError } from '../store'

export function SourceControl({ projectId, onDiff, onOpen, refreshKey }: {
  projectId: string; onDiff: (path: string, staged: boolean) => void; onOpen: (path: string) => void; refreshKey: number
}) {
  const [state, setState] = useState<GitState | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const refresh = useCallback(async () => {
    try { const next = await window.ventriee.gitStatus(projectId); setState(next); setError('') }
    catch (reason) { setError(cleanError(reason)) }
  }, [projectId])
  useEffect(() => { void refresh(); const timer = setInterval(() => void refresh(), 5000); return () => clearInterval(timer) }, [refresh, refreshKey])
  const run = async (action: GitAction, path?: string, value?: string) => {
    if (busy) return
    if (['checkout', 'branch', 'pull'].includes(action) && useStore.getState().editorDirty) {
      useStore.getState().notify('Save or close unsaved files before changing the working tree.', 'error'); return
    }
    if (action === 'push' && !window.confirm('Push your committed changes to the configured remote?')) return
    setBusy(true)
    try {
      await window.ventriee.gitAction(projectId, action, path, value)
      if (action === 'commit') setMessage('')
      await refresh()
    } catch (reason) { setError(cleanError(reason)) }
    finally { setBusy(false); setMenuOpen(false) }
  }
  const menuItem = (label: string, action: () => void) => <button className="sc-menu-item" role="menuitem" onClick={() => { setMenuOpen(false); action() }}>{label}</button>
  const group = (title: string, changes: GitChange[], staged: boolean) => <section className="sc-group"><h3>{title}<span>{changes.length}</span></h3>
    {changes.map((change) => <div className="sc-file" key={change.path}>
      <button className="sc-path" onClick={() => onDiff(change.path, staged)} title={`${change.originalPath ? `${change.originalPath} → ` : ''}${change.path}`}>
        <b className={`git-${staged ? change.index : change.working}`}>{staged ? change.index : change.working}</b><span>{change.path}</span>
      </button>
      <button className="sc-action" disabled={busy} onClick={() => void run(staged ? 'unstage' : 'stage', change.path)} aria-label={`${staged ? 'Unstage' : 'Stage'} ${change.path}`} title={staged ? 'Unstage' : 'Stage'}>{staged ? '−' : '+'}</button>
      {change.working !== 'D' && change.index !== 'D' ? <button className="sc-action" onClick={() => onOpen(change.path)} aria-label={`Edit ${change.path}`} title="Open file"><IconExternal width={13} height={13} aria-hidden /></button> : null}
      <button className="sc-action" disabled={busy} onClick={() => void run('discard', change.path)} aria-label={`Discard changes to ${change.path}`} title="Discard changes">↶</button>
    </div>)}
  </section>
  return <div className="source-control"><div className="code-section-head"><strong>SOURCE CONTROL</strong><span className="sc-title-actions">
    <span className="sc-menu-wrap"><button className="btn tiny" onClick={() => setMenuOpen((o) => !o)} aria-haspopup="menu" aria-expanded={menuOpen} title="More actions…">⋯</button>
      {menuOpen ? <div className="sc-menu" role="menu">
        {menuItem('Pull', () => void run('pull'))}
        {menuItem('Push', () => void run('push'))}
        {menuItem('Fetch', () => void run('fetch'))}
        {menuItem('Set Remote…', () => { const url = window.prompt('Remote URL', state?.remote ?? ''); if (url) void run('remote', undefined, url) })}
        {menuItem('Create Branch…', () => { const name = window.prompt('New branch name'); if (name) void run('branch', undefined, name) })}
      </div> : null}</span>
    <button className="btn tiny" onClick={() => void refresh()} disabled={busy}>Refresh</button>
  </span></div>
    {error ? <p className="editor-error" role="alert">{error}</p> : null}
    {!state ? <p className="code-empty" role="status">{error ? 'Source Control is unavailable.' : 'Reading repository…'}</p> : !state.repository ? <div className="code-empty"><p>This workspace has no Git repository.</p><button className="btn primary" disabled={busy} onClick={() => void run('init')}>Initialize repository</button></div> : <>
      <div className="sc-commit"><textarea className="textarea" aria-label="Commit message" placeholder="Commit message" value={message} onChange={(e) => setMessage(e.target.value)} disabled={busy} rows={3}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !busy && message.trim() && state.changes.some((c) => c.index !== ' ' && c.index !== '?')) { e.preventDefault(); void run('commit', undefined, message) } }} />
        <button className="btn primary" disabled={busy || !message.trim() || !state.changes.some((c) => c.index !== ' ' && c.index !== '?')} onClick={() => void run('commit', undefined, message)}>{busy ? 'Working…' : 'Commit staged changes'}</button></div>
      {group('STAGED CHANGES', state.changes.filter((c) => c.index !== ' ' && c.index !== '?'), true)}
      {group('CHANGES', state.changes.filter((c) => c.working !== ' '), false)}
      {!state.changes.length ? <p className="code-empty">Working tree clean</p> : null}
      {state.totalChanges ? <p className="tree-note" role="status">Showing {state.changes.length.toLocaleString()} of {state.totalChanges.toLocaleString()} changes. Add generated folders to .gitignore to see the rest.</p> : null}
      <section className="sc-group"><h3>RECENT COMMITS</h3>{state.log.map((entry) => <div className="sc-log" key={entry.hash}><code>{entry.hash}</code><span>{entry.message}</span></div>)}</section>
    </>}
  </div>
}
