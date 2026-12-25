import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { guard, useStore, type Panel, type Workspace } from '../store'
import { ResizeHandle, useDragSize, useSizeVar } from './Resize'
import ActionSearchBar, { type CommandItem } from './kokonutui/action-search-bar'
import { IconBooks, IconBriefcase, IconChartBar, IconChat, IconChevron, IconClock, IconCloud, IconCode, IconFlow, IconFolder, IconGlobe, IconGrid, IconHelp, IconMedia, IconMemory, IconPalette, IconPlus, IconPulse, IconPuzzle, IconScale, IconSettings, IconShield, IconSidebar, IconSkill, IconSpark, IconStore, IconUsers } from '../icons'

type Page = { panel: Exclude<Panel, 'none'>; label: string; icon: ReactNode; keywords?: string[] }
/**
 * Every page outside the four workspaces, grouped by what it is about. The sidebar and the palette both read this one
 * list, and a page's own title uses the same words. `closed` groups start folded; `foot` pages sit at the bottom.
 */
export const CATEGORIES: { name: string; closed?: boolean; foot?: boolean; pages: Page[] }[] = [
  { name: 'This project', pages: [
    { panel: 'build', label: 'Build plan', icon: <IconPuzzle />, keywords: ['prompt', 'assign', 'brief'] },
    { panel: 'runs', label: 'Runs', icon: <IconPulse />, keywords: ['history', 'undo', 'cost'] },
    { panel: 'media', label: 'Media', icon: <IconMedia />, keywords: ['image', 'video', 'audio'] },
    { panel: 'security', label: 'Security', icon: <IconShield />, keywords: ['scan', 'review'] },
    { panel: 'compliance', label: 'Compliance', icon: <IconScale />, keywords: ['legal', 'licence', 'privacy'] },
    { panel: 'project', label: 'Project details', icon: <IconFolder />, keywords: ['name', 'folder', 'environment variables'] }
  ] },
  { name: 'AI team', pages: [
    { panel: 'agents', label: 'Agents', icon: <IconUsers />, keywords: ['workers'] },
    { panel: 'skills', label: 'Skills', icon: <IconSkill /> },
    { panel: 'memory', label: 'Memory', icon: <IconMemory /> },
    { panel: 'resources', label: 'Resources', icon: <IconBooks />, keywords: ['library'] }
  ] },
  { name: 'Automate', closed: true, pages: [
    { panel: 'workflows', label: 'Workflows', icon: <IconFlow /> },
    { panel: 'automations', label: 'Schedules', icon: <IconClock />, keywords: ['automations'] },
    { panel: 'browser', label: 'Browser tests', icon: <IconGlobe />, keywords: ['automation'] },
    { panel: 'remote', label: 'Remote agents', icon: <IconCloud />, keywords: ['ssh', 'cloud'] }
  ] },
  { name: 'Business', closed: true, pages: [
    { panel: 'clients', label: 'Clients', icon: <IconBriefcase />, keywords: ['leads', 'crm'] },
    { panel: 'analytics', label: 'Usage', icon: <IconChartBar />, keywords: ['analytics', 'tokens', 'cost'] }
  ] },
  { name: 'Ventriee', foot: true, pages: [
    { panel: 'marketplace', label: 'Marketplace', icon: <IconStore />, keywords: ['plugins', 'mcp'] },
    { panel: 'help', label: 'Help', icon: <IconHelp />, keywords: ['guide'] },
    { panel: 'settings', label: 'Settings', icon: <IconSettings />, keywords: ['preferences', 'providers', 'theme'] }
  ] }
]

export const WORKSPACES: { id: Workspace; label: string; icon: ReactNode }[] = [
  { id: 'plan', label: 'Chat', icon: <IconChat /> },
  { id: 'code', label: 'Code', icon: <IconCode /> },
  { id: 'home', label: 'Dashboard', icon: <IconGrid /> },
  { id: 'office', label: 'Office', icon: <IconUsers /> }
]

export const switchProject = async (projectId: string) => {
  const state = useStore.getState()
  if (projectId === state.snapshot?.activeProjectId) return true
  if (state.editorDirty && !window.confirm('Discard unsaved code edits and switch projects?')) return false
  return (await guard(() => window.ventriee.selectProject(projectId))) !== null
}

export const openSession = async (projectId: string, conversationId: string) => {
  if (!(await switchProject(projectId))) return false
  await guard(() => window.ventriee.chatSessionSelect(projectId, conversationId))
  useStore.getState().setWorkspace('plan')
  useStore.getState().setPanel('none')
  return true
}

export const newSession = async (projectId: string) => {
  if (!(await switchProject(projectId))) return false
  await guard(() => window.ventriee.chatSessionNew(projectId))
  useStore.getState().setWorkspace('plan')
  useStore.getState().setPanel('none')
  return true
}

/** The sidebar label of a page, for the top bar. */
export const pageLabel = (panel: Panel) => CATEGORIES.flatMap((c) => c.pages).find((p) => p.panel === panel)?.label ?? ''

const goWorkspace = (id: Workspace) => { useStore.getState().setPanel('none'); useStore.getState().setWorkspace(id) }

const FOLDS = 'ventriee.menu.folds'
const readFolds = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(FOLDS) ?? '{}') ?? {} } catch { return {} } }
/** Dragged narrower than this, the menu shows icons only. */
const ICONS_ONLY = 150

/** Left navigation, most used first: the open project, the four workspaces, its pages by group, then the app's own at the foot. */
export function Sidebar({ onProjects }: { onProjects: () => void }) {
  const workspace = useStore((s) => s.workspace)
  const panel = useStore((s) => s.panel)
  const setPanel = useStore((s) => s.setPanel)
  const project = useStore((s) => s.snapshot?.projects.find((p) => p.id === s.snapshot?.activeProjectId)?.name)
  const working = useStore((s) => s.snapshot?.agents.filter((a) => a.status === 'working').length ?? 0)
  const [folds, setFolds] = useState(readFolds)
  useEffect(() => { try { localStorage.setItem(FOLDS, JSON.stringify(folds)) } catch { /* storage unavailable: folds just do not persist */ } }, [folds])
  // Opening a page from elsewhere unfolds its group, so the current page is always visible in the menu.
  useEffect(() => {
    const home = CATEGORIES.find((c) => c.pages.some((p) => p.panel === panel))
    if (home) setFolds((old) => ({ ...old, [home.name]: false }))
    const frame = requestAnimationFrame(() => document.querySelector('.sidebar-scroll .sidebar-item.on')?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [panel])

  const [size, onPointerDown, dragging, nudge, reset] = useDragSize('.sidebar', 'menu', 'x', 64, 380)
  const icons = size !== null && Number.parseFloat(size) < ICONS_ONLY
  useSizeVar('--sidebar-w', icons ? '64px' : size)

  const row = (p: Page) => (
    <button key={p.panel} className={`sidebar-item${panel === p.panel ? ' on' : ''}`} title={p.label} aria-current={panel === p.panel ? 'page' : undefined} onClick={() => setPanel(p.panel)}>{p.icon}<span>{p.label}</span></button>
  )
  return <>
    <nav className="sidebar" aria-label="Navigate">
      <div className="sidebar-brand"><span className="brand-mark" aria-hidden /><span>Ventriee</span></div>
      <button className="sidebar-project" onClick={onProjects} title="Switch project or session" aria-haspopup="dialog">
        <IconFolder aria-hidden /><span>{project ?? 'Choose a project'}</span><IconChevron width={12} height={12} aria-hidden />
      </button>
      <div className="sidebar-group sidebar-pinned">
        {WORKSPACES.map((w) => (
          <button key={w.id} className={`sidebar-item${workspace === w.id && panel === 'none' ? ' on' : ''}`} title={w.label} aria-current={workspace === w.id && panel === 'none' ? 'page' : undefined} onClick={() => goWorkspace(w.id)}>
            {w.icon}<span>{w.label}</span>
            {w.id === 'office' && working > 0 ? <span className="sidebar-badge" aria-label={`${working} working`}>{working}</span> : null}
          </button>
        ))}
      </div>
      <div className="sidebar-scroll">
        {CATEGORIES.filter((c) => !c.foot).map((c) => {
          const folded = folds[c.name] ?? Boolean(c.closed)
          return (
            <div key={c.name} className="sidebar-group">
              <button className="sidebar-label" title={c.name} aria-expanded={!folded} onClick={() => setFolds((old) => ({ ...old, [c.name]: !folded }))}>
                <span>{c.name}</span><IconChevron width={11} height={11} aria-hidden />
              </button>
              {folded ? null : c.pages.map(row)}
            </div>
          )
        })}
      </div>
      <div className="sidebar-foot">
        {CATEGORIES.filter((c) => c.foot).flatMap((c) => c.pages).map(row)}
        <button className="sidebar-item sidebar-collapse" title={icons ? 'Widen the menu' : 'Shrink the menu to icons'} onClick={() => (icons ? reset() : nudge(-1000))}><IconSidebar /><span>Shrink menu</span></button>
      </div>
    </nav>
    <ResizeHandle axis="x" label="Resize the menu" size={size} dragging={dragging} onPointerDown={onPointerDown} onNudge={nudge} onReset={reset} className="edge-menu" style={{ left: 'calc(var(--sidebar-w) - 4px)' }} />
  </>
}

const THEMES = [['light', 'Light'], ['dark', 'Dark'], ['midnight', 'Midnight'], ['system', 'Match system']] as const

/** Ctrl+K palette (KokonutUI action search): jump to any workspace, page, project or session, or run an action. */
export function CommandPalette({ onNewProject, onProjects, onSideChat }: { onNewProject: () => void; onProjects: () => void; onSideChat: () => void }) {
  const snapshot = useStore((s) => s.snapshot)!
  const items = useMemo<CommandItem[]>(() => {
    const active = snapshot.activeProjectId
    const go: CommandItem[] = WORKSPACES.map((w) => ({ id: `ws:${w.id}`, label: w.label, icon: w.icon, group: 'Go to' }))
    const pages: CommandItem[] = CATEGORIES.flatMap((c) => c.pages.map((p) => ({ id: `page:${p.panel}`, label: p.label, icon: p.icon, group: 'Pages', keywords: [c.name, ...(p.keywords ?? [])] })))
    const sessions = snapshot.sessionIndex.filter((s) => s.projectId === active)
    const actions: CommandItem[] = [
      ...(active ? [{ id: 'act:new-session', label: 'New session', icon: <IconPlus />, group: 'Actions', keywords: ['chat'] }] : []),
      { id: 'act:new-project', label: 'New project', icon: <IconFolder />, group: 'Actions' },
      { id: 'act:projects', label: 'Projects and sessions', icon: <IconSidebar />, group: 'Actions' },
      { id: 'act:side-chat', label: 'Toggle side chat', icon: <IconSpark />, group: 'Actions', keywords: ['advisor'] },
      { id: 'act:theme', label: 'Change theme', icon: <IconPalette />, group: 'Actions', placeholder: 'Pick a theme…', keywords: ['dark', 'light', 'appearance'],
        children: THEMES.map(([id, label]) => ({ id: `theme:${id}`, label })) }
    ]
    const projects: CommandItem[] = snapshot.projects.length > 1 ? [{ id: 'nav:projects', label: 'Switch project', icon: <IconSidebar />, group: 'Projects', placeholder: 'Which project?',
      children: snapshot.projects.map((p) => ({ id: `project:${p.id}`, label: p.name, keywords: [p.path] })) }] : []
    const sessionRows: CommandItem[] = active && sessions.length ? [{ id: 'nav:sessions', label: 'Open session', icon: <IconChat />, group: 'Projects', placeholder: 'Which session?',
      children: sessions.map((s, i) => ({ id: `session:${s.id}`, label: s.title || `Session ${i + 1}` })) }] : []
    return [...actions, ...go, ...pages, ...projects, ...sessionRows]
  }, [snapshot.activeProjectId, snapshot.projects, snapshot.sessionIndex])

  const run = async (item: CommandItem) => {
    const [kind, id] = [item.id.slice(0, item.id.indexOf(':')), item.id.slice(item.id.indexOf(':') + 1)]
    const state = useStore.getState()
    if (kind === 'ws') goWorkspace(id as Workspace)
    else if (kind === 'page') state.setPanel(id as Panel)
    else if (kind === 'project') { if (await switchProject(id)) state.setPanel('none') }
    else if (kind === 'session' && snapshot.activeProjectId) await openSession(snapshot.activeProjectId, id)
    else if (kind === 'theme') await guard(() => window.ventriee.saveSettings({ theme: id as 'light' }))
    else if (item.id === 'act:new-session' && snapshot.activeProjectId) await newSession(snapshot.activeProjectId)
    else if (item.id === 'act:new-project') onNewProject()
    else if (item.id === 'act:projects') onProjects()
    else if (item.id === 'act:side-chat') onSideChat()
  }

  return <ActionSearchBar items={items} onSelect={(item) => run(item)} shortcut label="Search Ventriee" placeholder="Search pages, sessions, actions…" className="palette" />
}
