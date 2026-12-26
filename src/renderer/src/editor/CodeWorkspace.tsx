import { useCallback, useEffect, useRef, useState } from 'react'
import { PanelEdge, ResizeHandle, sizeVar, useDragSize } from '../components/Resize'
import { IconBell, IconCheck, IconChevron, IconClock, IconClose, IconCopy, IconEdit, IconFlow, IconFolder, IconGithub, IconGlobe, IconList, IconPlay, IconPuzzle, IconRefresh, IconSearch, IconSettings, IconSpark, IconTrash, IconUsers } from '../icons'
import { monaco, languageFor, editorLanguages } from './monaco'
import { SourceControl } from './SourceControl'
import { findConflicts, resolveConflict } from './conflicts'
import { applyProjectTypes, clearProjectTypes, fileUri } from './intellisense'
import { GraphPanel } from '../components/GraphPanel'
import { AgentChanges } from './AgentChanges'
import { useAttachments } from '../components/Attachments'
import { startLsp, type LspSession, type OutlineSymbol } from './lsp'
import { SYMBOL_KINDS, findSymbols, outlineFor, symbolPath } from './symbols'
import { ExtensionsPanel } from './ExtensionsPanel'
import { GitHubPanel } from './GitHubPanel'
import { KeybindingsModal } from './KeybindingsModal'
import { applyKeybindings, chordOf } from './keybindings'
import { TestsPanel, testAt, useTests } from './TestsPanel'
import { loadExtensions } from './extensions'
import { iconFor, loadIconTheme, useIconTheme } from './fileicons'
import { ExplorerView } from './Explorer'
import { SettingsView } from './SettingsView'

// Icons for activity-bar items live in the renderer; ids, labels and order come from the shared list.
const ACTIVITY_ICONS: Record<string, typeof IconFolder> = {
  files: IconFolder, search: IconSearch, git: IconFlow, debug: IconPlay, extensions: IconPuzzle, tests: IconCheck,
  graph: IconGlobe, agents: IconUsers, outline: IconList, history: IconClock, github: IconGithub, accounts: IconUsers, manage: IconSettings,
}
import { NotebookView } from './NotebookView'
import type { LspStatus } from '../../../shared/catalog'
import { Preview } from '../components/Preview'
import { TerminalView, terminalOutput } from '../components/Terminal'
import { matchProblems, type MatchedProblem } from '../../../shared/problems'
import { Modal } from '../shell'
import { guard, useStore, cleanError } from '../store'
import { twinkle } from '../fx'
import type { CodeChangeResult, ProjectTask, TestResult, DebugBreakpoint, DebugFrame, DebugVariable, FileEntry, SearchResult, TextFile, EditorConfig, GitAction, GitState } from '../../../shared/workspace'
import { fixWhitespace } from '../../../shared/workspace'
import type { Catalog } from '../../../shared/catalog'
import type { Project } from '../../../shared/types'
import { ACTIVITY_BOTTOM_IDS, ACTIVITY_LABELS, ACTIVITY_TOP_IDS, SHORTCUTS, VIEW_LABEL, activityActive, closeTabTargets, nextEol, nextSpecialTab, reorderKeys, shouldReplacePreview, shortcutTableRows } from '../../../shared/vscode'

interface Tab { file: TextFile; model: monaco.editor.ITextModel; saved: string; subscription: monaco.IDisposable; view?: monaco.editor.ICodeEditorViewState | null; readOnly?: boolean; config?: EditorConfig; preview?: boolean }
type Change = CodeChangeResult['changes'][number]
interface Diff { path: string; original: string; modified: string; staged: boolean; label?: string; proposal?: boolean; change?: Change; restore?: string }
interface Proposal { path: string; range: monaco.IRange; versionId: number; replacement: string }
interface Problem { path: string; line: number; column: number; message: string; severity: number }
interface Command { label: string; keys?: string; run: () => void; disabled?: boolean }
/** Editor tabs drag between the main editor and the split pane. */
const TAB_DRAG = 'application/x-ventriee-tab'
const tabDrop = (onDrop: (path: string) => void) => ({
  onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(TAB_DRAG)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' } },
  onDrop: (e: React.DragEvent) => { const path = e.dataTransfer.getData(TAB_DRAG); if (path) { e.preventDefault(); e.stopPropagation(); onDrop(path) } }
})

function DiffView({ diff }: { diff: Diff }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const original = monaco.editor.createModel(diff.original, languageFor(diff.path))
    const modified = monaco.editor.createModel(diff.modified, languageFor(diff.path))
    const editor = monaco.editor.createDiffEditor(host.current!, { automaticLayout: true, readOnly: true, originalEditable: false, renderSideBySide: true, minimap: { enabled: false } })
    editor.setModel({ original, modified })
    return () => { editor.dispose(); original.dispose(); modified.dispose() }
  }, [diff])
  return <div ref={host} className="monaco-surface" aria-label={`Changes in ${diff.path}`} />
}

/** The file's symbols as a tree; the one around the cursor is marked. */
function OutlineTree({ items, current, onOpen, depth = 0 }: { items: OutlineSymbol[]; current?: OutlineSymbol; onOpen: (line: number, column: number) => void; depth?: number }) {
  return <>{items.map((s, i) => <div key={`${s.name}:${s.line}:${i}`}>
    <button className={`outline-row${s === current ? ' on' : ''}`} style={{ paddingLeft: depth * 12 + 6 }} onClick={() => onOpen(s.line, s.column)} title={`${SYMBOL_KINDS[s.kind] ?? ''} · line ${s.line}`}>
      <span className="outline-kind">{(SYMBOL_KINDS[s.kind] ?? '?').slice(0, 3)}</span> {s.name}</button>
    {s.children.length ? <OutlineTree items={s.children} current={current} onOpen={onOpen} depth={depth + 1} /> : null}</div>)}</>
}

/** A debugger variable; one with children expands on click. */
function VariableRow({ v, depth = 0 }: { v: DebugVariable; depth?: number }) {
  const [children, setChildren] = useState<DebugVariable[] | null>(null)
  const toggle = () => { if (children) setChildren(null); else if (v.ref) void window.ventriee.debugVariables(v.ref).then(setChildren, () => setChildren([])) }
  return <>
    <div className="debug-var" style={{ paddingLeft: depth * 12 }}>{v.ref ? <button className="tab-close" aria-expanded={Boolean(children)} aria-label={`Expand ${v.name}`} onClick={toggle}><IconChevron width={10} height={10} aria-hidden style={{ transform: children ? undefined : 'rotate(-90deg)' }} /></button> : null}
      <b>{v.name}</b> <span title={v.value}>{v.value}</span></div>
    {children?.map((c) => <VariableRow key={c.name} v={c} depth={depth + 1} />)}
  </>
}

/** Read-only live view of a terminal slot's captured output (the Output panel). */
function OutputView({ projectId, slot }: { projectId: string; slot: string }) {
  const [text, setText] = useState('')
  useEffect(() => { const timer = setInterval(() => setText(terminalOutput(projectId, slot)), 300); return () => clearInterval(timer) }, [projectId, slot])
  return <pre className="code-problems mono">{text || ' '}</pre>
}

interface MenuItem { label: string; run: () => void; danger?: boolean }
/** A VS Code-style right-click menu, closed by any outside click or blur. */
function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  useEffect(() => {
    const close = () => onClose()
    window.addEventListener('click', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', close)
    return () => { window.removeEventListener('click', close); window.removeEventListener('blur', close); window.removeEventListener('keydown', close) }
  }, [onClose])
  return <div className="vsc-context-menu" style={{ left: x, top: y }} role="menu" onClick={(e) => e.stopPropagation()}>
    {items.map((it) => <button key={it.label} className={it.danger ? 'danger' : ''} role="menuitem" onClick={() => { onClose(); it.run() }}>{it.label}</button>)}
  </div>
}

/** A collapsible sidebar section header, VS Code style (caps title, chevron, hover actions). */
function Section({ title, count, open, onToggle, children, actions }: {
  title: string; count?: number; open: boolean; onToggle: () => void; children?: React.ReactNode; actions?: React.ReactNode
}) {
  return <section className="vsc-section">
    <div className="vsc-section-head"><button className="vsc-section-toggle" onClick={onToggle} aria-expanded={open}>
      <IconChevron width={12} height={12} aria-hidden style={{ transform: open ? undefined : 'rotate(-90deg)' }} />
      <span>{title}</span>{count !== undefined ? <span className="badge">{count}</span> : null}
    </button><span className="vsc-section-actions" onClick={(e) => e.stopPropagation()}>{actions}</span></div>
    {open ? <div className="vsc-section-body">{children}</div> : null}
  </section>
}

export default function CodeWorkspace({ project, visible, onNavigate }: { project: Project; visible: boolean; onNavigate?: (workspace: 'plan' | 'office') => void }) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const tabs = useRef<Map<string, Tab>>(new Map())
  const selected = useRef<string | null>(null)
  const previewKey = useRef<string | null>(null)
  const [active, setActive] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [edits, setRender] = useState(0)
  const [sidebar, setSidebar] = useState<string | null>('files')
  const [versions, setVersions] = useState<Array<{ id: string; time: number; size: number }>>([])
  const tests = useTests(project.id)
  const [panel, setPanel] = useState<'terminal' | 'problems' | 'output' | 'debug' | 'run' | null>(null)
  const [panelFull, setPanelFull] = useState(false)
  const [terms, setTerms] = useState<string[]>(['term-1'])
  const [activeTerm, setActiveTerm] = useState('term-1')
  const [git, setGit] = useState<GitState | null>(null)
  const [gitTick, setGitTick] = useState(0)
  const [sideW, sideDown, sideDragging, sideNudge, sideReset] = useDragSize('.code-workspace > .code-sidebar', 'code-sidebar', 'x', 180, 520)
  const [panelH, panelDown, panelDragging, panelNudge, panelReset] = useDragSize('.code-workspace .code-panel', 'code-panel', 'y', 120, 600)
  /** A command shown running in the Run panel (installs, tasks, tests); a new key starts a fresh shell. */
  const [run, setRun] = useState<{ label: string; command: string; key: number } | null>(null)
  /** A Jupyter notebook opens in the notebook view instead of as JSON. */
  const notebookTab = active?.toLowerCase().endsWith('.ipynb') ? tabs.current.get(active) ?? null : null
  // Freebuff only runs interactively (no prompt flag, no API), so the hand-over is a copied task to paste.
  const openFreebuff = async () => {
    const task = useStore.getState().snapshot?.tasks.find((t) => ['ready', 'rework', 'failed', 'todo'].includes(t.status))
    if (task) await guard(() => navigator.clipboard.writeText(`${task.title}\n\n${task.description}\n\nDone when: ${task.acceptance}`), 'Task copied. Paste it into Freebuff.')
    runInPanel('Freebuff', 'freebuff')
  }
  const runInPanel = (label: string, command: string) => { setRun({ label, command, key: Date.now() }); setPanel('run') }
  /** The panel remembers its last tab, so Ctrl+J reopens the panel where it was (V12). */
  const lastPanel = useRef<'problems' | 'output' | 'debug' | 'terminal'>('problems')
  const openPanel = (p: 'problems' | 'output' | 'debug' | 'terminal' | 'run') => { if (p !== 'run') lastPanel.current = p; setPanel(p) }
  const togglePanel = () => setPanel((open) => (open ? null : lastPanel.current))
  const toggleTerminal = () => setPanel((open) => (open === 'terminal' ? null : 'terminal'))
  const closePanel = () => setPanel(null)
  const [breakpoints, setBreakpoints] = useState<Record<string, DebugBreakpoint[]>>({})
  const [debug, setDebug] = useState<{ status: 'idle' | 'starting' | 'running' | 'paused' | 'exited'; frames: DebugFrame[]; variables: DebugVariable[]; output: string; code?: number; error?: string; threads?: Array<{ id: number; name: string }>; threadId?: number }>({ status: 'idle', frames: [], variables: [], output: '' })
  const [evalText, setEvalText] = useState('')
  const [evalResult, setEvalResult] = useState('')
  const toggleBreakpoint = useRef((_path: string, _line: number) => {})
  const [markerProblems, setProblems] = useState<Problem[]>([])
  const [taskProblems, setTaskProblems] = useState<MatchedProblem[]>([])
  const [taskPick, setTaskPick] = useState<ProjectTask[] | null>(null)
  const [taskQuery, setTaskQuery] = useState('')
  const [palette, setPalette] = useState(false)
  const [branchPick, setBranchPick] = useState(false)
  const [branchNew, setBranchNew] = useState('')
  const [notifOpen, setNotifOpen] = useState(false)
  const toasts = useStore((s) => s.toasts)
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; path: string } | null>(null)
  const [command, setCommand] = useState('')
  const [findText, setFindText] = useState('')
  const [replaceText, setReplaceText] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [wholeWord, setWholeWord] = useState(false)
  const [regex, setRegex] = useState(false)
  const [includeGlob, setIncludeGlob] = useState('')
  const [excludeGlob, setExcludeGlob] = useState('')
  const [found, setFound] = useState<SearchResult | null>(null)
  const [findBusy, setFindBusy] = useState(false)
  const [findError, setFindError] = useState('')
  const [showReplace, setShowReplace] = useState(false)
  const [showGlobs, setShowGlobs] = useState(false)
  const [searchTick, setSearchTick] = useState(0)
  const searchRun = useRef(0)
  const background = useRef(new Set<monaco.editor.ITextModel>())
  const [typesInfo, setTypesInfo] = useState('')
  const loadTypes = useCallback(async () => {
    setTypesInfo('Loading project types…')
    try {
      const types = await window.ventriee.projectTypes(project.id)
      if (!mounted.current) return
      for (const model of applyProjectTypes(project.id, types)) background.current.add(model)
      // Only a project that actually has TypeScript/JavaScript sources advertises the count.
      if (!types.sources.length) { setTypesInfo(''); return }
      const packages = new Set(types.libs.map((l) => l.path.split('/').slice(1, l.path.split('/')[1]?.startsWith('@') ? 3 : 2).join('/'))).size
      setTypesInfo(`TS: ${types.sources.length} files, ${packages} packages${types.truncated ? ' (limit reached)' : ''}`)
    } catch { if (mounted.current) setTypesInfo('') }
  }, [project.id])
  useEffect(() => { void loadTypes() }, [loadTypes])
  const [ask, setAsk] = useState(false)
  const [question, setQuestion] = useState('')
  const attach = useAttachments(project.id)
  const [asking, setAsking] = useState<'ask' | 'edit' | 'change' | null>(null)
  const [changes, setChanges] = useState<Change[]>([])
  const [reply, setReply] = useState<{ answer: string; model: string; path: string } | null>(null)
  const [askError, setAskError] = useState('')
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [selection, setSelection] = useState<[number, number] | null>(null)
  const [preview, setPreview] = useState(false)
  const [diff, setDiff] = useState<Diff | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [cursor, setCursor] = useState({ lineNumber: 1, column: 1 })
  const [create, setCreate] = useState<'file' | 'folder' | 'copy' | null>(null)
  const [moving, setMoving] = useState<FileEntry | null>(null)
  const [newPath, setNewPath] = useState('')
  const [cloneOpen, setCloneOpen] = useState(false)
  const [cloneUrl, setCloneUrl] = useState('')
  const [cloneParent, setCloneParent] = useState('')
  const [quick, setQuick] = useState(false)
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<FileEntry[]>([])
  const [searching, setSearching] = useState(false)
  const recentProjects = useStore((s) => s.snapshot?.projects ?? [])
  const openFolder = async () => {
    const folder = await window.ventriee.pickFolder()
    if (!folder) return
    const name = folder.split(/[\\/]/).pop() || 'Untitled project'
    try { await window.ventriee.createProject({ name, path: folder, description: '', template: 'empty' }) }
    catch (error) { useStore.getState().notify(String(error), 'error') }
  }
  const mounted = useRef(true)
  const chordPending = useRef(false)
  const saving = useRef(false)
  const opening = useRef(0)
  const comparing = useRef(0)
  const changed = useCallback(() => {
    useStore.setState({ editorDirty: [...tabs.current.values()].some((tab) => tab.model.getValue() !== tab.saved) })
    if (mounted.current) setRender((value) => value + 1)
  }, [])
  useEffect(() => {
    mounted.current = true
    const instance = monaco.editor.create(host.current!, { automaticLayout: true, fontFamily: 'Cascadia Code, Consolas, monospace', fontSize: 13,
      minimap: { enabled: true }, padding: { top: 12 }, scrollBeyondLastLine: false, tabSize: 2, model: null, glyphMargin: true, stickyScroll: { enabled: true } })
    editor.current = instance
    const position = instance.onDidChangeCursorPosition((event: { position: { lineNumber: number; column: number } }) => setCursor(event.position))
    const selectionSub = instance.onDidChangeCursorSelection(({ selection: s }) => setSelection(s.isEmpty() ? null : [s.startLineNumber, s.endLineNumber]))
    // Clicking the margin left of the line numbers toggles a breakpoint.
    const margin = instance.onMouseDown((e) => {
      if (e.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN && e.target.position && selected.current) toggleBreakpoint.current(selected.current, e.target.position.lineNumber)
    })
    return () => {
      mounted.current = false; position.dispose(); selectionSub.dispose(); margin.dispose(); instance.dispose()
      for (const tab of tabs.current.values()) { tab.subscription.dispose(); if (!background.current.has(tab.model)) tab.model.dispose() }
      for (const model of background.current) if (!model.isDisposed()) model.dispose()
      background.current.clear(); clearProjectTypes()
      tabs.current.clear(); editor.current = null; useStore.setState({ editorDirty: false })
    }
  }, [])
  const activate = (path: string, focusEditor = true) => {
    const tab = tabs.current.get(path)
    if (!tab) return
    setSpecialTab(null) // a file editor replaces any open Settings / Keyboard Shortcuts tab (V32)
    opening.current++; comparing.current++; setLoading(false)
    const old = selected.current ? tabs.current.get(selected.current) : null
    if (old) old.view = editor.current?.saveViewState()
    selected.current = path; setActive(path); setDiff(null)
    editor.current?.setModel(tab.model)
    editor.current?.updateOptions({ readOnly: Boolean(tab.readOnly) })
    if (tab.view) editor.current?.restoreViewState(tab.view)
    // Opening from the explorer keeps keyboard focus in the tree so F2/Delete work there (VS Code behaviour).
    if (focusEditor) editor.current?.focus()
  }
  const open = async (path: string, focus = true, focusEditor = true) => {
    const request = focus ? ++opening.current : opening.current
    if (tabs.current.has(path)) { if (focus) activate(path, focusEditor); return }
    setLoading(true)
    try {
      const file = await window.ventriee.filesRead(project.id, path)
      if (!mounted.current) return
      if (!tabs.current.has(path)) {
        // A clean preview tab is replaced by the newly opened file (VS Code single-click rule).
        const prevPreview = previewKey.current ? tabs.current.get(previewKey.current) : null
        if (prevPreview && shouldReplacePreview(previewKey.current, path, prevPreview.model.getValue() !== prevPreview.saved)) {
          prevPreview.subscription.dispose(); tabs.current.delete(previewKey.current!)
          if (background.current.has(prevPreview.model)) prevPreview.model.setValue(prevPreview.saved)
          else prevPreview.model.dispose()
          if (previewKey.current === active) editor.current?.setModel(null)
        }
        const uri = fileUri(project.id, path)
        // A project file may already be loaded for the TypeScript service; the tab takes it over.
        const existing = monaco.editor.getModel(uri)
        if (existing && existing.getValue() !== file.text) existing.setValue(file.text)
        const model = existing ?? monaco.editor.createModel(file.text, languageFor(path), uri)
        const tab: Tab = { file, model, saved: model.getValue(), subscription: { dispose() {} }, preview: true }
        previewKey.current = path
        tab.subscription = model.onDidChangeContent(() => { if (tab.preview) { tab.preview = false; if (previewKey.current === path) previewKey.current = null } changed() })
        tabs.current.set(path, tab)
        void window.ventriee.editorConfig(project.id, path).then((config) => {
          const tab = tabs.current.get(path)
          if (!tab || tab.model.isDisposed()) return
          tab.config = config
          tab.model.updateOptions({ ...(config.indentStyle ? { insertSpaces: config.indentStyle === 'space' } : {}), ...(config.indentSize ? { tabSize: config.indentSize, indentSize: config.indentSize } : {}) })
        }, () => {})
      }
      if (focus && request === opening.current) activate(path, focusEditor)
      changed()
    } catch (error) {
      // Over the edit limit: show it read-only instead of refusing (logs, data dumps, generated files).
      const large = /editor limit/.test(String(error)) ? await window.ventriee.filesReadLarge(project.id, path).catch(() => null) : null
      if (large && mounted.current && !tabs.current.has(path)) {
        const model = monaco.editor.createModel(large.text, languageFor(path), fileUri(project.id, path))
        tabs.current.set(path, { file: { path, text: '', version: '', bom: false }, model, saved: model.getValue(), subscription: { dispose() {} }, readOnly: true })
        if (focus && request === opening.current) activate(path, focusEditor)
        changed()
        useStore.getState().notify(`${path} is ${(large.size / 1048576).toFixed(1)} MB, so it opened read-only${large.truncated ? ' (first 10 MB)' : ''}.`, 'info')
      } else useStore.getState().notify(String(error), 'error')
    }
    finally { if (mounted.current && request === opening.current) setLoading(false) }
  }
  // Language servers for the languages in the catalog (Python, Go, Rust, C/C++, …), when installed.
  const lspSession = useRef<LspSession | null>(null)
  const [lspStatus, setLspStatus] = useState<Record<string, LspStatus>>({})
  const openRef = useRef(open)
  openRef.current = open
  useEffect(() => {
    let alive = true
    let session: LspSession | null = null
    void startLsp(project, {
      adopt: async (path) => { await openRef.current(path, false); return tabs.current.get(path)?.model ?? null },
      onStatus: (language, status) => { if (alive) setLspStatus((all) => ({ ...all, [language]: status })) }
    }).then((s) => { if (alive) { session = s; lspSession.current = s } else s.dispose() }).catch(() => {})
    return () => { alive = false; session?.dispose(); lspSession.current = null }
  }, [project.id, project.path])
  useEffect(() => {
    // Go to definition into another project file opens it in a tab.
    const opener = monaco.editor.registerEditorOpener({ openCodeEditor: (_source, resource, selection) => {
      if (resource.scheme !== 'inmemory' || resource.authority !== project.id.toLowerCase()) return false
      const at = selection && 'startLineNumber' in selection ? selection : selection && 'lineNumber' in selection ? { startLineNumber: selection.lineNumber, startColumn: selection.column } : null
      void openAt(resource.path.slice(1), at?.startLineNumber ?? 1, at?.startColumn ?? 1)
      return true
    } })
    return () => opener.dispose()
  }, [project.id])
  const openAt = async (path: string, line: number, column: number) => {
    await open(path)
    if (selected.current !== path || !editor.current) return
    editor.current.setPosition({ lineNumber: line, column })
    editor.current.revealLineInCenter(line)
    editor.current.focus()
  }
  // Search runs as you type (debounced 300 ms), sharing the UI toggles (V28).
  useEffect(() => {
    if (sidebar !== 'search') return
    const query = findText.trim()
    if (!query) { setFound(null); setFindError(''); return }
    const run = ++searchRun.current
    setFindBusy(true); setFindError('')
    const timer = setTimeout(() => {
      void window.ventriee.filesSearch(project.id, query, { matchCase, wholeWord, regex, include: includeGlob, exclude: excludeGlob })
        .then((result) => { if (mounted.current && run === searchRun.current) setFound(result) })
        .catch((error) => { if (mounted.current && run === searchRun.current) { setFound(null); setFindError(cleanError(error)) } })
        .finally(() => { if (mounted.current && run === searchRun.current) setFindBusy(false) })
    }, 300)
    return () => clearTimeout(timer)
  }, [sidebar, findText, matchCase, wholeWord, regex, includeGlob, excludeGlob, searchTick, project.id])
  /** The search pattern as a RegExp, sharing the UI toggles. Throws on an invalid pattern. */
  const searchRegex = () => regex
    ? new RegExp(findText, matchCase ? '' : 'i')
    : new RegExp((wholeWord ? '\\b' : '') + findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (wholeWord ? '\\b' : ''), matchCase ? '' : 'i')
  /** Replace matches in open tabs. `all`: everywhere, else only the active tab. Each edit is undoable. */
  const applyReplace = (all: boolean) => {
    if (!findText || !found) return
    let re: RegExp
    try { re = searchRegex() } catch { return }
    const targets = all ? [...tabs.current.keys()].filter((p) => found.hits.some((h) => h.path === p)) : (active ? [active] : [])
    for (const path of targets) {
      const tab = tabs.current.get(path)
      if (!tab || tab.model.isDisposed()) continue
      const next = tab.model.getValue().replace(re, () => replaceText)
      if (next === tab.model.getValue()) continue
      tab.model.pushStackElement()
      tab.model.pushEditOperations([], [{ range: tab.model.getFullModelRange(), text: next }], () => null)
      tab.model.pushStackElement()
    }
    changed()
  }
  /** Replace matches across every project file (not just open tabs), with a count confirm (V28). */
  const replaceAll = async () => {
    if (!findText.trim() || !found) return
    try { searchRegex() } catch { return }
    const fileCount = grouped.length
    const matchCount = found.hits.length
    if (!window.confirm(`Replace ${matchCount} match${matchCount === 1 ? '' : 'es'} in ${fileCount} file${fileCount === 1 ? '' : 's'}?`)) return
    try {
      const done = await window.ventriee.filesReplaceAll(project.id, findText, replaceText, { matchCase, wholeWord, regex, include: includeGlob, exclude: excludeGlob })
      if (!mounted.current) return
      useStore.getState().notify(`Replaced ${done.replacements} occurrence${done.replacements === 1 ? '' : 's'} across ${done.files} file${done.files === 1 ? '' : 's'}.`, 'info')
      setRevision((v) => v + 1)
      searchRun.current++; setFound(null); setReplaceText(''); setSearchTick((t) => t + 1)
    } catch (error) { useStore.getState().notify(cleanError(error), 'error') }
  }
  const guardTree = (action: GitAction) => {
    if (['checkout', 'branch', 'pull'].includes(action) && useStore.getState().editorDirty) {
      useStore.getState().notify('Save or close unsaved files before changing the working tree.', 'error'); return false
    }
    return true
  }
  const gitAction = async (action: GitAction, value?: string) => {
    if (!guardTree(action) || busy) return
    if (action === 'push' && !window.confirm('Push your committed changes to the configured remote?')) return
    try { await window.ventriee.gitAction(project.id, action, undefined, value); setGitTick((t) => t + 1) }
    catch (error) { useStore.getState().notify(cleanError(error), 'error') }
  }
  const switchBranch = (name: string) => { if (guardTree('checkout')) void gitAction('checkout', name).then(() => setBranchPick(false)) }
  const createBranch = (name: string) => { if (guardTree('branch')) void gitAction('branch', name).then(() => { setBranchPick(false); setBranchNew('') }) }
  /** Open tabs inside a file or folder; refuses when one has unsaved edits, so a move or delete never loses them. */
  const tabsUnder = (entry: FileEntry): string[] | null => {
    const hit = [...tabs.current.keys()].filter((p) => p === entry.path || (entry.directory && p.startsWith(`${entry.path}/`)))
    const dirty = hit.find((p) => { const t = tabs.current.get(p)!; return t.model.getValue() !== t.saved })
    if (dirty) { useStore.getState().notify(`Save or close ${dirty} first: it has unsaved edits.`, 'error'); return null }
    return hit
  }
  const trash = async (entry: FileEntry) => {
    const openTabs = tabsUnder(entry)
    if (!openTabs || !window.confirm(`Move ${entry.path} to the Recycle Bin?`)) return
    const done = await guard(() => window.ventriee.filesTrash(project.id, entry.path), `${entry.path} moved to the Recycle Bin`)
    if (done === null) return
    for (const path of openTabs) close(path)
    setRevision((v) => v + 1)
  }
  const move = async (entry: FileEntry, to: string) => {
    const openTabs = tabsUnder(entry)
    if (!openTabs) return false
    const done = await guard(() => window.ventriee.filesRename(project.id, entry.path, to))
    if (done === null) return false
    const wasActive = active
    for (const path of openTabs) close(path)
    // The file (or the active file inside a moved folder) reopens at its new path.
    if (!entry.directory && openTabs.length) void open(to)
    else if (entry.directory && wasActive && openTabs.includes(wasActive)) void open(`${to}${wasActive.slice(entry.path.length)}`)
    setRevision((v) => v + 1)
    return true
  }
  const showProposal = (p: Proposal) => {
    const tab = tabs.current.get(p.path)
    if (!tab || tab.model.isDisposed()) return
    const original = tab.model.getValue()
    const start = tab.model.getOffsetAt({ lineNumber: p.range.startLineNumber, column: p.range.startColumn })
    const end = tab.model.getOffsetAt({ lineNumber: p.range.endLineNumber, column: p.range.endColumn })
    setDiff({ path: p.path, original, modified: original.slice(0, start) + p.replacement + original.slice(end), staged: false, label: 'Agent proposal: current (left) / proposed (right)', proposal: true })
  }
  const askAgent = async (mode: 'ask' | 'edit') => {
    const path = active
    const tab = path ? tabs.current.get(path) : null
    if (!path || !tab || !editor.current || !question.trim() || asking) return
    const picked = editor.current.getSelection()
    const range = picked && !picked.isEmpty() ? picked : tab.model.getFullModelRange()
    const versionId = tab.model.getAlternativeVersionId()
    setAsking(mode); setAskError(''); setReply(null); setProposal(null)
    try {
      const result = await window.ventriee.codeAsk(project.id, { path, code: tab.model.getValueInRange(range), question, mode, images: attach.paths,
        ...(picked && !picked.isEmpty() ? { startLine: range.startLineNumber, endLine: range.endLineNumber } : {}) })
      if (!mounted.current) return
      setReply({ answer: result.answer, model: result.model, path })
      if (result.replacement !== null) {
        const next = { path, range: { startLineNumber: range.startLineNumber, startColumn: range.startColumn, endLineNumber: range.endLineNumber, endColumn: range.endColumn }, versionId, replacement: result.replacement }
        setProposal(next); showProposal(next)
      }
    } catch (error) {
      if (mounted.current) setAskError(cleanError(error))
    } finally { if (mounted.current) setAsking(null) }
  }
  const acceptProposal = () => {
    const tab = proposal ? tabs.current.get(proposal.path) : null
    if (!proposal || !tab || tab.model.isDisposed()) return
    if (tab.model.getAlternativeVersionId() !== proposal.versionId) { setAskError('The file changed after you asked, so this edit may not fit any more. Ask again.'); return }
    // An undoable edit in the open buffer; it reaches disk only when the owner saves.
    tab.model.pushStackElement()
    tab.model.pushEditOperations([], [{ range: proposal.range, text: proposal.replacement }], () => null)
    tab.model.pushStackElement()
    setProposal(null); setDiff(null); activate(proposal.path); changed()
  }
  const askChange = async (request = question) => {
    if (!request.trim() || asking) return
    // Open tabs are the agent's context, the file being looked at first.
    const paths = [...new Set([...(active ? [active] : []), ...tabs.current.keys()])]
    setAsking('change'); setAskError(''); setReply(null); setProposal(null); setChanges([])
    try {
      const result = await window.ventriee.codeChange(project.id, { request, paths, images: attach.paths })
      if (!mounted.current) return
      setReply({ answer: result.answer, model: result.model, path: `${result.changes.length} file${result.changes.length === 1 ? '' : 's'}` })
      setChanges(result.changes)
      if (result.changes[0]) showChange(result.changes[0])
    } catch (error) {
      if (mounted.current) setAskError(cleanError(error))
    } finally { if (mounted.current) setAsking(null) }
  }
  const showChange = (c: Change) => setDiff({ path: c.path, original: c.original, modified: c.text, staged: false,
    label: c.created ? 'New file proposed by the agent' : 'Agent change: current (left) / proposed (right)', change: c })
  const dropChange = (c: Change) => { setChanges((list) => list.filter((x) => x !== c)); setDiff((d) => (d?.change === c ? null : d)) }
  /** Puts one proposed file into an editor tab as an undoable, unsaved edit. */
  const acceptChange = async (c: Change) => {
    if (c.created && (await guard(() => window.ventriee.filesCreate(project.id, c.path, false))) === null) return false
    await open(c.path)
    const tab = tabs.current.get(c.path)
    if (!tab || tab.model.isDisposed()) { setAskError(`Could not open ${c.path} to apply the change.`); return false }
    if (tab.model.getValue() !== c.original && tab.model.getValue() !== '') {
      setAskError(`${c.path} changed after you asked, so this change may not fit any more. Ask again.`); return false
    }
    tab.model.pushStackElement()
    tab.model.pushEditOperations([], [{ range: tab.model.getFullModelRange(), text: c.text }], () => null)
    tab.model.pushStackElement()
    dropChange(c); changed()
    return true
  }
  const acceptAll = async () => { for (const c of [...changes]) if (!(await acceptChange(c))) break }
  /** Replace a tab's text as one undoable edit, keeping the cursor where it was. */
  const rewrite = (model: monaco.editor.ITextModel, text: string) => {
    const selections = editor.current?.getModel() === model ? editor.current.getSelections() : null
    model.pushStackElement()
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text }], () => selections)
    model.pushStackElement()
  }
  /** Format on save (when on), then the .editorconfig rules, as edits the owner can undo. */
  const tidy = async (tab: Tab) => {
    if (useStore.getState().snapshot?.settings.formatOnSave) {
      const before = tab.model.getValue()
      let formatted: string | null = before
      try { formatted = await window.ventriee.toolsFormat(project.id, tab.file.path, before) } catch (error) { useStore.getState().notify(cleanError(error), 'error') }
      if (tab.model.isDisposed()) return
      if (formatted === null) { if (tab.file.path === selected.current) await editor.current?.getAction('editor.action.formatDocument')?.run() }
      else if (formatted !== before && tab.model.getValue() === before) rewrite(tab.model, formatted)
    }
    const config = tab.config
    if (!config || tab.model.isDisposed()) return
    const text = tab.model.getValue()
    const fixed = fixWhitespace(text, config)
    if (fixed !== text) rewrite(tab.model, fixed)
    const want = config.endOfLine === 'crlf' ? monaco.editor.EndOfLineSequence.CRLF : config.endOfLine === 'lf' ? monaco.editor.EndOfLineSequence.LF : null
    if (want !== null && tab.model.getEndOfLineSequence() !== want) tab.model.pushEOL(want)
  }
  /** `auto` saves the text as typed: formatting and whitespace rules mid-typing would move the cursor (VS Code skips them too). */
  const save = async (all = false, auto = false) => {
    if (saving.current) return
    saving.current = true; setBusy(true)
    let current = ''
    try {
      const targets = all ? [...tabs.current.values()] : active && tabs.current.has(active) ? [tabs.current.get(active)!] : []
      for (const tab of targets) {
        // Ctrl+S on the current file tidies it even when auto save already wrote it.
        if (tab.readOnly || ((auto || all) && tab.model.getValue() === tab.saved)) continue
        current = tab.file.path
        if (!auto) await tidy(tab)
        if (tab.model.isDisposed()) continue
        const text = tab.model.getValue()
        if (text === tab.saved) continue
        const result = await window.ventriee.filesSave(project.id, { ...tab.file, text })
        if (!mounted.current || tab.model.isDisposed()) continue
        tab.file = result; tab.saved = text
        setConflict((path) => path === current ? null : path)
      }
      changed(); setRevision((value) => value + 1)
      if (!auto) twinkle(document.querySelector('.code-tab.on'))
    } catch (error) {
      if (/changed on disk/i.test(String(error)) && tabs.current.has(current)) { setConflict(current); if (current !== selected.current) activate(current) }
      else useStore.getState().notify(String(error), 'error')
    }
    finally { saving.current = false; if (mounted.current) setBusy(false) }
  }
  const reload = async () => {
    const tab = active ? tabs.current.get(active) : null
    if (!tab || (tab.saved !== tab.model.getValue() && !window.confirm('Discard your unsaved edits and reload this file from disk?'))) return
    const file = await guard(() => window.ventriee.filesRead(project.id, active!))
    if (file && mounted.current && !tab.model.isDisposed()) { tab.file = file; tab.model.setValue(file.text); tab.saved = tab.model.getValue(); setConflict(null); changed() }
  }
  const compareWithDisk = async () => {
    const tab = conflict ? tabs.current.get(conflict) : null
    const disk = tab ? await guard(() => window.ventriee.filesRead(project.id, tab.file.path)) : null
    if (tab && disk && mounted.current && !tab.model.isDisposed()) setDiff({ path: tab.file.path, original: disk.text, modified: tab.model.getValue(), staged: false, label: 'On disk (left) / your draft (right)' })
  }
  const close = (path: string) => {
    if (saving.current) return
    const tab = tabs.current.get(path)!
    if (tab.saved !== tab.model.getValue() && !window.confirm(`Discard unsaved edits to ${path}?`)) return
    if (path === active) editor.current?.setModel(null)
    tab.subscription.dispose(); tabs.current.delete(path)
    if (previewKey.current === path) previewKey.current = null
    // Background models stay for the TypeScript service, back at the saved text.
    if (background.current.has(tab.model)) tab.model.setValue(tab.saved)
    else tab.model.dispose()
    if (path === conflict) setConflict(null)
    if (path === active) {
      const next = [...tabs.current.keys()].at(-1)
      if (next) activate(next); else { selected.current = null; setActive(null); setDiff(null) }
    }
    changed()
  }
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (!useStore.getState().editorDirty) return
      if (!window.confirm('Discard unsaved code edits and close this window?')) { event.preventDefault(); event.returnValue = '' }
    }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [])
  useEffect(() => {
    if (!visible) return
    const keys = (event: KeyboardEvent) => {
      // Owner shortcuts for studio commands ("studio:<palette label>").
      const chord = chordOf(event)
      const own = chord ? keybindings.find((b) => b.key === chord && b.command.startsWith('studio:')) : undefined
      const target = own ? commands.find((c) => c.label === own.command.slice(7) && !c.disabled) : undefined
      if (target) { event.preventDefault(); target.run(); return }
      // F1 opens the command palette; F5 continues when paused, else starts debugging.
      if (event.key === 'F1' && !event.ctrlKey && !event.metaKey) { event.preventDefault(); setCommand(''); setPalette(true); return }
      if (event.key === 'F5' && !event.ctrlKey && !event.metaKey) { event.preventDefault(); if (debug.status === 'paused') debugCommand('continue'); else if (!debugLive) void startDebug(); return }
      // Ctrl+K then Ctrl+S opens the keyboard-shortcuts page (VS Code chord).
      if (chordPending.current) { chordPending.current = false; if (event.key.toLowerCase() === 's') { event.preventDefault(); setSpecialTab(nextSpecialTab(specialTab, 'open-keys')); return } }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !event.shiftKey) { chordPending.current = true; event.preventDefault(); return }
      if (!(event.ctrlKey || event.metaKey)) return
      const key = event.key.toLowerCase()
      if (key === 's') { event.preventDefault(); void save(event.shiftKey) }
      else if (key === 'b' && !event.shiftKey) { event.preventDefault(); setSidebar((cur) => (cur ? null : 'files')) }
      else if (key === 'j' && !event.shiftKey) { event.preventDefault(); togglePanel() }
      else if (key === 'w' && !event.shiftKey) { event.preventDefault(); if (specialTab) setSpecialTab(nextSpecialTab(specialTab, 'close')); else if (active) close(active) }
      else if (event.key === 'Tab') { event.preventDefault(); cycleTab() }
      else if (key === 'p' && event.shiftKey) { event.preventDefault(); setCommand(''); setPalette(true) }
      else if (key === 'p') { event.preventDefault(); setQuick(true) }
      else if (key === 'e' && event.shiftKey) { event.preventDefault(); setSidebar('files') }
      else if (key === 'g' && event.shiftKey) { event.preventDefault(); setSidebar('git') }
      else if (key === 'd' && event.shiftKey) { event.preventDefault(); setPanel('debug'); setSidebar(null) }
      else if (key === 'x' && event.shiftKey) { event.preventDefault(); setSidebar('extensions') }
      else if (event.key === ',') { event.preventDefault(); setSpecialTab(nextSpecialTab(specialTab, 'toggle-settings')) }
      else if (key === 't' && !event.shiftKey) { event.preventDefault(); setSymbolQuery(''); setSymbolPick(true) }
      else if (event.key === '\\') { event.preventDefault(); setSplitPath((s) => (s ? null : selected.current)) }
      else if (key === 'f' && event.shiftKey) { event.preventDefault(); setSidebar('search') }
      else if (event.key === '`' || event.code === 'Backquote') { event.preventDefault(); toggleTerminal() }
    }
    window.addEventListener('keydown', keys, true)
    return () => window.removeEventListener('keydown', keys, true)
  })
  useEffect(() => {
    if (!quick) return
    let alive = true; setSearching(true)
    const timer = setTimeout(() => {
      void window.ventriee.filesFind(project.id, query).then((files) => { if (alive) { setMatches(files); setSearching(false) } }).catch(() => { if (alive) { setMatches([]); setSearching(false) } })
    }, 150)
    return () => { alive = false; clearTimeout(timer) }
  }, [quick, query, project.id])
  useEffect(() => {
    if (!visible) return
    const timer = setInterval(() => {
      setRevision((value) => value + 1)
      const tab = selected.current ? tabs.current.get(selected.current) : null
      if (tab && !tab.readOnly && !saving.current) {
        void window.ventriee.filesRead(project.id, tab.file.path).then((file) => {
          if (!mounted.current || saving.current || tab.model.isDisposed() || tab.file.version === file.version) return
          // An agent changed the file under unsaved edits: say so now, not at the next save.
          if (tab.saved !== tab.model.getValue()) setConflict(tab.file.path)
          else {
            tab.file = file; tab.model.setValue(file.text); tab.saved = tab.model.getValue(); changed()
          }
        }).catch(() => {})
      }
    }, 5000)
    return () => clearInterval(timer)
  }, [project.id, visible, changed])
  const completionModel = useStore((s) => s.snapshot?.settings.completionModel ?? '')
  const editorTheme = useStore((s) => s.snapshot?.settings.editorTheme ?? 'ventriee')
  const keybindings = useStore((s) => s.snapshot?.settings.keybindings) ?? []
  const keybindingKey = JSON.stringify(keybindings)
  useEffect(() => { const rules = applyKeybindings(keybindings); return () => rules.dispose() }, [keybindingKey])
  const editorFontSize = useStore((s) => s.snapshot?.settings.editorFontSize ?? 13)
  const editorTabSize = useStore((s) => s.snapshot?.settings.editorTabSize ?? 2)
  const editorWordWrap = useStore((s) => s.snapshot?.settings.editorWordWrap ?? false)
  const editorMinimap = useStore((s) => s.snapshot?.settings.editorMinimap ?? true)
  useEffect(() => {
    editor.current?.updateOptions({ fontSize: editorFontSize, tabSize: editorTabSize, wordWrap: editorWordWrap ? 'on' : 'off', minimap: { enabled: editorMinimap } } as monaco.editor.IEditorOptions)
  }, [editorFontSize, editorTabSize, editorWordWrap, editorMinimap])
  // Settings and Keyboard Shortcuts are "special" tabs in the editor area (V27). A single state
  // holds which one is open, so at most one renders and file editors never co-render with one (V32).
  const [specialTab, setSpecialTab] = useState<'settings' | 'keys' | null>(null)
  const vimMode = useStore((s) => s.snapshot?.settings.vimMode ?? false)
  const autoSave = useStore((s) => s.snapshot?.settings.autoSave ?? 'off')
  const formatOnSave = useStore((s) => s.snapshot?.settings.formatOnSave ?? false)
  // Auto save: a second after the last edit, while no save is running and no file is in conflict with the disk.
  useEffect(() => {
    if (autoSave !== 'afterDelay' || conflict || ![...tabs.current.values()].some((t) => !t.readOnly && t.model.getValue() !== t.saved)) return
    const timer = setTimeout(() => void save(true, true), 1000)
    return () => clearTimeout(timer)
  }, [edits, autoSave, conflict])
  const vimStatus = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!vimMode || !editor.current || !vimStatus.current) return
    let vim: { dispose(): void } | null = null
    let alive = true
    void import('monaco-vim').then(({ initVimMode }) => { if (alive && editor.current && vimStatus.current) vim = initVimMode(editor.current, vimStatus.current) })
    return () => { alive = false; vim?.dispose(); if (vimStatus.current) vimStatus.current.textContent = '' }
  }, [vimMode])
  useEffect(() => { void loadExtensions(editorTheme) }, [editorTheme])
  const iconThemeId = useStore((s) => s.snapshot?.settings.iconTheme ?? '')
  const terminalShell = useStore((s) => s.snapshot?.settings.terminalShell ?? 'default')
  const [shellList, setShellList] = useState<Array<{ id: string; label: string }>>([])
  useEffect(() => { void window.ventriee.termShells().then(setShellList, () => {}) }, [])
  useEffect(() => {
    if (!visible) return
    let alive = true
    void window.ventriee.gitStatus(project.id).then((s) => { if (alive) setGit(s) }).catch(() => {})
    return () => { alive = false }
  }, [project.id, gitTick, visible])
  useEffect(() => { void loadIconTheme(iconThemeId) }, [iconThemeId])
  const icons = useIconTheme()
  useEffect(() => {
    if (!completionModel) return
    // Ghost-text completions (Tab accepts). Waits for a pause in typing; a newer keystroke cancels the request.
    const provider = monaco.languages.registerInlineCompletionsProvider('*', {
      provideInlineCompletions: async (model, position, _context, token) => {
        if (model.uri.authority !== project.id.toLowerCase()) return { items: [] }
        await new Promise((resolve) => setTimeout(resolve, 300))
        if (token.isCancellationRequested) return { items: [] }
        const all = model.getValue()
        const offset = model.getOffsetAt(position)
        const text = await window.ventriee.codeComplete(project.id, { path: model.uri.path.slice(1), language: model.getLanguageId(),
          prefix: all.slice(Math.max(0, offset - 4000), offset), suffix: all.slice(offset, offset + 1500) }).catch(() => '')
        if (!text || token.isCancellationRequested) return { items: [] }
        return { items: [{ insertText: text, range: new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column) }] }
      },
      disposeInlineCompletions: () => {}
    })
    return () => provider.dispose()
  }, [completionModel, project.id])
  useEffect(() => {
    // Monaco's own diagnostics (TypeScript, JSON, CSS, HTML) for the files open in tabs.
    const update = () => {
      const open = new Set([...tabs.current.values()].map((tab) => tab.model.uri.toString()))
      setProblems(monaco.editor.getModelMarkers({}).filter((m) => open.has(m.resource.toString())).slice(0, 500)
        .map((m) => ({ path: m.resource.path.slice(1), line: m.startLineNumber, column: m.startColumn, message: m.message, severity: m.severity })))
    }
    const subscription = monaco.editor.onDidChangeMarkers(update)
    update()
    return () => subscription.dispose()
  }, [])
  const openDiff = async (path: string, staged: boolean) => {
    const request = ++comparing.current
    opening.current++; setLoading(false)
    const result = await guard(() => window.ventriee.gitDiff(project.id, path, staged))
    if (result && mounted.current && request === comparing.current) setDiff({ ...result, staged })
  }
  // Gutter marks: how the saved file differs from the last commit. Refreshed with the explorer tick and on save.
  const gutter = useRef<monaco.editor.IEditorDecorationsCollection | null>(null)
  useEffect(() => {
    if (!active || !editor.current) return
    let alive = true
    void window.ventriee.gitLineChanges(project.id, active).then((ranges) => {
      if (!alive || selected.current !== active || !editor.current) return
      gutter.current?.clear()
      gutter.current = editor.current.createDecorationsCollection(ranges.map((r) => ({
        range: new monaco.Range(r.start, 1, r.end, 1),
        options: { isWholeLine: true, linesDecorationsClassName: `gutter-${r.kind}`, overviewRuler: { color: getComputedStyle(document.documentElement).getPropertyValue(r.kind === 'added' ? '--ok' : r.kind === 'deleted' ? '--err' : '--info').trim(), position: monaco.editor.OverviewRulerLane.Left } }
      })))
    }).catch(() => { gutter.current?.clear() })
    return () => { alive = false }
  }, [active, revision, project.id])
  // Blame for the line the cursor rests on; only for a saved buffer, where line numbers match the commit.
  const [blame, setBlame] = useState('')
  useEffect(() => {
    setBlame('')
    const current = active ? tabs.current.get(active) : null
    if (!active || !current || current.model.getValue() !== current.saved) return
    let alive = true
    const timer = setTimeout(() => {
      void window.ventriee.gitBlame(project.id, active, cursor.lineNumber).then((b) => {
        if (!alive || !b) return
        const days = b.time ? Math.round((Date.now() - b.time) / 86_400_000) : -1
        setBlame(`${b.author}${days >= 0 ? `, ${days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`}` : ''} · ${b.summary}`)
      }).catch(() => {})
    }, 500)
    return () => { alive = false; clearTimeout(timer) }
  }, [active, cursor.lineNumber, revision, project.id])
  // ---------- debugger ----------
  const debugLive = debug.status === 'running' || debug.status === 'paused' || debug.status === 'starting'
  const updateBreakpoints = (path: string, change: (list: DebugBreakpoint[]) => DebugBreakpoint[]) => setBreakpoints((all) => {
    const next = change(all[path] ?? []).sort((a, b) => a.line - b.line)
    if (debugLive) void window.ventriee.debugBreakpoints(path, next).catch(() => {})
    return { ...all, [path]: next }
  })
  toggleBreakpoint.current = (path, line) => updateBreakpoints(path, (list) => list.some((b) => b.line === line) ? list.filter((b) => b.line !== line) : [...list, { line }])
  useEffect(() => window.ventriee.onDebug((e) => {
    if (!mounted.current) return
    if (e.type === 'output') setDebug((d) => ({ ...d, output: (d.output + e.text).slice(-40_000) }))
    else if (e.type === 'running') setDebug((d) => ({ ...d, status: 'running', frames: [], variables: [] }))
    else if (e.type === 'exited') setDebug((d) => ({ ...d, status: 'exited', code: e.code, frames: [], variables: [] }))
    else if (e.type === 'paused') {
      setDebug((d) => ({ ...d, status: 'paused', frames: e.frames, variables: e.variables, threads: e.threads, threadId: e.threadId }))
      setEvalResult('')
      const top = e.frames.find((f) => !f.internal)
      if (top) void openAt(top.path, top.line, top.column)
    }
  }), [])
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  useEffect(() => { void window.ventriee.toolCatalog().then(setCatalog).catch(() => {}) }, [])
  const [launchConfigs, setLaunchConfigs] = useState<Array<{ name: string; type: string }>>([])
  const [launchConfig, setLaunchConfig] = useState('')
  useEffect(() => { if (panel === 'debug') void window.ventriee.debugConfigs(project.id).then(setLaunchConfigs).catch(() => setLaunchConfigs([])) }, [panel, project.id])
  const activeLanguageId = active ? tabs.current.get(active)?.model.getLanguageId() ?? '' : ''
  const debuggerSpec = catalog?.debuggers.find((d) => d.languages.includes(activeLanguageId))
  const debuggable = ['javascript', 'typescript'].includes(activeLanguageId) || Boolean(debuggerSpec)
  const startDebug = async () => {
    if (!launchConfig && !active) return
    if (!launchConfig && !debuggable) { useStore.getState().notify(`No debugger is known for ${activeLanguageId || 'this file'}. Add one in .vscode/launch.json or install an extension that provides it.`, 'info'); return }
    setPanel('debug'); setEvalResult('')
    setDebug({ status: 'starting', frames: [], variables: [], output: '' })
    try { await window.ventriee.debugStart(project.id, { file: active ?? '', language: activeLanguageId, config: launchConfig || undefined }, breakpoints) } catch (error) {
      if (mounted.current) setDebug({ status: 'idle', frames: [], variables: [], output: '', error: cleanError(error) })
    }
  }
  const debugCommand = (action: 'continue' | 'over' | 'into' | 'out' | 'pause') => void window.ventriee.debugCommand(action).catch(() => {})
  // Breakpoint dots in the margin and the line the program is paused on.
  const debugMarks = useRef<monaco.editor.IEditorDecorationsCollection | null>(null)
  useEffect(() => {
    if (!editor.current || !active) return
    const paused = debug.status === 'paused' ? debug.frames.find((f) => !f.internal && f.path === active) : undefined
    debugMarks.current?.clear()
    debugMarks.current = editor.current.createDecorationsCollection([
      ...(breakpoints[active] ?? []).map((b) => ({ range: new monaco.Range(b.line, 1, b.line, 1), options: { glyphMarginClassName: b.logMessage ? 'bp-dot bp-log' : b.condition ? 'bp-dot bp-cond' : 'bp-dot',
        glyphMarginHoverMessage: { value: b.logMessage ? `Logpoint: ${b.logMessage}` : b.condition ? `Breakpoint when ${b.condition}` : 'Breakpoint (click to remove; add a condition in the Debug panel)' } } })),
      ...(paused ? [{ range: new monaco.Range(paused.line, 1, paused.line, 1), options: { isWholeLine: true, className: 'debug-current-line', glyphMarginClassName: 'debug-arrow' } }] : [])
    ])
  }, [breakpoints, active, debug])
  // Pass/fail marks next to tests in the open file.
  const testMarks = useRef<monaco.editor.IEditorDecorationsCollection | null>(null)
  useEffect(() => {
    testMarks.current?.clear()
    if (!editor.current || !active) return
    testMarks.current = editor.current.createDecorationsCollection(tests.results.filter((r) => r.file === active && r.line).map((r) => ({ range: new monaco.Range(r.line!, 1, r.line!, 1),
      options: { linesDecorationsClassName: `test-mark test-${r.status}`, hoverMessage: { value: `${r.status === 'passed' ? '✓ Passed' : r.status === 'failed' ? '✗ Failed' : 'Skipped'}: ${r.name}${r.message ? `\n\n\`\`\`\n${r.message.slice(0, 2000)}\n\`\`\`` : ''}` } } })))
  }, [tests.results, active])
  const fixTest = async (r: TestResult) => {
    if (r.file) await openAt(r.file, r.line ?? 1, 1)
    setAsk(true); setPreview(false)
    const request = `The test "${r.name}"${r.file ? ` in ${r.file}` : ''} fails. Fix the code (or the test, only if the test itself is wrong). Failure output:\n${(r.message ?? '').slice(0, 6000)}`
    setQuestion(request)
    await askChange(request)
  }
  /** The project's Prettier (with its config) when installed, otherwise Monaco's own formatter. One undoable edit. */
  const formatDocument = async () => {
    const current = active ? tabs.current.get(active) : null
    if (!active || !current || !editor.current) return
    const text = current.model.getValue()
    let formatted: string | null
    try { formatted = await window.ventriee.toolsFormat(project.id, active, text) } catch (error) {
      // Prettier's own message (usually a syntax error in the file), not a silent fallback.
      useStore.getState().notify(cleanError(error), 'error'); return
    }
    if (formatted === null) { void editor.current?.getAction('editor.action.formatDocument')?.run(); return }
    if (current.model.isDisposed() || current.model.getValue() !== text || formatted === text) return
    current.model.pushStackElement()
    current.model.pushEditOperations([], [{ range: current.model.getFullModelRange(), text: formatted }], () => null)
    current.model.pushStackElement()
    changed()
  }
  // ESLint findings on open and after each save, from the project's own ESLint and config.
  const activeVersion = active ? tabs.current.get(active)?.file.version : undefined
  useEffect(() => {
    const current = active ? tabs.current.get(active) : null
    if (!active || !current || !/\.(m|c)?(j|t)sx?$|\.vue$/.test(active)) return
    let alive = true
    void window.ventriee.toolsLint(project.id, active, current.model.getValue()).then((found) => {
      if (!alive || current.model.isDisposed()) return
      monaco.editor.setModelMarkers(current.model, 'eslint', found.map((m) => ({ startLineNumber: m.line, startColumn: m.column, endLineNumber: m.endLine, endColumn: m.endColumn, message: m.message, source: 'eslint',
        severity: m.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning })))
    }).catch(() => {})
    return () => { alive = false }
  }, [active, activeVersion, project.id])
  const tab = active ? tabs.current.get(active) : null
  // The merge conflict under the cursor, if any, with one-click resolutions.
  const conflictHere = tab && !diff ? findConflicts(tab.model.getValue()).find((c) => cursor.lineNumber >= c.start && cursor.lineNumber <= c.end) : undefined
  const resolveHere = (choice: 'current' | 'incoming' | 'both') => {
    if (!tab || !conflictHere) return
    const text = resolveConflict(tab.model.getValue(), conflictHere, choice)
    tab.model.pushStackElement()
    tab.model.pushEditOperations([], [{ range: new monaco.Range(conflictHere.start, 1, conflictHere.end, tab.model.getLineMaxColumn(conflictHere.end)), text }], () => null)
    tab.model.pushStackElement()
    changed()
  }
  const activeLanguage = tab?.model.getLanguageId()
  const status = activeLanguage ? lspStatus[activeLanguage] : undefined
  const languageStatus = !status || status.state === 'none' ? null
    : status.state === 'ready' ? <span title="Language server running for this file">{status.server} ●</span>
    : status.install ? <button className="status-btn" title={`Runs: ${status.install}`} onClick={() => runInPanel(`Install ${status.language} support`, status.install!)}>Install {status.language} support</button>
    : status.url?.startsWith('http') ? <button className="status-btn" onClick={() => window.open(status.url)}>Get {status.language} support</button>
    : <span title={status.url}>{status.language}: no language server</span>
  // Compiler and linter output of the running task becomes problems; files not open in a tab are listed too.
  useEffect(() => {
    if (!run) { setTaskProblems([]); return }
    const root = project.path.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase()
    const toProject = (p: string) => {
      const path = p.replace(/\\/g, '/').replace(/^\.\//, '')
      if (!/^([A-Za-z]:)?\//.test(path)) return path.includes('..') ? null : path
      return path.toLowerCase().startsWith(`${root}/`) ? path.slice(root.length + 1) : null
    }
    let last = ''
    const timer = setInterval(() => {
      const output = terminalOutput(project.id, `run-${run.key}`)
      if (output === last) return
      last = output
      const found = matchProblems(output, toProject)
      setTaskProblems(found)
      for (const [path, t] of tabs.current) monaco.editor.setModelMarkers(t.model, 'task', found.filter((p) => p.path === path).map((p) => ({ startLineNumber: p.line, startColumn: p.column, endLineNumber: p.line, endColumn: p.column + 1, message: p.message,
        severity: p.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning, source: run.label })))
    }, 1500)
    return () => clearInterval(timer)
  }, [run, project.id, project.path])
  const problems: Problem[] = [...markerProblems, ...taskProblems.filter((p) => !tabs.current.has(p.path)).map((p) => ({ path: p.path, line: p.line, column: p.column, message: p.message, severity: p.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning }))]
  const openTasks = () => { setTaskQuery(''); void guard(() => window.ventriee.tasksList(project.id)).then((list) => { if (list) setTaskPick(list) }) }
  const shownTasks = (taskPick ?? []).filter((t) => `${t.label} ${t.command}`.toLowerCase().includes(taskQuery.trim().toLowerCase()))
  // Outline of the open file (language server or TypeScript), refreshed after edits; drives the breadcrumb.
  const [outline, setOutline] = useState<OutlineSymbol[]>([])
  useEffect(() => {
    const model = active ? tabs.current.get(active)?.model : null
    if (!model) { setOutline([]); return }
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = () => void outlineFor(model, lspSession.current).then((o) => { if (alive) setOutline(o ?? []) })
    load()
    const sub = model.onDidChangeContent(() => { if (timer) clearTimeout(timer); timer = setTimeout(load, 700) })
    return () => { alive = false; sub.dispose(); if (timer) clearTimeout(timer) }
  }, [active, lspStatus])
  const crumbs = symbolPath(outline, cursor.lineNumber)
  // Workspace symbols (Ctrl+T).
  const [symbolPick, setSymbolPick] = useState(false)
  const [symbolQuery, setSymbolQuery] = useState('')
  const [symbolHits, setSymbolHits] = useState<Awaited<ReturnType<typeof findSymbols>>>([])
  useEffect(() => {
    if (!symbolPick) return
    let alive = true
    const timer = setTimeout(() => void findSymbols(symbolQuery, lspSession.current, project.id).then((hits) => { if (alive) setSymbolHits(hits) }), 200)
    return () => { alive = false; clearTimeout(timer) }
  }, [symbolPick, symbolQuery, project.id])
  // A second editor beside the first, showing any open tab; both edit the same buffer.
  const [splitPath, setSplitPath] = useState<string | null>(null)
  const splitHost = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const model = splitPath ? tabs.current.get(splitPath)?.model : null
    if (!model || !splitHost.current) return
    const second = monaco.editor.create(splitHost.current, { model, automaticLayout: true, fontFamily: 'Cascadia Code, Consolas, monospace', fontSize: 13, minimap: { enabled: false }, padding: { top: 12 }, scrollBeyondLastLine: false, tabSize: 2, stickyScroll: { enabled: true } })
    const gone = model.onWillDispose(() => setSplitPath(null))
    return () => { gone.dispose(); second.dispose() }
  }, [splitPath])
  useEffect(() => {
    if (sidebar !== 'history' || !active) { setVersions([]); return }
    let alive = true
    void window.ventriee.historyList(project.id, active).then((v) => { if (alive) setVersions(v) }).catch(() => {})
    return () => { alive = false }
  }, [sidebar, active, revision, project.id])
  const compareVersion = async (id: string, time: number) => {
    const current = active ? tabs.current.get(active) : null
    const text = active ? await guard(() => window.ventriee.historyRead(project.id, active, id)) : null
    if (current && text !== null && active) setDiff({ path: active, original: text, modified: current.model.getValue(), staged: false, label: `Saved ${new Date(time).toLocaleString()} (left) / now (right)`, restore: text })
  }
  const restoreVersion = (text: string) => {
    const current = active ? tabs.current.get(active) : null
    if (!current || current.model.isDisposed()) return
    // An undoable edit; it reaches disk when the owner saves.
    current.model.pushStackElement()
    current.model.pushEditOperations([], [{ range: current.model.getFullModelRange(), text }], () => null)
    current.model.pushStackElement()
    setDiff(null); changed()
  }
  const errors = problems.filter((p) => p.severity === monaco.MarkerSeverity.Error).length
  // Keys come from the canonical shortcut map so the palette and the Keyboard Shortcuts table
  // always agree with what the key handler actually implements (V33).
  const scKeys = (cmd: string) => SHORTCUTS.find((s) => s.command === cmd)?.keys
  const commands: Command[] = [
    { label: 'File: Save', keys: 'Ctrl+S', run: () => void save(), disabled: !tab },
    { label: 'File: Save all', keys: 'Ctrl+Shift+S', run: () => void save(true) },
    { label: 'File: Save a copy', run: () => { setNewPath(''); setCreate('copy') }, disabled: !tab },
    { label: 'File: Reload from disk', run: () => void reload(), disabled: !tab },
    { label: 'File: Close editor', keys: scKeys('closeTab'), run: () => { if (active) close(active) }, disabled: !active },
    { label: 'File: New file', run: () => { setNewPath(''); setCreate('file') } },
    { label: 'File: New folder', run: () => { setNewPath(''); setCreate('folder') } },
    { label: 'Freebuff: Open here, with the next unfinished task copied', run: () => void openFreebuff() },
    { label: 'Go to file', keys: 'Ctrl+P', run: () => setQuick(true) },
    { label: 'Search: Find in files', keys: 'Ctrl+Shift+F', run: () => setSidebar('search') },
    { label: 'View: Explorer', keys: scKeys('explorer'), run: () => setSidebar('files') },
    { label: 'View: Source Control', keys: scKeys('sourceControl'), run: () => setSidebar('git') },
    { label: 'View: Agent changes', run: () => setSidebar('agents') },
    { label: 'View: Extensions', keys: scKeys('extensions'), run: () => setSidebar('extensions') },
    { label: 'View: Tests', run: () => setSidebar('tests') },
    { label: 'View: Outline', run: () => setSidebar('outline') },
    { label: 'View: Code map', run: () => setSidebar('graph') },
    { label: 'View: Local history', run: () => setSidebar('history') },
    { label: 'View: GitHub pull requests and issues', run: () => setSidebar('github') },
    { label: 'Go to symbol in workspace', keys: 'Ctrl+T', run: () => { setSymbolQuery(''); setSymbolPick(true) } },
    { label: 'Go to symbol in file', keys: 'Ctrl+Shift+O', run: () => { editor.current?.focus(); void editor.current?.getAction('editor.action.quickOutline')?.run() }, disabled: !tab },
    { label: splitPath ? 'View: Close split editor' : 'View: Split editor right', keys: 'Ctrl+\\', run: () => setSplitPath(splitPath ? null : active), disabled: !splitPath && !active },
    { label: 'View: Move editor to the split', run: () => setSplitPath(active), disabled: !active || splitPath === active },
    { label: 'View: Move split file to the main editor', run: () => { if (splitPath) { activate(splitPath); setSplitPath(null) } }, disabled: !splitPath },
    { label: 'Tasks: Run task…', run: openTasks },
    { label: 'Preferences: Keyboard shortcuts', keys: scKeys('keyboardShortcuts'), run: () => setSpecialTab(nextSpecialTab(specialTab, 'open-keys')) },
    { label: 'Preferences: Settings', keys: 'Ctrl+,', run: () => setSpecialTab(nextSpecialTab(specialTab, 'open-settings')) },
    { label: `Preferences: ${vimMode ? 'Turn off' : 'Turn on'} Vim mode`, run: () => void guard(() => window.ventriee.saveSettings({ vimMode: !vimMode })) },
    { label: `Preferences: ${autoSave !== 'off' ? 'Turn off' : 'Turn on'} auto save`, run: () => void guard(() => window.ventriee.saveSettings({ autoSave: autoSave !== 'off' ? 'off' : 'afterDelay' })) },
    { label: `Preferences: ${formatOnSave ? 'Turn off' : 'Turn on'} format on save`, run: () => void guard(() => window.ventriee.saveSettings({ formatOnSave: !formatOnSave })) },
    { label: 'Test: Run all tests', run: () => { setSidebar('tests'); tests.run() }, disabled: !tests.runner },
    { label: 'Test: Run tests in this file', run: () => { setSidebar('tests'); tests.run({ file: active! }) }, disabled: !tests.runner || !active },
    { label: 'Test: Run the test at the cursor', run: () => { const name = tab ? testAt(tab.model.getValue(), cursor.lineNumber) : null; if (name) { setSidebar('tests'); tests.run({ name }) } else useStore.getState().notify('No test found above the cursor', 'info') }, disabled: !tests.runner || !tab },
    { label: 'View: Toggle terminal', keys: 'Ctrl+`', run: () => toggleTerminal() },
    { label: 'View: Toggle Panel', keys: scKeys('togglePanel'), run: () => togglePanel() },
    { label: 'View: Command Palette', keys: scKeys('palette'), run: () => { setCommand(''); setPalette(true) } },
    { label: 'View: Problems', run: () => setPanel('problems') },
    { label: `View: ${preview ? 'Hide' : 'Show'} preview`, run: () => { setPreview(!preview); setAsk(false) } },
    { label: 'Agent: Ask about this code', run: () => { setAsk(true); setPreview(false); setTimeout(() => document.querySelector<HTMLTextAreaElement>('[aria-label="Question for the agent"]')?.focus()) }, disabled: !tab },
    { label: 'Editor: Find in file', keys: 'Ctrl+F', run: () => { editor.current?.focus(); void editor.current?.getAction('actions.find')?.run() }, disabled: !tab },
    { label: 'Editor: Reload project types', run: () => void loadTypes() },
    { label: 'Debug: Start debugging this file', keys: 'F5', run: () => void startDebug(), disabled: !active },
    { label: 'Editor: Format document', keys: 'Shift+Alt+F', run: () => void formatDocument(), disabled: !tab },
    ...(onNavigate ? [{ label: 'Studio: Go to Plan', run: () => onNavigate('plan') }, { label: 'Studio: Go to Office', run: () => onNavigate('office') }] : [])
  ]
  const shownCommands = commands.filter((c) => !c.disabled && c.label.toLowerCase().includes(command.trim().toLowerCase()))
  const runCommand = (c: Command) => { setPalette(false); c.run() }
  const grouped = found ? [...found.hits.reduce((map, hit) => map.set(hit.path, [...(map.get(hit.path) ?? []), hit]), new Map<string, SearchResult['hits']>())] : []
  const cycleTab = () => {
    const keys = [...tabs.current.keys()]
    if (!keys.length) return
    const idx = active ? keys.indexOf(active) : -1
    activate(keys[(idx + 1) % keys.length])
  }
  /** Drag a tab onto another tab to reorder; the editor surface still takes a drop to split (V11). */
  const reorderTab = (from: string, to: string) => {
    const keys = reorderKeys([...tabs.current.keys()], from, to)
    const ordered = new Map(keys.map((k) => [k, tabs.current.get(k)!]))
    tabs.current.clear(); for (const [k, v] of ordered) tabs.current.set(k, v)
    setRender((r) => r + 1)
  }
  const eol = tab && !diff ? (tab.model.getEndOfLineSequence() === monaco.editor.EndOfLineSequence.CRLF ? 'CRLF' : 'LF') : ''
  const toggleEol = () => {
    const t = active ? tabs.current.get(active) : null
    if (!t || t.model.isDisposed()) return
    const next = nextEol(t.model.getEndOfLineSequence() === monaco.editor.EndOfLineSequence.CRLF ? 'CRLF' : 'LF')
    t.model.pushEOL(next === 'CRLF' ? monaco.editor.EndOfLineSequence.CRLF : monaco.editor.EndOfLineSequence.LF)
    changed()
  }
  const hasRight = preview || ask
  const sep = navigator.platform.startsWith('Win') ? '\\' : '/'
  const absOf = (p: string) => project.path.replace(/[\\/]+$/, '') + sep + p.replace(/\//g, sep)
  const gridCols = sidebar
    ? hasRight ? '48px var(--code-side-w, 260px) minmax(0, 1fr) var(--code-right-w)' : '48px var(--code-side-w, 260px) minmax(0, 1fr)'
    : hasRight ? '48px minmax(0, 1fr) var(--code-right-w)' : '48px minmax(0, 1fr)'
  const onActivity = (id: string) => {
    if (id === 'debug') { setPanel('debug'); setSidebar(null); return }
    if (id === 'manage' || id === 'accounts') { setCommand(''); setPalette(true); return }
    setSidebar((current) => (current === id ? null : id))
  }
  // Keyboard Shortcuts table rows come from the same canonical map the key handler implements, plus
  // Monaco's editor actions, so a working key can never show "–" in the table (V33).
  const kbCommands = [
    ...shortcutTableRows(commands.filter((c) => !c.label.startsWith('Preferences: Turn'))),
    ...(editor.current?.getSupportedActions() ?? []).map((a) => ({ id: a.id, label: `Editor: ${a.label}` })),
  ]
  return <div className={`code-workspace${preview || ask ? ' with-preview' : ''}`} style={{ display: visible ? undefined : 'none', ...sizeVar('--code-side-w', sideW), ...sizeVar('--code-panel-h', panelH), gridTemplateColumns: gridCols }}>
    <nav className="code-activity" aria-label="Activity bar" style={{ gridColumn: 1 }}>
      <div className="code-activity-top">{ACTIVITY_TOP_IDS.map((id) => { const Icon = ACTIVITY_ICONS[id]; const label = ACTIVITY_LABELS[id]; return <button key={id} className={activityActive(id, sidebar, panel) ? 'on' : ''} onClick={() => onActivity(id)} title={label} aria-label={label}><Icon width={20} height={20} /></button> })}</div>
      <div className="code-activity-bottom">{ACTIVITY_BOTTOM_IDS.map((id) => { const Icon = ACTIVITY_ICONS[id]; const label = ACTIVITY_LABELS[id]; return <button key={id} onClick={() => onActivity(id)} title={label} aria-label={label}><Icon width={20} height={20} /></button> })}</div>
    </nav>
    {sidebar ? <aside className="code-sidebar" style={{ gridColumn: 2 }}><div className="code-sidebar-title">{VIEW_LABEL[sidebar]}</div>
      {sidebar === 'files' ? <ExplorerView project={project} revision={revision} activePath={active} openTabs={[...tabs.current.keys()]}
        onOpen={(path) => void open(path, true, false)}
        onDoubleOpen={(path) => { void open(path, true, false).then(() => { const t = tabs.current.get(path); if (t && t.preview) { t.preview = false; if (previewKey.current === path) previewKey.current = null; setRender((r) => r + 1) } }) }}
        onSelectTab={(path) => activate(path)}
        onCloseTab={(path) => close(path)}
        onNew={(folder) => { setNewPath(folder ? folder + '/' : ''); setCreate('file') }}
        onFolder={(folder) => { setNewPath(folder ? folder + '/' : ''); setCreate('folder') }}
        onRename={(entry) => { setNewPath(entry.path); setMoving(entry) }}
        onTrash={(entry) => void trash(entry)}
        onReveal={(entry) => void window.ventriee.revealFile(absOf(entry.path)).catch(() => {})}
        onCopyPath={(path) => void navigator.clipboard?.writeText(path).catch(() => {})}
        onTerminal={(entry) => runInPanel('Terminal', `cd "${absOf(entry.path)}"`)}
        onRefresh={() => setRevision((v) => v + 1)} />
        : sidebar === 'search' ? <div className="code-search">
          <div className="search-input-row">
            <button className="search-toggle" aria-pressed={showReplace} title="Toggle Replace" aria-label="Toggle Replace" onClick={() => setShowReplace((r) => !r)}><IconChevron width={12} height={12} aria-hidden style={{ transform: showReplace ? undefined : 'rotate(-90deg)' }} /></button>
            <input className="input" autoFocus aria-label="Search text in project files" placeholder="Search in files" value={findText} onChange={(e) => setFindText(e.target.value)} maxLength={200} />
            <span className="search-options">
              <button className={`search-opt${matchCase ? ' on' : ''}`} aria-label="Match Case" title="Match Case" aria-pressed={matchCase} onClick={() => setMatchCase((v) => !v)}>Aa</button>
              <button className={`search-opt${wholeWord ? ' on' : ''}`} aria-label="Whole Word" title="Whole Word" aria-pressed={wholeWord} onClick={() => setWholeWord((v) => !v)}>ab</button>
              <button className={`search-opt${regex ? ' on' : ''}`} aria-label="Regular Expression" title="Regular Expression" aria-pressed={regex} onClick={() => setRegex((v) => !v)}>.*</button>
            </span>
          </div>
          {showReplace ? <div className="search-replace-row">
            <input className="input" aria-label="Replace with" placeholder="Replace with" value={replaceText} onChange={(e) => setReplaceText(e.target.value)} maxLength={500} />
            <button className="btn tiny" disabled={!replaceText || !found} onClick={() => applyReplace(false)} title="Replace matches in the open file">Replace</button>
            <button className="btn tiny primary" disabled={!replaceText || !found} onClick={() => void replaceAll()} title="Replace matches in every project file">Replace All</button>
          </div> : null}
          <div className="search-globs-head"><button className="search-opt" aria-expanded={showGlobs} title="Toggle file filters" aria-label="Toggle file filters" onClick={() => setShowGlobs((g) => !g)}>…</button></div>
          {showGlobs ? <div className="search-globs">
            <input className="input" aria-label="Files to include" placeholder="Files to include (e.g. **/*.ts)" value={includeGlob} onChange={(e) => setIncludeGlob(e.target.value)} />
            <input className="input" aria-label="Files to exclude" placeholder="Files to exclude (e.g. **/node_modules/**)" value={excludeGlob} onChange={(e) => setExcludeGlob(e.target.value)} />
          </div> : null}
          {findError ? <p className="editor-error" role="alert">{findError}</p> : null}
          {found ? <p className="tree-note" role="status">{found.hits.length} result{found.hits.length === 1 ? '' : 's'} in {grouped.length} file{grouped.length === 1 ? '' : 's'} · {found.filesSearched} searched{found.truncated ? ' · stopped at the limit, refine the search' : ''}</p> : <p className="tree-note">Searches text files up to 2 MB. Dependency and build folders are skipped.</p>}
          <div className="code-search-results">{grouped.map(([path, hits]) => <section key={path}><h4 title={path}>{path}<span className="badge">{hits.length}</span></h4>
            {hits.map((hit) => <button key={`${hit.line}:${hit.column}`} onClick={() => void openAt(hit.path, hit.line, hit.column)} title={`${path}:${hit.line}`}><span className="dim">{hit.line}</span> {hit.preview}</button>)}</section>)}</div>
        </div>
        : sidebar === 'extensions' ? <ExtensionsPanel />
        : sidebar === 'outline' ? <div className="ext-panel" aria-label="Outline">{outline.length ? <OutlineTree items={outline} current={crumbs.at(-1)} onOpen={(line, column) => { if (active) void openAt(active, line, column) }} />
          : <p className="tree-note">{active ? 'No symbols in this file. TypeScript and JavaScript work out of the box; other languages need their language server.' : 'Open a file to see its outline.'}</p>}</div>
        : sidebar === 'history' ? <div className="ext-panel" aria-label="Local history">{active ? <><p className="tree-note">Every save of {active.split('/').pop()} is kept for 30 days (up to 50 versions), outside the project.</p>
          {versions.length ? versions.map((v) => <button key={v.id} className="outline-row" onClick={() => void compareVersion(v.id, v.time)}>{new Date(v.time).toLocaleString()} <span className="dim">{(v.size / 1024).toFixed(1)} KB</span></button>)
            : <p className="tree-note">No saved versions yet.</p>}</> : <p className="tree-note">Open a file to see its saved versions.</p>}</div>
        : sidebar === 'github' ? <GitHubPanel projectId={project.id} />
        : sidebar === 'tests' ? <TestsPanel tests={tests} onOpen={(path, line) => void openAt(path, line, 1)} onFix={(r) => void fixTest(r)} />
        : sidebar === 'agents' ? <AgentChanges projectId={project.id} onDiff={(path) => void openDiff(path, false)} onOpen={(path) => void open(path)} />
        : sidebar === 'graph' ? <GraphPanel projectId={project.id} path={project.path} />
        : <SourceControl projectId={project.id} refreshKey={revision} onDiff={(path, staged) => void openDiff(path, staged)} onOpen={(path) => void open(path)} />}
    </aside> : null}
    {sidebar ? <ResizeHandle axis="x" label="Resize the file sidebar" size={sideW} dragging={sideDragging} onPointerDown={sideDown} onNudge={sideNudge} onReset={sideReset} /> : null}
    <section className={`code-main${panel ? ' with-panel' : ''}`} aria-label="Code editor" style={{ gridColumn: sidebar ? 3 : 2, gridTemplateRows: panelFull ? '0 0 0 minmax(0, 1fr) 0' : undefined }}>
      <div className="code-tabs" role="tablist" aria-label="Open files">{[...tabs.current].map(([path, value]) => <div className={`code-tab${path === active && !diff ? ' on' : ''}${value.preview ? ' preview' : ''}`} key={path} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); close(path) } }}
        onContextMenu={(e) => { e.preventDefault(); setTabMenu({ x: Math.min(e.clientX, window.innerWidth - 220), y: e.clientY, path }) }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes(TAB_DRAG)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' } }}
        onDrop={(e) => { const from = e.dataTransfer.getData(TAB_DRAG); if (from) { e.preventDefault(); e.stopPropagation(); reorderTab(from, path) } }}>
        <button role="tab" aria-selected={path === active && !diff} title={path} onClick={() => activate(path)} onDoubleClick={() => { if (value.preview) { value.preview = false; if (previewKey.current === path) previewKey.current = null; setRender((r) => r + 1) } }} draggable onDragStart={(e) => { e.dataTransfer.setData(TAB_DRAG, path); e.dataTransfer.effectAllowed = 'move'; document.body.classList.add('dragging-tab') }} onDragEnd={() => document.body.classList.remove('dragging-tab')}>{iconFor(icons, path.split('/').at(-1)!, false) ? <img className="file-icon" src={iconFor(icons, path.split('/').at(-1)!, false)} alt="" /> : null}{path.split('/').at(-1)}{value.saved !== value.model.getValue() ? <span className="tab-dot" aria-label="Unsaved" /> : null}</button><button className="tab-close" onClick={() => close(path)} aria-label={`Close ${path}`}><IconClose width={12} height={12} aria-hidden /></button></div>)}
        {specialTab === 'settings' ? <div className="code-tab on" role="tab" aria-selected="true"><button onClick={() => {}} title="Settings">Settings</button><button className="tab-close" onClick={() => setSpecialTab(nextSpecialTab(specialTab, 'close'))} aria-label="Close Settings"><IconClose width={12} height={12} aria-hidden /></button></div> : null}
        {specialTab === 'keys' ? <div className="code-tab on" role="tab" aria-selected="true"><button onClick={() => {}} title="Keyboard Shortcuts">Keyboard Shortcuts</button><button className="tab-close" onClick={() => setSpecialTab(nextSpecialTab(specialTab, 'close'))} aria-label="Close Keyboard Shortcuts"><IconClose width={12} height={12} aria-hidden /></button></div> : null}
        <span className="code-title-actions"><button className="tab-close" onClick={() => void save()} disabled={!tab || busy || tab.saved === tab.model.getValue()} title="Save (Ctrl+S)" aria-label="Save"><IconCheck width={14} height={14} /></button>
          <button className="tab-close" onClick={() => void reload()} disabled={!tab || busy} title="Reload from disk" aria-label="Reload from disk"><IconRefresh width={14} height={14} /></button>
          <button className="tab-close" onClick={() => { setNewPath(''); setCreate('copy') }} disabled={!tab} title="Save a copy" aria-label="Save a copy"><IconCopy width={14} height={14} /></button>
          <button className="tab-close" aria-pressed={ask} onClick={() => { setAsk(!ask); setPreview(false) }} title="Ask agent" aria-label="Ask agent"><IconSpark width={14} height={14} /></button>
          <button className="tab-close" aria-pressed={preview} onClick={() => { setPreview(!preview); setAsk(false) }} title={preview ? 'Hide preview' : 'Show preview'} aria-label={preview ? 'Hide preview' : 'Show preview'}><IconGlobe width={14} height={14} /></button></span></div>
      {tabMenu ? <ContextMenu x={tabMenu.x} y={tabMenu.y} onClose={() => setTabMenu(null)} items={[
        { label: 'Close', run: () => { for (const p of closeTabTargets([...tabs.current.keys()], tabMenu.path, 'close', (x) => tabs.current.get(x)?.model.getValue() !== tabs.current.get(x)?.saved)) close(p) } },
        { label: 'Close Others', run: () => { for (const p of closeTabTargets([...tabs.current.keys()], tabMenu.path, 'close-others', (x) => tabs.current.get(x)?.model.getValue() !== tabs.current.get(x)?.saved)) close(p) } },
        { label: 'Close to the Right', run: () => { for (const p of closeTabTargets([...tabs.current.keys()], tabMenu.path, 'close-right', (x) => tabs.current.get(x)?.model.getValue() !== tabs.current.get(x)?.saved)) close(p) } },
        { label: 'Close Saved', run: () => { for (const p of closeTabTargets([...tabs.current.keys()], tabMenu.path, 'close-saved', (x) => tabs.current.get(x)?.model.getValue() !== tabs.current.get(x)?.saved)) close(p) } },
        { label: 'Copy Path', run: () => void navigator.clipboard?.writeText(tabMenu.path).catch(() => {}) },
      ]} /> : null}
      <div className="code-toolbar"><span className="code-breadcrumb" title={specialTab === 'settings' ? 'Settings' : specialTab === 'keys' ? 'Keyboard Shortcuts' : diff?.path ?? active ?? project.path}>{diff ? `${diff.label ?? (diff.staged ? 'Staged' : 'Working tree')} / ${diff.path}` : specialTab === 'settings' ? 'Settings' : specialTab === 'keys' ? 'Keyboard Shortcuts' : active ? [active.split('/').join(' › '), ...crumbs.map((c) => c.name)].join(' › ') : 'Open a file to begin'}</span>
        {diff?.change ? <><button className="btn tiny" onClick={() => dropChange(diff.change!)}>Reject</button><button className="btn tiny primary" onClick={() => void acceptChange(diff.change!)}>Accept into editor</button></>
          : diff?.proposal && proposal ? <><button className="btn tiny" onClick={() => { setProposal(null); setDiff(null) }}>Reject</button><button className="btn tiny primary" onClick={acceptProposal}>Accept into editor</button></>
          : diff?.restore !== undefined ? <><button className="btn tiny" onClick={() => setDiff(null)}>Back to editor</button><button className="btn tiny primary" onClick={() => restoreVersion(diff.restore!)}>Restore this version</button></>
          : diff ? <button className="btn tiny" onClick={() => setDiff(null)}>Back to editor</button> : null}</div>
      <div className="code-editor-body">{specialTab === 'settings' ? <SettingsView settings={{ editorFontSize, editorTabSize, editorWordWrap, editorMinimap, editorTheme, autoSave, formatOnSave }}
        onChange={(patch) => void guard(() => window.ventriee.saveSettings(patch))} onClose={() => setSpecialTab(nextSpecialTab(specialTab, 'close'))} /> : null}
        {specialTab === 'keys' ? <KeybindingsModal bindings={keybindings} onClose={() => setSpecialTab(nextSpecialTab(specialTab, 'close'))} onSave={(next) => void guard(() => window.ventriee.saveSettings({ keybindings: next }))} commands={kbCommands} /> : null}
        {conflictHere ? <div className="editor-conflict merge" role="region" aria-label="Merge conflict"><span>Merge conflict at lines {conflictHere.start}–{conflictHere.end}. Keep which side?</span>
        <button className="btn tiny" onClick={() => resolveHere('current')}>Accept current</button><button className="btn tiny" onClick={() => resolveHere('incoming')}>Accept incoming</button><button className="btn tiny" onClick={() => resolveHere('both')}>Accept both</button></div> : null}
        {conflict && conflict === active && !diff ? <div className="editor-conflict" role="alert"><span>{conflict} changed on disk after you opened it. Your edits are kept here and were not saved.</span>
        <button className="btn tiny" onClick={() => void compareWithDisk()}>Compare with disk</button><button className="btn tiny" onClick={() => void reload()}>Reload from disk</button><button className="btn tiny" onClick={() => { setNewPath(''); setCreate('copy') }}>Save a copy</button></div> : null}
        <div ref={host} className={`monaco-surface${splitPath && !diff ? ' split-left' : ''}`} style={{ visibility: active && !diff && !notebookTab && !specialTab ? 'visible' : 'hidden' }} {...tabDrop((path) => activate(path))} />
        {!specialTab && notebookTab && active && !diff ? <div className="notebook-host"><NotebookView key={active} projectId={project.id} path={active} model={notebookTab.model} onInstall={(command) => runInPanel('Install Jupyter', command)} /></div> : null}
        {!specialTab && !splitPath && active && !diff ? <div className="split-drop" aria-hidden {...tabDrop((path) => setSplitPath(path))}>Drop here to split</div> : null}
        {!specialTab && splitPath && !diff ? <div className="split-pane" {...tabDrop((path) => setSplitPath(path))}><div className="split-head"><select aria-label="File in the split editor" value={splitPath} onChange={(e) => setSplitPath(e.target.value)}>{[...tabs.current.keys()].map((p) => <option key={p} value={p}>{p}</option>)}</select>
          <button className="tab-close" aria-label="Close split editor" onClick={() => setSplitPath(null)}><IconClose width={12} height={12} aria-hidden /></button></div><div ref={splitHost} className="split-surface" key={splitPath} /></div> : null}
        {!specialTab && diff ? <DiffView diff={diff} /> : !active && !specialTab ? <div className="code-welcome">
          <IconFolder className="code-welcome-symbol" width={44} height={44} aria-hidden />
          <h2>Welcome</h2>
          <p className="tree-note" title={project.path}>{project.name}</p>
          <div className="welcome-start">
            <button className="btn" onClick={() => { setNewPath(''); setCreate('file') }}>New File…</button>
            <button className="btn" onClick={() => void openFolder()}>Open Folder…</button>
            <button className="btn" onClick={() => setCloneOpen(true)}>Clone Git Repository…</button>
          </div>
          {recentProjects.length ? <div className="welcome-recent"><strong className="welcome-h">RECENT</strong>
            {recentProjects.slice(0, 5).map((p) => <button key={p.id} className="outline-row" title={p.path} onClick={() => void window.ventriee.selectProject(p.id)}>{p.name}<span className="dim">{p.path}</span></button>)}
          </div> : null}
          <p className="code-keys">{SHORTCUTS.filter((s) => ['save', 'quickOpen', 'search', 'palette', 'toggleSidebar', 'terminal'].includes(s.command)).map((s) => <span key={s.command}><kbd>{s.keys}</kbd> {s.description}</span>)}</p>
          <p className="dim">Opens UTF-8 text files up to 2 MB. Language runtimes are installed separately.</p>
        </div> : null}
        {loading ? <div className="editor-loading" role="status">Opening file…</div> : null}</div>
      {panel || run ? <section className={`code-panel${panelFull ? ' max' : ''}`} aria-label="Panel" style={{ display: panel ? undefined : 'none' }}>
        {panel ? <ResizeHandle axis="y" label="Resize the bottom panel" size={panelH} dragging={panelDragging} onPointerDown={panelDown} onNudge={panelNudge} onReset={panelReset} /> : null}
        <div className="code-panel-tabs" role="tablist"><button role="tab" aria-selected={panel === 'problems'} className={panel === 'problems' ? 'on' : ''} onClick={() => openPanel('problems')}>Problems <span className="badge">{problems.length}</span></button>
          <button role="tab" aria-selected={panel === 'output'} className={panel === 'output' ? 'on' : ''} onClick={() => openPanel('output')}>Output</button>
          <button role="tab" aria-selected={panel === 'debug'} className={panel === 'debug' ? 'on' : ''} onClick={() => openPanel('debug')}>Debug Console{debugLive ? <span className="badge">{debug.status}</span> : null}</button>
          <button role="tab" aria-selected={panel === 'terminal'} className={panel === 'terminal' ? 'on' : ''} onClick={() => openPanel('terminal')}>Terminal</button>
          {run ? <button role="tab" aria-selected={panel === 'run'} className={panel === 'run' ? 'on' : ''} onClick={() => setPanel('run')} title={run.command}>{run.label}</button> : null}
          <span className="grow" />{panel === 'terminal' && shellList.length > 1 ? <select className="shell-pick" aria-label="Shell for the terminal" value={shellList.some((s) => s.id === terminalShell) ? terminalShell : 'default'} onChange={(e) => void guard(() => window.ventriee.saveSettings({ terminalShell: e.target.value }))}>{shellList.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select> : null}
          <button className="tab-close" onClick={() => setPanelFull(!panelFull)} aria-label={panelFull ? 'Restore panel size' : 'Maximize panel'} title={panelFull ? 'Restore panel size' : 'Maximize panel'}>{panelFull ? '▣' : '⤢'}</button>
          <button className="tab-close" aria-label="Close panel" onClick={closePanel}><IconClose width={12} height={12} aria-hidden /></button></div>
        {run ? <div className="code-run" style={{ display: panel === 'run' ? undefined : 'none' }}><TerminalView key={run.key} projectId={project.id} slot={`run-${run.key}`} label={run.label} command={run.command} closeOnUnmount /></div> : null}
        {panel === 'run' ? null : panel === 'output' ? <OutputView projectId={project.id} slot={run ? `run-${run.key}` : 'panel-term-1'} />
          : panel === 'terminal' ? <div className="code-terminal-pane">
            <div className="code-terminal-bar"><select aria-label="Open terminals" value={activeTerm} onChange={(e) => setActiveTerm(e.target.value)}>{terms.map((t) => <option key={t} value={t}>{t}</option>)}</select>
              <button className="btn tiny" onClick={() => { const name = `term-${terms.length + 1}`; setTerms((list) => [...list, name]); setActiveTerm(name) }} title="New terminal">＋ New terminal</button></div>
            <TerminalView key={activeTerm} projectId={project.id} slot={`panel-${activeTerm}`} label="Terminal" shell={terminalShell} /></div>
          : panel === 'debug' ? <div className="code-debug">
            <div className="debug-bar">
              {debugLive ? <button className="btn tiny" onClick={() => void window.ventriee.debugStop()}>Stop</button>
                : <><select aria-label="Debug configuration" value={launchConfig} onChange={(e) => setLaunchConfig(e.target.value)} disabled={!launchConfigs.length} title="Configurations come from .vscode/launch.json and .ventriee/launch.json">
                  <option value="">Current file</option>{launchConfigs.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}</select>
                  <button className="btn tiny primary" disabled={!launchConfig && (!active || !debuggable)} onClick={() => void startDebug()} title={launchConfig ? `Start "${launchConfig}"` : `Run the open file under ${debuggerSpec?.name ?? 'the Node.js debugger'}`}>{launchConfig ? 'Start' : `Debug ${active?.split('/').pop() ?? 'file'}`}</button></>}
              <button className="btn tiny" disabled={debug.status !== 'paused'} onClick={() => debugCommand('continue')}>Continue</button>
              <button className="btn tiny" disabled={debug.status !== 'paused'} onClick={() => debugCommand('over')}>Step over</button>
              <button className="btn tiny" disabled={debug.status !== 'paused'} onClick={() => debugCommand('into')}>Step into</button>
              <button className="btn tiny" disabled={debug.status !== 'paused'} onClick={() => debugCommand('out')}>Step out</button>
              <button className="btn tiny" disabled={debug.status !== 'running'} onClick={() => debugCommand('pause')}>Pause</button>
              <span className="tree-note" role="status">{debug.error ? '' : debug.status === 'exited' ? `Exited with code ${debug.code}` : debug.status === 'idle' ? 'Click the margin left of a line number to set a breakpoint, then Debug. JavaScript/TypeScript, Python, Go, C/C++ and Rust, with your installed tools.' : debug.status === 'paused' ? 'Paused' : debug.status === 'starting' ? 'Starting…' : 'Running'}</span>
            </div>
            {debug.error ? <p className="editor-error" role="alert">{debug.error}{(() => { const command = debuggerSpec?.install?.command; const install = typeof command === 'string' ? command : command?.[navigator.platform.startsWith('Win') ? 'win32' : navigator.platform.startsWith('Mac') ? 'darwin' : 'linux'] ?? command?.default
              return install && /not installed|No module named/i.test(debug.error) ? <> <button className="btn tiny" onClick={() => runInPanel(`Install ${debuggerSpec!.name}`, install)}>Install debugger</button></> : null })()}</p> : null}
            <div className="debug-columns">
              <section aria-label="Call stack"><h4>Call stack</h4>
                {debug.threads && debug.threads.length > 1 ? <select aria-label="Thread" value={debug.threadId} onChange={(e) => void window.ventriee.debugThread(Number(e.target.value)).catch(() => {})}>{debug.threads.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select> : null}
                {debug.frames.filter((f) => !f.internal).map((f, i) => <button key={i} onClick={() => void openAt(f.path, f.line, f.column)}><b>{f.name}</b> <span className="dim">{f.path}:{f.line}</span></button>)}
                <h4>Breakpoints</h4>{Object.entries(breakpoints).flatMap(([path, list]) => list.map((b) => <div className="debug-bp" key={`${path}:${b.line}`}>
                  <button className="change-path" onClick={() => void openAt(path, b.line, 1)}>{path.split('/').pop()}:{b.line}</button>
                  <input className="input mono" aria-label={`Condition or log message for ${path}:${b.line}`} placeholder="condition, or log: message {expr}" defaultValue={b.logMessage ? `log: ${b.logMessage}` : b.condition ?? ''}
                    onBlur={(e) => { const v = e.target.value.trim(); updateBreakpoints(path, (all) => all.map((x) => x.line === b.line ? { line: x.line, ...(v.startsWith('log:') ? { logMessage: v.slice(4).trim() } : v ? { condition: v } : {}) } : x)) }} />
                  <button className="tab-close" aria-label={`Remove breakpoint ${path}:${b.line}`} onClick={() => toggleBreakpoint.current(path, b.line)}><IconClose width={10} height={10} aria-hidden /></button></div>))}</section>
              <section aria-label="Variables"><h4>Variables</h4>{debug.variables.map((v) => <VariableRow key={`${v.scope}:${v.name}`} v={v} />)}
                {debug.status === 'paused' ? <form onSubmit={(e) => { e.preventDefault(); void window.ventriee.debugEvaluate(evalText).then(setEvalResult, (err) => setEvalResult(String(err))) }}>
                  <input className="input mono" aria-label="Expression to evaluate" placeholder="Evaluate an expression" value={evalText} onChange={(e) => setEvalText(e.target.value)} />
                  {evalResult ? <div className="debug-var"><b>=</b> <span>{evalResult}</span></div> : null}</form> : null}</section>
              <section aria-label="Program output"><h4>Output</h4><pre className="debug-output">{debug.output || ' '}</pre></section>
            </div>
          </div>
          : <div className="code-problems">{problems.length ? problems.map((p, i) => <button key={i} onClick={() => void openAt(p.path, p.line, p.column)}>
            <b className={p.severity === monaco.MarkerSeverity.Error ? 'problem-error' : 'problem-warn'}>{p.severity === monaco.MarkerSeverity.Error ? 'Error' : p.severity === monaco.MarkerSeverity.Warning ? 'Warning' : 'Info'}</b>
            <span>{p.message}</span><span className="dim">{p.path}:{p.line}</span></button>) : <p className="code-empty">No problems in open files. Diagnostics come from Monaco's built-in TypeScript, JavaScript, JSON, CSS and HTML support.</p>}</div>}
      </section> : null}
      <footer className="code-status"><span className="code-status-left">
        {git?.repository ? <button className="status-btn" onClick={() => setBranchPick(true)} title={`Branch ${git.branch}; click to switch or create a branch`}><IconFlow width={12} height={12} /> {git.branch}{git.ahead || git.behind ? ` ${git.ahead}↑${git.behind}↓` : ''}</button> : null}
        <button className="status-btn" onClick={() => setPanel((open) => open === 'problems' ? null : 'problems')} aria-label={`${problems.length} problems`}>{errors} errors · {problems.length - errors} warnings</button>
        <button className="status-btn" onClick={toggleTerminal}>Terminal</button>
        <button className="status-btn" onClick={openTasks} title="Run a task from tasks.json, package.json, Makefile, Go or Cargo">Tasks</button>
        <button className="status-btn" onClick={() => { setCommand(''); setPalette(true) }} title="Command palette (Ctrl+Shift+P)">Commands</button>
        <span>{busy ? 'Saving…' : tab && tab.saved !== tab.model.getValue() ? 'Unsaved changes' : 'Saved'}</span>
      </span><span className="grow" />{blame ? <span className="status-blame" title={blame}>{blame}</span> : null}{typesInfo ? <span title="Files and installed packages the TypeScript service knows about">{typesInfo}</span> : null}{languageStatus}<span ref={vimStatus} className="vim-status" aria-live="polite" /><span>Ln {cursor.lineNumber}, Col {cursor.column}</span>
        <span>{tab?.config?.indentStyle === 'tab' ? `Tabs: ${tab.config.indentSize ?? 2}` : `Spaces: ${tab?.config?.indentSize ?? 2}`}</span>
        <button className="status-btn" onClick={toggleEol} disabled={!eol} title="Click to switch line endings">{eol || 'LF'}</button><span>UTF-8{tab?.file.bom ? ' BOM' : ''}</span>
        <select aria-label="Editor language" value={tab?.model.getLanguageId() ?? 'plaintext'} disabled={!tab || Boolean(diff)} onChange={(e) => { if (tab) { monaco.editor.setModelLanguage(tab.model, e.target.value); changed() } }}>
          {editorLanguages().sort((a, b) => a.id.localeCompare(b.id)).map((lang) => <option value={lang.id} key={lang.id}>{lang.aliases?.[0] ?? lang.id}</option>)}
        </select>
        <span className="status-bell" style={{ position: 'relative' }}><button className="status-btn" onClick={() => setNotifOpen((o) => !o)} aria-label="Notifications" aria-expanded={notifOpen} title="Notifications"><IconBell width={12} height={12} /></button>
          {notifOpen ? <div className="notif-popover" role="menu">
            <div className="notif-head"><strong>Notifications</strong><button className="btn tiny" onClick={() => useStore.getState().clearToasts()}>Clear</button></div>
            {toasts.length ? toasts.slice().reverse().map((t, i) => <div key={i} className={`notif-item ${t.kind}`}>{t.text}</div>) : <p className="notif-empty">No notifications.</p>}
          </div> : null}
        </span></footer>
    </section>
    {hasRight ? <PanelEdge id="code-right" panel=".code-workspace > :is(.code-ask, .code-preview)" cssVar="--code-right-w" label="Resize the right panel" min={260} max={1000} edge="left" /> : null}
    {ask ? <aside className="code-ask" aria-label="Ask agent" style={{ gridColumn: hasRight ? (sidebar ? 4 : 3) : undefined }}>
      <div className="code-section-head"><strong>ASK AGENT</strong><button className="tab-close" aria-label="Close Ask agent" onClick={() => setAsk(false)}><IconClose width={12} height={12} aria-hidden /></button></div>
      <p className="tree-note">{tab && active ? `About ${selection ? `lines ${selection[0]}–${selection[1]} of` : 'all of'} ${active}. Select code to narrow it.` : 'Open a file first.'} Answers come from the planner model in Settings; nothing is saved until you save.</p>
      <textarea className="textarea" aria-label="Question for the agent" rows={4} maxLength={4000} placeholder="Explain this, find the bug, add error handling…" value={question} onChange={(e) => setQuestion(e.target.value)} {...attach.handlers}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void askAgent('ask') } }} />
      {attach.strip}
      <div className="code-ask-actions">{attach.button}<button className="btn" disabled={!tab || !question.trim() || Boolean(asking)} onClick={() => void askAgent('ask')}>{asking === 'ask' ? 'Asking…' : 'Ask'}</button>
        <button className="btn" disabled={!tab || !question.trim() || Boolean(asking)} onClick={() => void askAgent('edit')}>{asking === 'edit' ? 'Writing edit…' : 'Propose edit'}</button>
        <button className="btn primary" disabled={!question.trim() || Boolean(asking)} onClick={() => void askChange()} title="Change or create several files; your open tabs are the context">{asking === 'change' ? 'Changing files…' : 'Change files'}</button></div>
      {askError ? <p className="editor-error" role="alert">{askError}</p> : null}
      {asking ? <p className="tree-note" role="status">Waiting for the model. This can take a minute.</p> : null}
      {reply ? <div className="code-ask-reply"><small className="dim">{reply.model} · {reply.path}</small><div className="code-ask-text">{reply.answer || 'The agent sent only the edit.'}</div>
        {proposal ? <button className="btn tiny" onClick={() => showProposal(proposal)}>Review proposed edit</button> : null}</div> : null}
      {changes.length ? <div className="code-ask-reply" aria-label="Proposed file changes"><b>{changes.length} file{changes.length === 1 ? '' : 's'} to review</b>
        {changes.map((c) => <div className="change-row" key={c.path}><button className="change-path" onClick={() => showChange(c)} title={`Review ${c.path}`}>{c.created ? <span className="badge">new</span> : null} {c.path}</button>
          <button className="btn tiny" onClick={() => dropChange(c)}>Reject</button><button className="btn tiny primary" onClick={() => void acceptChange(c)}>Accept</button></div>)}
        <button className="btn tiny" onClick={() => void acceptAll()}>Accept all into the editor</button></div> : null}
    </aside> : preview ? <aside className="code-preview" style={{ gridColumn: hasRight ? (sidebar ? 4 : 3) : undefined }}><Preview /></aside> : null}
    {create ? <Modal title={create === 'copy' ? 'Save a copy' : `New ${create}`} onClose={() => setCreate(null)} narrow><form onSubmit={(event) => {
      event.preventDefault(); if (busy) return; setBusy(true)
      const copy = create === 'copy' && tab ? { text: tab.model.getValue(), bom: tab.file.bom } : null
      void guard(async () => {
        await window.ventriee.filesCreate(project.id, newPath, create === 'folder')
        if (copy) {
          const blank = await window.ventriee.filesRead(project.id, newPath)
          await window.ventriee.filesSave(project.id, { ...blank, ...copy })
        }
      }).then((result) => {
        if (result !== null) { if (create !== 'folder') void open(newPath); setCreate(null); setRevision((v) => v + 1) }
      }).finally(() => setBusy(false))
    }}><label className="field-label" htmlFor="new-file-path">Path relative to project root</label><input id="new-file-path" className="input" autoFocus value={newPath} onChange={(e) => setNewPath(e.target.value)} placeholder={create !== 'folder' ? 'src/example.ts' : 'src/components'} required /><p className="hint">The parent folder must already exist.</p><button className="btn primary" disabled={busy || !newPath.trim()}>{create === 'copy' ? 'Save copy' : `Create ${create}`}</button></form></Modal> : null}
    {palette ? <Modal title="Command palette" onClose={() => setPalette(false)} narrow><input className="input" autoFocus aria-label="Type a command" placeholder="Type a command…" value={command} onChange={(e) => setCommand(e.target.value)} onKeyDown={(event) => {
      if (event.key === 'Enter' && shownCommands[0]) { event.preventDefault(); runCommand(shownCommands[0]) }
      if (event.key === 'ArrowDown') { event.preventDefault(); document.querySelector<HTMLButtonElement>('.palette-list button')?.focus() }
    }} />
      <div className="quick-files palette-list" onKeyDown={(event) => {
        const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
        const at = items.indexOf(document.activeElement as HTMLButtonElement)
        if (event.key === 'ArrowDown' && at < items.length - 1) { event.preventDefault(); items[at + 1].focus() }
        if (event.key === 'ArrowUp') { event.preventDefault(); if (at > 0) items[at - 1].focus(); else document.querySelector<HTMLInputElement>('[aria-label="Type a command"]')?.focus() }
      }}>{shownCommands.length ? shownCommands.map((c) => <button key={c.label} onClick={() => runCommand(c)}><span>{c.label}</span>{c.keys ? <kbd>{c.keys}</kbd> : null}</button>) : <p>No matching commands.</p>}</div></Modal> : null}
    {moving ? <Modal title={`Rename or move ${moving.directory ? 'folder' : 'file'}`} onClose={() => setMoving(null)} narrow><form onSubmit={(event) => {
      event.preventDefault(); if (busy) return; setBusy(true)
      void move(moving, newPath.trim()).then((ok) => { if (ok) setMoving(null) }).finally(() => setBusy(false))
    }}><label className="field-label" htmlFor="move-path">New path, relative to the project</label>
      <input id="move-path" className="input" autoFocus value={newPath} onChange={(e) => setNewPath(e.target.value)} onFocus={(e) => { const name = e.target.value.lastIndexOf('/') + 1; e.target.setSelectionRange(name, e.target.value.length) }} required />
      <p className="hint">Change the name to rename it. Change the folders in the path to move it; the destination folder must exist.</p>
      <button className="btn primary" disabled={busy || !newPath.trim() || newPath.trim() === moving.path}>Rename</button></form></Modal> : null}
    {symbolPick ? <Modal title="Go to symbol" onClose={() => setSymbolPick(false)} narrow><input className="input" autoFocus aria-label="Find a symbol" placeholder="Class, function, method…" value={symbolQuery} onChange={(e) => setSymbolQuery(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter' && symbolHits[0]) { e.preventDefault(); void openAt(symbolHits[0].path, symbolHits[0].line, symbolHits[0].column); setSymbolPick(false) } }} />
      <div className="quick-files">{symbolHits.map((h, i) => <button key={i} onClick={() => { void openAt(h.path, h.line, h.column); setSymbolPick(false) }}><span>{h.name} <small className="dim">{SYMBOL_KINDS[h.kind]}</small></span> <small className="dim">{h.path}:{h.line}</small></button>)}
        {symbolQuery.trim() && !symbolHits.length ? <p>No matching symbols.</p> : null}</div>
      <p className="hint">TypeScript and JavaScript project files, plus what running language servers know.</p></Modal> : null}
    {taskPick ? <Modal title="Run a task" onClose={() => setTaskPick(null)} narrow><input className="input" autoFocus aria-label="Find a task" placeholder="Filter tasks…" value={taskQuery} onChange={(e) => setTaskQuery(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter' && shownTasks[0]) { e.preventDefault(); runInPanel(shownTasks[0].label, shownTasks[0].command); setTaskPick(null) } }} />
      <div className="quick-files">{shownTasks.length ? shownTasks.map((t) => <button key={`${t.source}:${t.label}`} title={t.detail ?? t.command} onClick={() => { runInPanel(t.label, t.command); setTaskPick(null) }}><span>{t.label}</span> <small className="dim">{t.source}</small></button>)
        : <p>{taskPick.length ? 'No matching tasks.' : 'This project defines no tasks. Add .vscode/tasks.json, package.json scripts, or a Makefile.'}</p>}</div>
      <p className="hint">Runs in the Run panel. Errors from tsc, ESLint, gcc/clang, Rust and Go appear in Problems.</p></Modal> : null}
    {branchPick ? <Modal title="Switch or create a branch" onClose={() => setBranchPick(false)} narrow>
      <div className="quick-files">{(git?.branches ?? []).map((b) => <button key={b} className={b === git?.branch ? 'on' : ''} onClick={() => void switchBranch(b)}>{b}{b === git?.branch ? ' ✓' : ''}</button>)}
        {!git?.branches.length ? <p>No branches found.</p> : null}</div>
      <form onSubmit={(e) => { e.preventDefault(); if (branchNew.trim()) void createBranch(branchNew.trim()) }}>
        <label className="field-label" htmlFor="new-branch">New branch name</label>
        <input id="new-branch" className="input" autoFocus aria-label="New branch name" placeholder="Create a new branch…" value={branchNew} onChange={(e) => setBranchNew(e.target.value)} />
        <button className="btn primary" disabled={!branchNew.trim()}>Create Branch</button>
      </form>
      <p className="hint">Click a branch to switch to it. Creating one also switches to it.</p>
    </Modal> : null}
    {quick ? <Modal title="Go to file" onClose={() => setQuick(false)} narrow><input className="input" autoFocus aria-label="Find a file by path" placeholder="Search file paths…" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(event) => {
      if (event.key === 'Enter' && matches[0] && !searching) { event.preventDefault(); void open(matches[0].path); setQuick(false) }
      if (event.key === 'ArrowDown') { event.preventDefault(); document.querySelector<HTMLButtonElement>('.quick-files button')?.focus() }
    }} />
      <div className="quick-files">{searching ? <p role="status">Searching…</p> : matches.length ? matches.map((file) => <button key={file.path} onClick={() => { void open(file.path); setQuick(false) }}>{file.path}</button>) : <p>No matching files.</p>}</div><p className="hint">Up to 100 results across 5,000 entries. Dependency and build folders are hidden.</p></Modal> : null}
    {cloneOpen ? <Modal title="Clone Git Repository" onClose={() => setCloneOpen(false)} narrow><form onSubmit={(event) => {
      event.preventDefault(); if (!cloneUrl.trim() || !cloneParent.trim()) return
      void window.ventriee.cloneProject({ url: cloneUrl.trim(), parent: cloneParent.trim() }).then(() => { setCloneOpen(false); setCloneUrl(''); setCloneParent('') }).catch((error) => useStore.getState().notify(String(error), 'error'))
    }}><label className="field-label" htmlFor="clone-url">Repository URL</label>
      <input id="clone-url" className="input" autoFocus placeholder="https://github.com/owner/repo.git" value={cloneUrl} onChange={(e) => setCloneUrl(e.target.value)} required />
      <label className="field-label" htmlFor="clone-parent">Destination folder</label>
      <div className="clone-parent-row"><input id="clone-parent" className="input" readOnly placeholder="Choose a parent folder…" value={cloneParent} onClick={() => void window.ventriee.pickFolder().then((p) => p && setCloneParent(p))} />
        <button type="button" className="btn" onClick={() => void window.ventriee.pickFolder().then((p) => p && setCloneParent(p))}>Browse…</button></div>
      <p className="hint">Clones into a new sub-folder under the destination and opens it as a project.</p>
      <button className="btn primary" disabled={!cloneUrl.trim() || !cloneParent.trim()}>Clone</button></form></Modal> : null}
  </div>
}
