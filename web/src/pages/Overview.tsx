import { useSession } from '../state/session'
import { useAsync } from '../lib/useAsync'
import {
  listCompanies, listDeals, listInvoices, listLeads, listMembers, listProjects,
  listSiteEvents, listTasksForProjects, listUptimeChecks,
} from '../lib/api'
import { deriveOverview } from '../lib/metrics'
import { derivePipelineStats, followUpsDue } from '../lib/crm'
import { formatMoney } from '../lib/billing'
import { deriveVisitors } from '../lib/site'
import { Spinner, Stat, ErrorState, EmptyState, Badge } from '../components/ui'
import { formatDate } from '../lib/format'
import { isOpen } from '../lib/tasks'
import { surface } from '../lib/surface'
import type { Company } from '../lib/types'

export function Overview() {
  const { workspace } = useSession()
  return surface === 'dashboard'
    ? <DashboardOverview orgId={workspace.orgId} name={workspace.name} />
    : <WorkspaceOverview orgId={workspace.orgId} name={workspace.name} />
}

function WorkspaceOverview({ orgId, name }: { orgId: string | null; name: string }) {
  const state = useAsync(async () => {
    const projects = await listProjects(orgId)
    const tasks = await listTasksForProjects(projects.map((p) => p.id))
    const employees = orgId ? (await listMembers(orgId)).length : null
    return { projects, tasks, employees }
  }, [orgId])

  if (state.loading) return <Spinner />
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />
  const { projects, tasks, employees } = state.data!
  const o = deriveOverview(projects, tasks)

  return (
    <div>
      <h1 className="page-title">Overview</h1>
      <p className="page-sub">{name} workspace</p>
      <div className="grid grid-4">
        {employees !== null && <Stat label="Team members" value={employees} />}
        <Stat label="Active projects" value={o.activeProjects} />
        <Stat label="Completed projects" value={o.completedProjects} />
        <Stat label="Pending tasks" value={o.pendingTasks} />
        <Stat label="Overdue tasks" value={o.overdueTasks} danger />
      </div>

      <div className="section-head"><h2>Projects</h2></div>
      <div className="card" style={{ overflow: 'hidden' }}>
        {projects.length === 0 ? (
          <EmptyState title="No projects yet" hint="Create a project to start tracking work." />
        ) : (
          <table>
            <thead><tr><th>Project</th><th>Status</th><th>Open tasks</th><th>Created</th></tr></thead>
            <tbody>
              {projects.map((p) => {
                const open = tasks.filter((t) => t.project_id === p.id && isOpen(t.status)).length
                return (
                  <tr key={p.id}>
                    <td style={{ fontWeight: 600 }}>{p.name}</td>
                    <td><Badge tone={p.status === 'completed' ? 'ok' : p.status === 'active' ? 'accent' : 'default'}>{p.status}</Badge></td>
                    <td>{open}</td>
                    <td className="muted">{formatDate(p.created_at)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

interface ClientStatus { c: Company; visitors: number; upNow: boolean | null }

function DashboardOverview({ orgId, name }: { orgId: string | null; name: string }) {
  const state = useAsync(async () => {
    const [companies, deals, leads, invoices] = await Promise.all([
      listCompanies(orgId), listDeals(orgId), listLeads(orgId), listInvoices(orgId),
    ])
    const statuses: ClientStatus[] = await Promise.all(companies.map(async (c) => {
      const events = await listSiteEvents(c.id, 7)
      const checks = await listUptimeChecks(c.id, 2)
      const latest = checks[0]
      return { c, visitors: deriveVisitors(events, 7).total, upNow: latest ? latest.ok : null }
    }))
    return { deals, leads, invoices, statuses }
  }, [orgId])

  if (state.loading) return <Spinner />
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />
  const { deals, leads, invoices, statuses } = state.data!
  const pipe = derivePipelineStats(deals)
  // "Active clients" and the client-site table count real clients only; our
  // private projects and the internal site have their own views on the Clients page.
  const clients = statuses.filter((s) => !s.c.kind || s.c.kind === 'client')
  const upNow = clients.filter((s) => s.upNow === true).length
  const downNow = clients.filter((s) => s.upNow === false).length
  const visitorsWeek = clients.reduce((s, x) => s + x.visitors, 0)
  const invoicesDue = invoices.filter((i) => i.status === 'sent').length

  return (
    <div>
      <h1 className="page-title">Overview</h1>
      <p className="page-sub">{name} — clients, sites and pipeline</p>

      <div className="grid grid-4" style={{ marginBottom: 24 }}>
        <Stat label="Active clients" value={clients.length} />
        <Stat label="Sites up now" value={upNow} />
        <Stat label="Sites down now" value={downNow} danger={downNow > 0} />
        <Stat label="Visitors this week" value={visitorsWeek} />
        <div className="card card-pad stat"><div className="stat-label">Pipeline value</div><div className="stat-money">{formatMoney(pipe.pipelineValue)}</div></div>
        <div className="card card-pad stat"><div className="stat-label">Won this month</div><div className="stat-value">{pipe.wonThisMonth}</div></div>
        <div className="card card-pad stat"><div className="stat-label">Invoices due</div><div className="stat-value">{invoicesDue}</div></div>
        <div className="card card-pad stat"><div className="stat-label">Follow-ups due</div><div className="stat-value">{followUpsDue(leads)}</div></div>
      </div>

      <div className="section-head"><h2>Client sites</h2></div>
      <div className="card" style={{ overflow: 'hidden' }}>
        {clients.length === 0 ? (
          <EmptyState title="No clients yet" hint="Add a company under Contacts & Companies to track their site." />
        ) : (
          <table>
            <thead><tr><th>Client</th><th>Site</th><th>Status now</th><th>Visitors/week</th></tr></thead>
            <tbody>
              {clients.map((s) => (
                <tr key={s.c.id}>
                  <td style={{ fontWeight: 600 }}>{s.c.name}</td>
                  <td className="muted">{s.c.website || '—'}</td>
                  <td>
                    <Badge tone={s.upNow === null ? 'default' : s.upNow ? 'ok' : 'danger'}>
                      {s.upNow === null ? 'Not monitored' : s.upNow ? 'Up' : 'Down'}
                    </Badge>
                  </td>
                  <td>{s.visitors}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
