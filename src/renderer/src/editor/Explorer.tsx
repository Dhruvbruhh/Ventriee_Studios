import { useEffect, useState } from 'react'
import { IconChevron, IconClose, IconEdit, IconFolder, IconRefresh } from '../icons'
import { iconFor, useIconTheme } from './fileicons'
import type { FileEntry } from '../../../shared/workspace'

/** A collapsible explorer section header (V14), with hover actions inline on the header line (V15). */
function Section({ title, open, onToggle, children, actions }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode; actions?: React.ReactNode }) {
  return <div className="code-explorer-section">
    <div className="code-section-head">
      <button className="code-section-toggle" onClick={onToggle} aria-expanded={open} title={title}>
        <IconChevron width={12} height={12} aria-hidden style={{ transform: open ? undefined : 'rotate(-90deg)' }} />
        <span>{title}</span>
      </button>
      <span className="code-section-actions" onClick={(e) => e.stopPropagation()}>{actions}</span>
    </div>
    {open ? children : null}
  </div>
}

interface Ctx { x: number; y: number; entry: FileEntry }

interface TreeProps {
  projectId: string; path: string; depth: number; revision: number
  active: string | null
  onOpen: (path: string) => void
  onDoubleOpen?: (path: string) => void
  onCtx: (e: React.MouseEvent, entry: FileEntry) => void
  onRename: (entry: FileEntry) => void
  onTrash: (entry: FileEntry) => void
}

/** One directory level of the tree; children load when the folder is expanded. */
function TreeNode({ projectId, path, depth, revision, active, onOpen, onDoubleOpen, onCtx, onRename, onTrash }: TreeProps) {
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const icons = useIconTheme()
  useEffect(() => {
    let alive = true
    setLoading(true)
    void window.ventriee.filesList(projectId, path).then((files) => { if (alive) { setEntries(files); setError(''); setLoading(false) } })
      .catch(() => { if (alive) { setError('Could not read this folder'); setLoading(false) } })
    return () => { alive = false }
  }, [projectId, path, revision])
  if (loading) return <p className="tree-note" role="status">Loading…</p>
  if (error) return <p className="editor-error" role="alert">{error}</p>
  if (!entries.length) return <p className="tree-note">Empty folder</p>
  return <div role="group">{entries.map((entry) => {
    const isDir = entry.directory
    const isOpen = expanded.has(entry.path)
    const isActive = !isDir && entry.path === active
    return <div key={entry.path}>
      <div className={`file-tree-row${isActive ? ' on' : ''}`} role="treeitem" tabIndex={0} aria-expanded={isDir ? isOpen : undefined} title={entry.path}
        style={{ paddingLeft: depth * 14 + 10, '--guide-left': `${depth * 14 + 8}px` } as React.CSSProperties}
        onClick={() => { if (isDir) setExpanded((old) => { const n = new Set(old); if (n.has(entry.path)) n.delete(entry.path); else n.add(entry.path); return n }); else onOpen(entry.path) }}
        onDoubleClick={() => { if (!isDir) onDoubleOpen?.(entry.path) }}
        onContextMenu={(e) => onCtx(e, entry)}
        onKeyDown={(e) => { if (e.key === 'F2') { e.preventDefault(); onRename(entry) } else if (e.key === 'Delete') { e.preventDefault(); onTrash(entry) } }}>
        {isDir ? <span className="file-glyph"><IconChevron width={12} height={12} aria-hidden style={{ transform: isOpen ? undefined : 'rotate(-90deg)' }} /></span> : <span className="file-glyph" />}
        {iconFor(icons, entry.name, isDir, isOpen) ? <img className="file-icon" src={iconFor(icons, entry.name, isDir, isOpen)} alt="" /> : null}
        <span>{entry.name}</span>
      </div>
      {isDir && isOpen ? <TreeNode projectId={projectId} path={entry.path} depth={depth + 1} revision={revision} active={active} onOpen={onOpen} onDoubleOpen={onDoubleOpen} onCtx={onCtx} onRename={onRename} onTrash={onTrash} /> : null}
    </div>
  })}</div>
}

/** The Explorer sidebar view: collapsible sections, hover icon actions, tree with indent guides and a context menu. */
export function ExplorerView({ project, revision, activePath, openTabs, onOpen, onDoubleOpen, onSelectTab, onCloseTab, onNew, onFolder, onRename, onTrash, onReveal, onCopyPath, onTerminal, onRefresh }: {
  project: { id: string; name: string; path: string }
  revision: number
  activePath: string | null
  openTabs: string[]
  onOpen: (path: string) => void
  onDoubleOpen?: (path: string) => void
  onSelectTab: (path: string) => void
  onCloseTab: (path: string) => void
  onNew: (folder: string) => void
  onFolder: (folder: string) => void
  onRename: (entry: FileEntry) => void
  onTrash: (entry: FileEntry) => void
  onReveal: (entry: FileEntry) => void
  onCopyPath: (path: string) => void
  onTerminal: (entry: FileEntry) => void
  onRefresh: () => void
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({ 'OPEN EDITORS': true, 'FOLDER': true })
  const [ctx, setCtx] = useState<Ctx | null>(null)
  const [treeKey, setTreeKey] = useState(0)
  const icons = useIconTheme()
  const menu = (e: React.MouseEvent, entry: FileEntry) => { e.preventDefault(); e.stopPropagation(); setCtx({ x: Math.min(e.clientX, window.innerWidth - 230), y: e.clientY, entry }) }
  const parentFolder = (entry: FileEntry) => entry.directory ? entry.path : (entry.path.slice(0, entry.path.lastIndexOf('/')) || '')
  const toggleSection = (k: string) => setOpen((o) => ({ ...o, [k]: !(o[k] !== false) }))
  return <div className="code-explorer" aria-label="Explorer">
    <div className="code-explorer-title" title={project.path}>{project.name}</div>
    <Section title="OPEN EDITORS" open={open['OPEN EDITORS'] !== false} onToggle={() => toggleSection('OPEN EDITORS')}>
      {openTabs.length ? openTabs.map((p) => <div className={`open-editor${p === activePath ? ' on' : ''}`} key={p}>
        <button title={p} onClick={() => onSelectTab(p)}>{iconFor(icons, p.split('/').at(-1)!, false) ? <img className="file-icon" src={iconFor(icons, p.split('/').at(-1)!, false)} alt="" /> : null}<span>{p.split('/').at(-1)}</span></button>
        <button className="tab-close" aria-label={`Close ${p}`} onClick={() => onCloseTab(p)}><IconClose width={11} height={11} aria-hidden /></button>
      </div>) : <p className="tree-note">You have not yet opened a file.</p>}
    </Section>
    <Section title="FOLDER" open={open['FOLDER'] !== false} onToggle={() => toggleSection('FOLDER')} actions={<>
      <button className="icon-action" onClick={() => onNew('')} title="New File…" aria-label="New File"><IconEdit width={13} height={13} /></button>
      <button className="icon-action" onClick={() => onFolder('')} title="New Folder…" aria-label="New Folder"><IconFolder width={13} height={13} /></button>
      <button className="icon-action" onClick={() => { setOpen({}); setTreeKey((k) => k + 1) }} title="Collapse All" aria-label="Collapse All"><IconChevron width={13} height={13} style={{ transform: 'rotate(-90deg)' }} /></button>
      <button className="icon-action" onClick={onRefresh} title="Refresh" aria-label="Refresh"><IconRefresh width={13} height={13} /></button>
    </>}>
      <div className="file-tree"><TreeNode key={treeKey} projectId={project.id} path="" depth={0} revision={revision} active={activePath} onOpen={onOpen} onDoubleOpen={onDoubleOpen} onCtx={menu} onRename={onRename} onTrash={onTrash} /></div>
    </Section>
    {ctx ? <div className="ctx-overlay" onClick={() => setCtx(null)} onContextMenu={(e) => { e.preventDefault(); setCtx(null) }}>
      <div className="ctx-menu" style={{ left: ctx.x, top: ctx.y }} onClick={(e) => e.stopPropagation()}>
        <button role="menuitem" onClick={() => { onNew(parentFolder(ctx.entry)); setCtx(null) }}>New File…</button>
        <button role="menuitem" onClick={() => { onFolder(parentFolder(ctx.entry)); setCtx(null) }}>New Folder…</button>
        <button role="menuitem" onClick={() => { onRename(ctx.entry); setCtx(null) }}>Rename…</button>
        <button role="menuitem" onClick={() => { onTrash(ctx.entry); setCtx(null) }}>Delete</button>
        <div className="ctx-sep" />
        <button role="menuitem" onClick={() => { onCopyPath(ctx.entry.path); setCtx(null) }}>Copy Path</button>
        <button role="menuitem" onClick={() => { onReveal(ctx.entry); setCtx(null) }}>Reveal in System Explorer</button>
        <button role="menuitem" onClick={() => { onTerminal(ctx.entry); setCtx(null) }}>Open in Integrated Terminal</button>
      </div>
    </div> : null}
  </div>
}
