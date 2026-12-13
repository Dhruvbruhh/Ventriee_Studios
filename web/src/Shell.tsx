import { useEffect, useMemo, useRef, useState } from 'react'
import { useSession } from './state/session'
import { canManageMembers, dashboardMode, ROLE_LABELS } from './lib/roles'
import { Button, useDialogFocus } from './components/ui'
import { CreateOrganizationCard, CreateOrganizationModal } from './components/CreateOrganization'
import { canStartOrganization, hasNoOrganization } from './lib/org'
import { Overview } from './pages/Overview'
import { Projects } from './pages/Projects'
import { TaskBoard } from './pages/TaskBoard'
import { Team } from './pages/Team'
import { Workload } from './pages/Workload'
import { MyWork } from './pages/MyWork'
import { CRM } from './pages/crm'
import { Contacts } from './pages/Contacts'
import { Billing } from './pages/Billing'
import { Devices } from './pages/Devices'
import { Runs } from './pages/Runs'
import { Clients } from './pages/Clients'
import { surface, DESKTOP_DOWNLOAD_URL } from './lib/surface'

type View = 'overview' | 'projects' | 'board' | 'team' | 'workload' | 'clients'
  | 'mywork' | 'download' | 'denied' | 'crm' | 'contacts' | 'billing' | 'devices' | 'runs'

interface NavDef { view: View; label: string; icon: string }

export function Shell() {
  const { user, workspace, workspaces, setWorkspaceByOrg, signOut } = useSession()
  const manager = dashboardMode(workspace.role) === 'manager'
  const canSeeDevices = workspace.role === 'owner' || workspace.role === 'admin'

  const workspaceNav: NavDef[] = manager
    ? [
        { view: 'overview', label: 'Overview', icon: '◇' },
        { view: 'projects', label: 'Projects', icon: '▤' },
        { view: 'board', label: 'Task board', icon: '▦' },
        ...(canManageMembers(workspace.role) ? [{ view: 'team' as View, label: 'Team', icon: '◎' }] : []),
        { view: 'workload', label: 'Workload', icon: '▥' },
        ...(canSeeDevices ? [{ view: 'devices' as View, label: 'IDE devices', icon: '▣' }] : []),
        ...(canSeeDevices ? [{ view: 'runs' as View, label: 'Live runs', icon: '▸' }] : []),
      ]
    : [{ view: 'mywork', label: 'My work', icon: '✓' }]

  const dashboardNav: NavDef[] = manager
    ? [
        { view: 'overview', label: 'Overview', icon: '◇' },
        { view: 'clients', label: 'Clients', icon: '◈' },
        { view: 'crm', label: 'CRM', icon: '▤' },
        { view: 'contacts', label: 'Contacts', icon: '☰' },
        { view: 'billing', label: 'Billing', icon: '₡' },
      ]
    : [{ view: 'denied', label: 'Dashboard', icon: '◇' }]

  const nav: NavDef[] =
    surface === 'app'
      ? [{ view: 'mywork', label: 'My work', icon: '✓' }, { view: 'download', label: 'Desktop app', icon: '↓' }]
      : surface === 'dashboard'
        ? dashboardNav
        : workspaceNav

  const [creatingOrg, setCreatingOrg] = useState(false)
  const [view, setView] = useState<View>(nav[0].view)
  // Keep the active view valid when the workspace (and so the nav) changes.
  const active = nav.some((n) => n.view === view) ? view : nav[0].view

  // On a phone the menu is a sideways strip: keep the current page in sight.
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => {
    navRef.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [active])

  const { open, setOpen, q, setQ, highlight, setHighlight, results } = useCommandPalette(active, (v) => setView(v), nav)

  return (
    <div className="app">
      <aside className="sidebar" ref={navRef}>
        <div className="brand flex items-center gap-2">
          <img src="/logo.png" alt="Ventriee" className="h-6 w-6 rounded-md" />
          <span className="brand-name">Ventriee</span>
        </div>
        {nav.map((n) => (
          <button key={n.view} className={`nav-item ${active === n.view ? 'active' : ''}`}
            aria-current={active === n.view ? 'page' : undefined} onClick={() => setView(n.view)}>
            <span aria-hidden style={{ width: 16, textAlign: 'center' }}>{n.icon}</span>{n.label}
          </button>
        ))}
        <div className="spacer" />
        <div className="nav-item" style={{ cursor: 'default', fontSize: 12 }}>
          <span className="faint">{ROLE_LABELS[workspace.role]}</span>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="row">
            <label className="faint" htmlFor="ws" style={{ fontSize: 12.5 }}>Workspace</label>
            <select id="ws" style={{ width: 'auto', minWidth: 180 }}
              value={workspace.orgId ?? ''}
              onChange={(e) => setWorkspaceByOrg(e.target.value || null)}>
              {workspaces.map((w) => (
                <option key={w.orgId ?? 'personal'} value={w.orgId ?? ''}>{w.name}</option>
              ))}
            </select>
            {surface !== 'app' && canStartOrganization(workspaces) && (
              <Button size="sm" onClick={() => setCreatingOrg(true)}>New organization</Button>
            )}
          </div>
          <div className="row">
            <span className="muted" style={{ fontSize: 13 }}>{user.email}</span>
            <Button size="sm" onClick={() => void signOut()}>Sign out</Button>
          </div>
        </header>

        <main className="content">
          {surface !== 'app' && hasNoOrganization(workspaces) && <CreateOrganizationCard />}
          <Page view={active} />
        </main>
      </div>

      {creatingOrg && <CreateOrganizationModal onClose={() => setCreatingOrg(false)} />}
      {open && (
        <CommandPalette q={q} setQ={setQ} highlight={highlight} setHighlight={setHighlight}
          results={results} active={active} onClose={() => setOpen(false)}
          onPick={(v) => { setView(v); setOpen(false) }} />
      )}
    </div>
  )
}

function Page({ view }: { view: View }) {
  switch (view) {
    case 'overview': return <Overview />
    case 'projects': return <Projects />
    case 'board': return <TaskBoard />
    case 'team': return <Team />
    case 'workload': return <Workload />
    case 'crm': return <CRM />
    case 'contacts': return <Contacts />
    case 'billing': return <Billing />
    case 'clients': return <Clients />
    case 'devices': return <Devices />
    case 'runs': return <Runs />
    case 'mywork': return <MyWork />
    case 'download': return (
      <div className="state">
        <h3>Ventriee desktop app</h3>
        <p>Download the latest Windows installer from the releases page, then sign in with this same account.</p>
        <p><a href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer">Open downloads →</a></p>
      </div>
    )
    case 'denied': return (
      <div className="state">
        <h3>Managers only</h3>
        <p>The ops dashboard is for owners, admins and project managers. Your work is at <a href="https://app.ventriee.in">app.ventriee.in</a>.</p>
      </div>
    )
  }
}

/** Cmd/Ctrl+K command palette: navigate anywhere by name, keyboard-first. */
function useCommandPalette(active: View, onPick: (v: View) => void, nav: NavDef[]) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [highlight, setHighlight] = useState(0)
  const results = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return needle
      ? nav.filter((n) => n.label.toLowerCase().includes(needle))
      : nav
  }, [q, nav])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
        setQ(''); setHighlight(0)
        return
      }
      if (!open) return
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false); return }
      if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight((h) => Math.min(h + 1, results.length - 1)); return }
      if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); return }
      if (e.key === 'Enter') {
        e.preventDefault()
        const item = results[highlight]
        if (item) onPick(item.view)
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, q, highlight, results, onPick, active, nav])

  return { open, setOpen, q, setQ, highlight, setHighlight, results }
}

function CommandPalette({ q, setQ, highlight, setHighlight, results, active, onClose, onPick }: {
  q: string; setQ: (s: string) => void
  highlight: number; setHighlight: (n: number) => void
  results: NavDef[]; active: View; onClose: () => void; onPick: (v: View) => void
}) {
  const ref = useDialogFocus(onClose)
  return (
    <div className="overlay" style={{ paddingTop: 120 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={ref} className="palette" role="dialog" aria-modal="true" aria-label="Go to page"
        tabIndex={-1} onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <span className="faint">⌘K</span>
          <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setHighlight(0) }}
            placeholder="Jump to a page…" aria-label="Go to page"
            style={{ border: 'none', boxShadow: 'none', background: 'transparent', padding: '0 4px' }} />
        </div>
        {results.length === 0 ? (
          <div className="muted" style={{ padding: 18, fontSize: 13 }}>No matches for “{q}”</div>
        ) : (
          <div className="palette-list">
            {results.map((n, i) => (
              <button key={n.view} className={`palette-item ${i === highlight ? 'sel' : ''} ${active === n.view ? 'active-view' : ''}`}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => onPick(n.view)}>
                <span aria-hidden style={{ width: 18, textAlign: 'center' }}>{n.icon}</span>
                <span>{n.label}</span>
                {active === n.view && <span className="faint" style={{ marginLeft: 'auto', fontSize: 11 }}>current</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
