import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { homepage } from '../../shared/auth-config'
import { guard, useStore, type Panel } from './store'
import { Modal, NewProjectDialog, Toast } from './shell'
import Loader from './components/kokonutui/loader'
import GradientButton from './components/kokonutui/gradient-button'
import TypewriterTitle from './components/kokonutui/type-writer'
import { Floor } from './components/Floor'
import { Rail } from './components/Rail'
import { Preview } from './components/Preview'
import { CommandBar } from './components/CommandBar'
import { Inspector } from './components/Inspector'
import { Workspace } from './components/Workspace'
import { Dashboard } from './components/Dashboard'
import { SideChat } from './components/SideChat'
import { SimpleMode } from './components/SimpleMode'
import { OrgPicker } from './components/OrgPicker'
import { SettingsPanel } from './panels/SettingsPanel'
import { MemoryPanel } from './panels/MemoryPanel'
import { AutomationsPanel, SkillsPanel } from './panels/SkillsPanel'
import { ProjectPanel } from './panels/ProjectPanel'
import { RunsPanel } from './panels/RunsPanel'
import { ClientsPanel } from './panels/ClientsPanel'
import { ResourcesPanel } from './panels/ResourcesPanel'
import { SecurityPanel } from './panels/SecurityPanel'
import { CompliancePanel } from './panels/CompliancePanel'
import { BuildPage } from './panels/BuildPage'
import { MediaPanel } from './panels/MediaPanel'
import { AgentsPanel } from './panels/AgentsPanel'
import { AnalyticsPanel } from './panels/AnalyticsPanel'
import { WorkflowsPanel } from './panels/WorkflowsPanel'
import { BrowserPanel } from './panels/BrowserPanel'
import { RemotePanel } from './panels/RemotePanel'
import { MarketplacePanel } from './panels/MarketplacePanel'
import { HelpPanel } from './panels/HelpPanel'
import { VoiceAssistant } from './components/VoiceAssistant'
import { IconBooks, IconBriefcase, IconChartBar, IconChat, IconChevron, IconClock, IconCloud, IconCode, IconFlow, IconFolder, IconGlobe, IconGrid, IconHelp, IconMemory, IconPlus, IconPulse, IconPuzzle, IconSettings, IconShield, IconScale, IconMedia, IconSidebar, IconSkill, IconSpark, IconStore, IconUsers, IconWindow } from './icons'
import { Dock } from './components/Dock'
import { UpdateNotice } from './components/UpdateNotice'
import { Toolchains } from './components/Toolchains'
import { impact } from './fx'
import { normaliseBackground } from '../../shared/background'
const CodeWorkspace = lazy(() => import('./editor/CodeWorkspace'))

export function App() {
  const snapshot = useStore((s) => s.snapshot)
  const ready = useStore((s) => s.ready)
  const panel = useStore((s) => s.panel)
  const setPanel = useStore((s) => s.setPanel)
  const setSnapshot = useStore((s) => s.setSnapshot)
  const appendOutput = useStore((s) => s.appendOutput)
  const appendChat = useStore((s) => s.appendChat)
  const workspace = useStore((s) => s.workspace)
  const setWorkspace = useStore((s) => s.setWorkspace)
  const selectedAgentId = useStore((s) => s.selectedAgentId)
  const [newProject, setNewProject] = useState(false)
  const [showAdvisor, setShowAdvisor] = useState(false)
  const [switcher, setSwitcher] = useState(false)
  const [apps, setApps] = useState(false)
  // The dock hides until the pointer reaches the bottom edge, then lingers a moment after it leaves.
  const [dockShown, setDockShown] = useState(false)
  const dockTimer = useRef<number>(0)
  const showDock = () => { window.clearTimeout(dockTimer.current); setDockShown(true) }
  const hideDock = () => { window.clearTimeout(dockTimer.current); dockTimer.current = window.setTimeout(() => setDockShown(false), 1200) }
  // A task that turns done while you watch gets the impact effect, on the task counter or the open view's tab.
  const statuses = useRef(new Map<string, string>())
  useEffect(() => {
    let finished = false
    for (const task of snapshot?.tasks ?? []) {
      const before = statuses.current.get(task.id)
      if (task.status === 'done' && before && before !== 'done') finished = true
      statuses.current.set(task.id, task.status)
    }
    if (finished) impact(document.querySelector('[data-fx-anchor="tasks"]') ?? document.querySelector('.dock-item.on'))
  }, [snapshot?.tasks])
  const [codeOpened, setCodeOpened] = useState(false)
  useEffect(() => { if (workspace === 'code') setCodeOpened(true) }, [workspace])
  const theme = snapshot?.settings.theme ?? 'dark'
  const accent = snapshot?.settings.accent ?? ''
  const background = normaliseBackground(snapshot?.settings.background)
  useEffect(() => {
    const root = document.documentElement
    const media = window.matchMedia('(prefers-color-scheme: light)')
    let vars: string[] = []
    let cancelled = false
    const apply = () => { if (!theme.startsWith('plugin:')) root.dataset.theme = theme === 'system' ? (media.matches ? 'light' : 'dark') : theme }
    // the owner's accent sits on top of every theme, plugin ones included
    const applyAccent = () => { if (accent) root.style.setProperty('--accent', accent); else root.style.removeProperty('--accent') }
    const applyBg = () => {
      if (background.startsWith('image:')) { root.dataset.bg = 'image'; root.style.setProperty('--bg-image', `url("${background.slice(6)}")`) }
      else { root.dataset.bg = background === 'gradient' ? '' : background; root.style.removeProperty('--bg-image') }
    }
    apply()
    applyAccent()
    applyBg()
    if (theme.startsWith('plugin:')) {
      const [, pluginId, themeId] = theme.split(':')
      void window.ventriee.pluginList().then((list) => {
        if (cancelled) return
        const t = list.find((p) => p.id === pluginId)?.themes.find((x) => x.id === themeId)
        root.dataset.theme = t?.base ?? 'dark'
        for (const [k, v] of Object.entries(t?.colors ?? {})) root.style.setProperty(k, v)
        applyAccent()
        applyBg()
        vars = Object.keys(t?.colors ?? {})
      }).catch(() => { root.dataset.theme = 'dark' })
    }
    media.addEventListener('change', apply)
    return () => { cancelled = true; media.removeEventListener('change', apply); for (const k of vars) root.style.removeProperty(k); root.style.removeProperty('--accent'); root.style.removeProperty('--bg-image'); delete root.dataset.bg }
  }, [theme, accent, background])

  useEffect(() => {
    let mounted = true
    void guard(() => window.ventriee.snapshot()).then((snap) => {
      if (mounted && snap) setSnapshot(snap)
    })
    const offPatch = window.ventriee.onPatch((snap) => setSnapshot(snap))
    const offOutput = window.ventriee.onOutput((payload) => appendOutput(payload.agentId, payload.chunk))
    const offChat = window.ventriee.onChatChunk((payload) => appendChat(payload.messageId, payload.chunk))
    return () => {
      mounted = false
      offPatch()
      offOutput()
      offChat()
    }
  }, [setSnapshot, appendOutput, appendChat])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        document.getElementById('owner-input')?.focus()
      }
      if (e.key === 'Escape' && useStore.getState().selectedAgentId) {
        useStore.getState().select(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // first run opens the dialog once; creating a project (from any surface) closes it
  const hasProjects = Boolean(snapshot && snapshot.projects.length > 0)
  const autoOpened = useRef(false)
  useEffect(() => {
    if (!ready || !snapshot || autoOpened.current) return
    autoOpened.current = true
    if (snapshot.projects.length === 0) setNewProject(true)
  }, [ready, snapshot])
  useEffect(() => {
    if (hasProjects) setNewProject(false)
  }, [hasProjects])

  if (!ready || !snapshot) {
    return (
      <div className="app">
        <Loader title="Starting Ventriee" subtitle="Restoring your workspace…" />
        <TypewriterTitle
          className="startup-typewriter"
          textClassName="text-[13px] text-[color:var(--muted)]"
          sequences={[{ text: 'Bringing your team online…' }, { text: 'Restoring sessions…' }, { text: 'Loading projects…' }]}
          autoLoop
          typingSpeed={45}
          startDelay={300}
        />
      </div>
    )
  }

  if (snapshot.settings.simpleMode) return <SimpleMode />

  const project = snapshot.projects.find((p) => p.id === snapshot.activeProjectId) ?? null
  const working = snapshot.agents.filter((a) => a.status === 'working').length
  const configured = snapshot.providers.filter((p) => p.available).length
  const sessionNumber = snapshot.conversations.findIndex((c) => c.id === snapshot.conversation?.id) + 1
  const sessionTitle = snapshot.conversation?.title || (sessionNumber ? `Session ${sessionNumber}` : 'Chat')

  return (
    <div className="shell">
    <div className="app">
      <header className="topbar">
        <button className="tb-title" onClick={() => setSwitcher((v) => !v)} title={project?.path} aria-expanded={switcher} aria-label="Projects and sessions">
          <span className="tb-session">{workspace === 'plan' ? sessionTitle : workspace === 'code' ? 'Code' : workspace === 'home' ? 'Dashboard' : 'Office'}</span>
          {project ? <span className="tb-project">{project.name}</span> : null}
        </button>
        <div className="tb-spacer" />
        <UpdateNotice />
        <OrgPicker />
        <button className={`icon-btn${showAdvisor ? ' active' : ''}`} onClick={() => setShowAdvisor((v) => !v)} title="Side chat" aria-label="Side chat">
          <IconSpark />
        </button>
        {switcher ? <ProjectSwitcher onClose={() => setSwitcher(false)} onNewProject={() => { setSwitcher(false); setNewProject(true) }} /> : null}
      </header>

      {workspace === 'home' ? (
        <Dashboard onNewProject={() => setNewProject(true)} />
      ) : workspace === 'plan' ? (
        <Workspace />
      ) : workspace === 'office' ? (
        <>
          <div className="main">
            <div className="floor-wrap">
              <Floor onNewProject={() => setNewProject(true)} />
              {selectedAgentId ? <Inspector agentId={selectedAgentId} /> : null}
            </div>
            <aside className="side">
              <Preview />
              <Rail />
            </aside>
          </div>
          <CommandBar />
        </>
      ) : null}
      {codeOpened && project ? <Suspense fallback={workspace === 'code' ? <div className="code-empty">Loading code workspace…</div> : null}>
        <CodeWorkspace key={project.id} project={project} visible={workspace === 'code'} onNavigate={setWorkspace} />
      </Suspense> : workspace === 'code' && !project ? <div className="code-empty"><p>Create a project to open its files.</p><button className="btn primary" onClick={() => setNewProject(true)}>Create project</button></div> : null}

      <div className={`dock-bar${dockShown || apps ? ' show' : ''}`} onMouseEnter={showDock} onMouseLeave={hideDock} onFocus={showDock} onBlur={hideDock}><Dock label="Navigate" items={[
        { id: 'plan', label: 'Chat', icon: <IconChat width={22} height={22} />, active: workspace === 'plan' && panel === 'none', onSelect: () => { setPanel('none'); setWorkspace('plan') } },
        { id: 'code', label: 'Code', icon: <IconCode width={22} height={22} />, active: workspace === 'code' && panel === 'none', onSelect: () => { setPanel('none'); setWorkspace('code') } },
        { id: 'home', label: 'Dashboard', icon: <IconGrid width={22} height={22} />, active: workspace === 'home' && panel === 'none', onSelect: () => { setPanel('none'); setWorkspace('home') } },
        { id: 'office', label: working > 0 ? `Office, ${working} working` : 'Office', icon: <IconUsers width={22} height={22} />, active: workspace === 'office' && panel === 'none', onSelect: () => { setPanel('none'); setWorkspace('office') },
          extra: working > 0 ? <span className="ws-live" aria-hidden /> : null },
        { id: 'apps', label: 'All pages', icon: <IconSkill width={22} height={22} />, active: apps || !['none', 'settings'].includes(panel), onSelect: () => setApps((v) => !v), divider: true },
        { id: 'settings', label: 'Settings', icon: <IconSettings width={22} height={22} />, active: panel === 'settings', onSelect: () => { setApps(false); setPanel(panel === 'settings' ? 'none' : 'settings') } }
      ]} /></div>
      {apps ? <Launcher onClose={() => setApps(false)} onOpen={(p) => { setApps(false); setPanel(p) }} onProjects={() => { setApps(false); setSwitcher(true) }} /> : null}
      {newProject ? <NewProjectDialog onClose={() => setNewProject(false)} /> : null}
      {panel === 'settings' ? <SettingsPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'runs' ? <RunsPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'memory' ? <MemoryPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'skills' ? <SkillsPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'automations' ? <AutomationsPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'project' ? <ProjectPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'clients' ? <ClientsPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'resources' ? <ResourcesPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'security' ? <SecurityPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'compliance' ? <CompliancePanel onClose={() => setPanel('none')} /> : null}
      {panel === 'media' ? <MediaPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'build' ? <BuildPage onClose={() => setPanel('none')} /> : null}
      {panel === 'agents' ? <AgentsPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'analytics' ? <AnalyticsPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'workflows' ? <WorkflowsPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'browser' ? <BrowserPanel onClose={() => setPanel('none')} /> : null}
      {panel === 'remote' ? <RemotePanel onClose={() => setPanel('none')} /> : null}
      {panel === 'marketplace' ? <MarketplacePanel onClose={() => setPanel('none')} /> : null}
      {panel === 'help' ? <HelpPanel onClose={() => setPanel('none')} /> : null}
      <VoiceAssistant />
      {!project && snapshot.projects.length > 0 ? (
        <Modal title="No active project" onClose={() => setPanel('none')} narrow>
          <p className="dim text-sm">
            Pick a project, or create a new one.
          </p>
        </Modal>
      ) : null}
      {project && configured === 0 && !snapshot.settings.onboardingSeen ? (
        <OnboardingModal onClose={() => void guard(() => window.ventriee.saveSettings({ onboardingSeen: true }))} />
      ) : null}
      {showAdvisor ? <SideChat onClose={() => setShowAdvisor(false)} /> : null}
      <Toast />
    </div>
    </div>
  )
}

/** First-run: no engine is usable yet, tell the owner what to install or configure. */
function OnboardingModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Set up an engine to start" onClose={onClose} narrow>
      <p className="dim text-sm lh-relaxed">
        Ventriee runs agents through CLI tools or API providers. None are ready on this machine yet. Pick one path:
      </p>
      <div className="kv-row space-above">
        <div className="kv-row-main">
          <div className="kv-row-title">CLI agent (recommended)</div>
          <div className="kv-row-sub">
            Install and sign in to one of these, then restart: OpenCode (<span className="mono">npm i -g opencode-ai</span>), Claude Code (<span className="mono">claude</span>), Codex, or Ollama.
          </div>
        </div>
      </div>
      <div className="kv-row">
        <div className="kv-row-main">
          <div className="kv-row-title">API provider</div>
          <div className="kv-row-sub">Add a provider and API key in Settings → Providers (OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek, Mistral, local Ollama/LM Studio).</div>
        </div>
      </div>
      <div className="section-label space-above">Your coding tools</div>
      <Toolchains />
      <div className="flex gap-8 space-above">
        <GradientButton variant="purple" onClick={onClose}>I'll set it up</GradientButton>
        <button className="btn" onClick={() => void guard(() => window.ventriee.openExternal(`${homepage}#engines`))}>
          Read the guide
        </button>
      </div>
    </Modal>
  )
}

type Page = { panel: Panel | 'projects'; label: string; icon: ReactNode }
/** Launcher pages: category → sub-group → pages. */
const CATEGORIES: { name: string; groups: { name: string; pages: Page[] }[] }[] = [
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

/** Every page that is not in the dock, as category tabs with labelled sub-groups above it. */
function Launcher({ onClose, onOpen, onProjects }: { onClose: () => void; onOpen: (panel: Panel) => void; onProjects: () => void }) {
  const [cat, setCat] = useState(0)
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc) }, [onClose])
  const open = (p: Page) => (p.panel === 'projects' ? onProjects() : onOpen(p.panel))
  return <>
    <div className="launcher-scrim" onClick={onClose} aria-hidden />
    <div className="launcher" role="dialog" aria-label="All pages">
      <div className="launcher-tabs" role="tablist">
        {CATEGORIES.map((c, i) => <button key={c.name} role="tab" aria-selected={i === cat} className={i === cat ? 'on' : ''} onClick={() => setCat(i)} autoFocus={i === 0}>{c.name}</button>)}
      </div>
      {CATEGORIES[cat].groups.map((g) => <section key={g.name} className="launcher-group">
        <div className="launcher-group-label">{g.name}</div>
        <div className="launcher-grid">
          {g.pages.map((p) => <button key={p.panel} className="launcher-item" onClick={() => open(p)}><span className="launcher-icon">{p.icon}</span>{p.label}</button>)}
        </div>
      </section>)}
    </div>
  </>
}

const switchProject = async (projectId: string) => {
  const state = useStore.getState()
  if (projectId === state.snapshot?.activeProjectId) return true
  if (state.editorDirty && !window.confirm('Discard unsaved code edits and switch projects?')) return false
  return (await guard(() => window.ventriee.selectProject(projectId))) !== null
}

/** Popover from the top bar title: switch projects and their sessions, or start new ones. */
function ProjectSwitcher({ onClose, onNewProject }: { onClose: () => void; onNewProject: () => void }) {
  const snapshot = useStore((s) => s.snapshot)!
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc) }, [onClose])

  const toggle = (id: string) => setCollapsed((old) => { const next = new Set(old); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const openSession = async (projectId: string, conversationId: string) => {
    if (!(await switchProject(projectId))) return
    await guard(() => window.ventriee.chatSessionSelect(projectId, conversationId))
    useStore.getState().setWorkspace('plan'); onClose()
  }
  const newSession = async (projectId: string) => {
    if (!(await switchProject(projectId))) return
    await guard(() => window.ventriee.chatSessionNew(projectId))
    useStore.getState().setWorkspace('plan'); onClose()
  }
  const openFolder = async () => {
    const picked = await guard(() => window.ventriee.pickFolder())
    if (!picked) return
    const name = picked.split(/[\\/]/).filter(Boolean).pop() ?? 'Untitled project'
    if (await guard(() => window.ventriee.createProject({ name, path: picked, description: '', template: 'empty' }))) onClose()
  }

  const activeId = snapshot.activeProjectId
  return <>
    <div className="switcher-scrim" onClick={onClose} aria-hidden />
    <div className="switcher" role="dialog" aria-label="Projects and sessions">
      <div className="switcher-actions">
        <button className="btn primary" disabled={!activeId} onClick={() => void newSession(activeId!)}><IconPlus width={14} height={14} /> New session</button>
        <button className="btn" onClick={onNewProject}><IconFolder width={14} height={14} /> New project</button>
        <button className="btn" onClick={() => void openFolder()}><IconFolder width={14} height={14} /> Open folder</button>
      </div>
      {snapshot.projects.length ? snapshot.projects.map((project) => {
        const active = project.id === activeId
        const sessions = snapshot.sessionIndex.filter((s) => s.projectId === project.id)
        const isOpen = !collapsed.has(project.id)
        return <section key={project.id} className="switcher-project">
          <div className="switcher-project-head">
            <button className="switcher-project-name" aria-expanded={isOpen} onClick={() => toggle(project.id)} title={project.path}>
              <IconChevron width={12} height={12} aria-hidden style={{ transform: isOpen ? undefined : 'rotate(-90deg)' }} />
              <span className="truncate">{project.name}</span>
            </button>
            <button className="switcher-icon" aria-label={`New session in ${project.name}`} title="New session" onClick={() => void newSession(project.id)}><IconPlus width={13} height={13} /></button>
            <button className="switcher-icon" aria-label={`Open ${project.name} in a new window`} title="Open in a new window" onClick={() => void guard(() => window.ventriee.openProjectWindow(project.id))}><IconWindow width={13} height={13} /></button>
          </div>
          {isOpen ? <div className="switcher-sessions">
            {sessions.length ? sessions.map((s, i) => {
              const current = active && s.id === snapshot.conversation?.id
              const parentIdx = s.branchedFrom ? sessions.findIndex((p) => p.id === s.branchedFrom) : -1
              return <button key={s.id} className={`switcher-session${current ? ' on' : ''}`} aria-current={current ? 'page' : undefined} onClick={() => void openSession(project.id, s.id)}>
                <span className="truncate">{s.title || `Session ${i + 1}`}{parentIdx !== -1 ? ` (from Session ${parentIdx + 1})` : ''}</span>
                {active && snapshot.running && current ? <span className="switcher-live" aria-label="Run in progress" /> : null}
              </button>
            }) : <button className="switcher-session faint" onClick={() => void newSession(project.id)}>Start a session</button>}
          </div> : null}
        </section>
      }) : <p className="switcher-empty">No projects yet. <button className="ghost-link" onClick={onNewProject}>Create one</button></p>}
    </div>
  </>
}
