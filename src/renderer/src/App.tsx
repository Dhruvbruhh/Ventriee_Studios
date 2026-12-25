import { PanelEdge } from './components/Resize'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { guard, useStore, type Panel } from './store'
import { Modal, NewProjectDialog, PageMode, Toast } from './shell'
import { CommandPalette, Sidebar, pageLabel, openSession as openProjectSession, newSession as newProjectSession } from './components/AppNav'
import Loader from './components/kokonutui/loader'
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
import { IconChevron, IconFolder, IconPlus, IconSpark, IconWindow } from './icons'
import { UpdateButton, UpdateNotice } from './components/UpdateNotice'
import { SetupGuide } from './components/SetupGuide'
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
  // Closed before a Groq key was saved: out of the way now, back on the next launch.
  const [guideLater, setGuideLater] = useState(false)
  // The "Open setup guide" button in Settings wants the guide even after "later" hid it this session.
  useEffect(() => {
    const show = () => setGuideLater(false)
    window.addEventListener('ventriee:show-setup-guide', show)
    return () => window.removeEventListener('ventriee:show-setup-guide', show)
  }, [])
  // A task that turns done while you watch gets the impact effect, on the task counter or the open view's tab.
  const statuses = useRef(new Map<string, string>())
  useEffect(() => {
    let finished = false
    for (const task of snapshot?.tasks ?? []) {
      const before = statuses.current.get(task.id)
      if (task.status === 'done' && before && before !== 'done') finished = true
      statuses.current.set(task.id, task.status)
    }
    if (finished) impact(document.querySelector('[data-fx-anchor="tasks"]') ?? document.querySelector('.sidebar-item.on'))
  }, [snapshot?.tasks])
  const close = () => setPanel('none')
  // Signed in: the Kokonut-native look (styles.css). The sign-in screen never has it, so it keeps its sky.
  useEffect(() => { const root = document.documentElement; root.dataset.ui = 'native'; return () => { delete root.dataset.ui } }, [])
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

  const guiding = !snapshot.settings.onboardingSeen && !guideLater
  const project = snapshot.projects.find((p) => p.id === snapshot.activeProjectId) ?? null
  const sessionNumber = snapshot.conversations.findIndex((c) => c.id === snapshot.conversation?.id) + 1
  const sessionTitle = snapshot.conversation?.title || (sessionNumber ? `Session ${sessionNumber}` : 'Chat')

  const pages: Record<Exclude<Panel, 'none'>, ReactNode> = {
    settings: <SettingsPanel onClose={close} />,
    runs: <RunsPanel onClose={close} />,
    memory: <MemoryPanel onClose={close} />,
    skills: <SkillsPanel onClose={close} />,
    automations: <AutomationsPanel onClose={close} />,
    project: <ProjectPanel onClose={close} />,
    clients: <ClientsPanel onClose={close} />,
    resources: <ResourcesPanel onClose={close} />,
    security: <SecurityPanel onClose={close} />,
    compliance: <CompliancePanel onClose={close} />,
    media: <MediaPanel onClose={close} />,
    build: <BuildPage onClose={() => setPanel('none')} />,
    agents: <AgentsPanel onClose={close} />,
    analytics: <AnalyticsPanel onClose={close} />,
    workflows: <WorkflowsPanel onClose={close} />,
    browser: <BrowserPanel onClose={close} />,
    remote: <RemotePanel onClose={close} />,
    marketplace: <MarketplacePanel onClose={close} />,
    help: <HelpPanel onClose={close} />
  }
  const onPage = panel !== 'none'
  const heading = onPage ? pageLabel(panel) : workspace === 'plan' ? sessionTitle : workspace === 'code' ? 'Code' : workspace === 'home' ? 'Dashboard' : 'Office'

  return (
    <div className="shell">
    <Sidebar onProjects={() => setSwitcher(true)} />
    <div className="app">
      <header className="topbar">
        <div className="tb-side">
        <button className="tb-title" onClick={() => setSwitcher((v) => !v)} title={project?.path} aria-expanded={switcher} aria-label="Projects and sessions">
          <span className="tb-session">{heading}</span>
          <IconChevron width={12} height={12} aria-hidden />
        </button>
        </div>
        <CommandPalette onNewProject={() => setNewProject(true)} onProjects={() => setSwitcher(true)} onSideChat={() => setShowAdvisor((v) => !v)} />
        <div className="tb-side end">
        <UpdateNotice />
        <OrgPicker />
        <button className={`icon-btn${showAdvisor ? ' active' : ''}`} onClick={() => setShowAdvisor((v) => !v)} title="Side chat" aria-label="Side chat">
          <IconSpark />
        </button>
        <UpdateButton />
        </div>
        {switcher ? <ProjectSwitcher onClose={() => setSwitcher(false)} onNewProject={() => { setSwitcher(false); setNewProject(true) }} /> : null}
      </header>

      {onPage ? (
        <PageMode.Provider value={true}>{pages[panel]}</PageMode.Provider>
      ) : workspace === 'home' ? (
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
            <PanelEdge id="office-side" panel=".main > .side" cssVar="--office-side-w" label="Resize the side column" min={280} max={900} edge="left" />
            <aside className="side">
              <Preview />
              <PanelEdge id="office-rail" panel=".side > .rail" cssVar="--office-rail-h" label="Resize the task list" min={160} max={900} edge="top" />
              <Rail />
            </aside>
          </div>
          <CommandBar />
        </>
      ) : null}
      {codeOpened && project ? <Suspense fallback={workspace === 'code' && !onPage ? <div className="code-empty">Loading code workspace…</div> : null}>
        <CodeWorkspace key={project.id} project={project} visible={workspace === 'code' && !onPage} onNavigate={setWorkspace} />
      </Suspense> : workspace === 'code' && !project && !onPage ? <div className="code-empty"><p>Create a project to open its files.</p><button className="btn primary" onClick={() => setNewProject(true)}>Create project</button></div> : null}

      {newProject ? <NewProjectDialog onClose={() => setNewProject(false)} /> : null}
      {!guiding && !project && snapshot.projects.length > 0 ? (
        <Modal title="No active project" onClose={() => setPanel('none')} narrow>
          <p className="dim text-sm">
            Pick a project, or create a new one.
          </p>
        </Modal>
      ) : null}
      {guiding ? (
        <SetupGuide onDone={() => void guard(() => window.ventriee.saveSettings({ onboardingSeen: true }))} onLater={() => setGuideLater(true)} />
      ) : null}
      {showAdvisor ? <SideChat onClose={() => setShowAdvisor(false)} /> : null}
      <Toast />
    </div>
    </div>
  )
}

/** Popover from the top bar title: switch projects and their sessions, or start new ones. */
function ProjectSwitcher({ onClose, onNewProject }: { onClose: () => void; onNewProject: () => void }) {
  const snapshot = useStore((s) => s.snapshot)!
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc) }, [onClose])

  const toggle = (id: string) => setCollapsed((old) => { const next = new Set(old); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const openSession = async (projectId: string, conversationId: string) => { if (await openProjectSession(projectId, conversationId)) onClose() }
  const newSession = async (projectId: string) => { if (await newProjectSession(projectId)) onClose() }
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
