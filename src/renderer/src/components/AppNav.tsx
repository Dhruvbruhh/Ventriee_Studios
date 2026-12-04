import { useMemo, type ReactNode } from 'react'
import { guard, useStore, type Panel, type Workspace } from '../store'
import ActionSearchBar, { type CommandItem } from './kokonutui/action-search-bar'
import { IconBooks, IconBriefcase, IconChartBar, IconChat, IconClock, IconCloud, IconCode, IconFlow, IconFolder, IconGlobe, IconGrid, IconHelp, IconMedia, IconMemory, IconPalette, IconPlus, IconPulse, IconPuzzle, IconScale, IconSettings, IconShield, IconSidebar, IconSkill, IconSpark, IconStore, IconUsers } from '../icons'

type Page = { panel: Panel | 'projects'; label: string; icon: ReactNode }
/** Every page outside the four workspaces: category → sub-group → pages. The sidebar and the palette both read this one list. */
export const CATEGORIES: { name: string; groups: { name: string; pages: Page[] }[] }[] = [
  { name: 'Build', groups: [
    { name: 'Projects', pages: [{ panel: 'projects', label: 'Projects', icon: <IconSidebar /> }, { panel: 'project', label: 'Project', icon: <IconFolder /> }] },
    { name: 'Make', pages: [{ panel: 'build', label: 'Build', icon: <IconPuzzle /> }, { panel: 'runs', label: 'Runs', icon: <IconPulse /> }] },
    { name: 'Automate', pages: [{ panel: 'workflows', label: 'Workflows', icon: <IconFlow /> }, { panel: 'automations', label: 'Automations', icon: <IconClock /> }] }
  ] },
  { name: 'AI', groups: [
    { name: 'Team', pages: [{ panel: 'agents', label: 'Agents', icon: <IconUsers /> }, { panel: 'skills', label: 'Skills', icon: <IconSkill /> }] },
    { name: 'Knowledge', pages: [{ panel: 'memory', label: 'Memory', icon: <IconMemory /> }, { panel: 'resources', label: 'Resources', icon: <IconBooks /> }] }
  ] },
  { name: 'Tools', groups: [
    { name: 'Connect', pages: [{ panel: 'browser', label: 'Browser', icon: <IconGlobe /> }, { panel: 'remote', label: 'Remote', icon: <IconCloud /> }] },
    { name: 'Extend', pages: [{ panel: 'marketplace', label: 'Marketplace', icon: <IconStore /> }, { panel: 'media', label: 'Media', icon: <IconMedia /> }] }
  ] },
  { name: 'Business', groups: [
    { name: 'Clients', pages: [{ panel: 'clients', label: 'Clients', icon: <IconBriefcase /> }, { panel: 'analytics', label: 'Analytics', icon: <IconChartBar /> }] },
    { name: 'Trust', pages: [{ panel: 'security', label: 'Security', icon: <IconShield /> }, { panel: 'compliance', label: 'Compliance', icon: <IconScale /> }] },
    { name: 'Support', pages: [{ panel: 'help', label: 'Help', icon: <IconHelp /> }] }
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
export const pageLabel = (panel: Panel) => panel === 'settings' ? 'Settings' : CATEGORIES.flatMap((c) => c.groups.flatMap((g) => g.pages)).find((p) => p.panel === panel)?.label ?? ''

const goWorkspace = (id: Workspace) => { useStore.getState().setPanel('none'); useStore.getState().setWorkspace(id) }

/** Left navigation: the four workspaces, then every page by category, Settings at the foot. */
export function Sidebar({ onProjects }: { onProjects: () => void }) {
  const workspace = useStore((s) => s.workspace)
  const panel = useStore((s) => s.panel)
  const setPanel = useStore((s) => s.setPanel)
  const working = useStore((s) => s.snapshot?.agents.filter((a) => a.status === 'working').length ?? 0)
  const open = (p: Page) => (p.panel === 'projects' ? onProjects() : setPanel(p.panel))
  return (
    <nav className="sidebar" aria-label="Navigate">
      <div className="sidebar-brand"><span className="brand-mark" aria-hidden /><span>Ventriee</span></div>
      <div className="sidebar-group sidebar-pinned">
        {WORKSPACES.map((w) => (
          <button key={w.id} className={`sidebar-item${workspace === w.id && panel === 'none' ? ' on' : ''}`} aria-current={workspace === w.id && panel === 'none' ? 'page' : undefined} onClick={() => goWorkspace(w.id)}>
            {w.icon}<span>{w.label}</span>
            {w.id === 'office' && working > 0 ? <span className="sidebar-badge" aria-label={`${working} working`}>{working}</span> : null}
          </button>
        ))}
      </div>
      <div className="sidebar-scroll">
        {CATEGORIES.map((c) => (
          <div key={c.name} className="sidebar-group">
            <div className="sidebar-label">{c.name}</div>
            {c.groups.flatMap((g) => g.pages).map((p) => <button key={p.panel} className={`sidebar-item${panel === p.panel ? ' on' : ''}`} aria-current={panel === p.panel ? 'page' : undefined} onClick={() => open(p)}>{p.icon}<span>{p.label}</span></button>)}
          </div>
        ))}
      </div>
      <div className="sidebar-foot">
        <button className={`sidebar-item${panel === 'settings' ? ' on' : ''}`} aria-current={panel === 'settings' ? 'page' : undefined} onClick={() => setPanel(panel === 'settings' ? 'none' : 'settings')}><IconSettings /><span>Settings</span></button>
      </div>
    </nav>
  )
}

const THEMES = [['light', 'Light'], ['dark', 'Dark'], ['midnight', 'Midnight'], ['system', 'Match system']] as const

/** Ctrl+K palette (KokonutUI action search): jump to any workspace, page, project or session, or run an action. */
export function CommandPalette({ onNewProject, onProjects, onSideChat }: { onNewProject: () => void; onProjects: () => void; onSideChat: () => void }) {
  const snapshot = useStore((s) => s.snapshot)!
  const items = useMemo<CommandItem[]>(() => {
    const active = snapshot.activeProjectId
    const go: CommandItem[] = WORKSPACES.map((w) => ({ id: `ws:${w.id}`, label: w.label, icon: w.icon, group: 'Go to' }))
    const pages: CommandItem[] = [
      ...CATEGORIES.flatMap((c) => c.groups.flatMap((g) => g.pages.map((p) => ({ id: `page:${p.panel}`, label: p.label, icon: p.icon, group: 'Pages', keywords: [c.name, g.name] })))),
      { id: 'page:settings', label: 'Settings', icon: <IconSettings />, group: 'Pages', keywords: ['preferences', 'providers'] }
    ]
    const sessions = snapshot.sessionIndex.filter((s) => s.projectId === active)
    const actions: CommandItem[] = [
      ...(active ? [{ id: 'act:new-session', label: 'New session', icon: <IconPlus />, group: 'Actions', keywords: ['chat'] }] : []),
      { id: 'act:new-project', label: 'New project', icon: <IconFolder />, group: 'Actions' },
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
    else if (kind === 'page') { if (id === 'projects') onProjects(); else state.setPanel(id as Panel) }
    else if (kind === 'project') { if (await switchProject(id)) state.setPanel('none') }
    else if (kind === 'session' && snapshot.activeProjectId) await openSession(snapshot.activeProjectId, id)
    else if (kind === 'theme') await guard(() => window.ventriee.saveSettings({ theme: id as 'light' }))
    else if (item.id === 'act:new-session' && snapshot.activeProjectId) await newSession(snapshot.activeProjectId)
    else if (item.id === 'act:new-project') onNewProject()
    else if (item.id === 'act:side-chat') onSideChat()
  }

  return <ActionSearchBar items={items} onSelect={(item) => run(item)} shortcut label="Search Ventriee" placeholder="Search pages, sessions, actions…" className="palette" />
}
