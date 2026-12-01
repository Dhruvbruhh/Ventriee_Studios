import { useSession } from '../state/session'
import { useAsync } from '../lib/useAsync'
import { listProjects, listTasksForProjects } from '../lib/api'
import { Badge, EmptyState, ErrorState, Spinner } from '../components/ui'
import { isRunActive, isRunFailed } from '../lib/devices'
import { formatDateTime } from '../lib/format'
import type { Task } from '../lib/types'

export function Runs() {
  const { workspace } = useSession()
  const orgId = workspace.orgId
  const state = useAsync(async () => {
    const projects = await listProjects(orgId)
    const tasks = await listTasksForProjects(projects.map((p) => p.id))
    const projectName = new Map(projects.map((p) => [p.id, p.name]))
    return { tasks: tasks.filter((t) => t.run_status && t.run_status !== ''), projectName }
  }, [orgId])

  if (state.loading) return <Spinner />
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />
  const { tasks, projectName } = state.data!
  const active = tasks.filter((t) => isRunActive(t.run_status))
  const failed = tasks.filter((t) => isRunFailed(t.run_status))

  return (
    <div>
      <h1 className="page-title">Live Runs</h1>
      <p className="page-sub">{workspace.name} — agent activity reported by connected desktops</p>

      <div className="grid grid-3" style={{ marginBottom: 24 }}>
        <div className="card card-pad stat"><div className="stat-label">Active runs</div><div className="stat-value">{active.length}</div></div>
        <div className="card card-pad stat"><div className="stat-label">Failures</div><div className="stat-value danger">{failed.length}</div></div>
        <div className="card card-pad stat"><div className="stat-label">Cost today</div><div className="stat-value">—</div></div>
      </div>

      <div className="section-head"><h2>Active runs</h2></div>
      <div className="card" style={{ overflow: 'hidden', marginBottom: 28 }}>
        {active.length === 0 ? (
          <EmptyState title="Nothing running" hint="No agent runs are active on team devices right now." />
        ) : (
          <RunTable tasks={active} projectName={projectName} />
        )}
      </div>

      <div className="section-head"><h2>Failures</h2></div>
      <div className="card" style={{ overflow: 'hidden' }}>
        {failed.length === 0 ? (
          <EmptyState title="No failures" hint="Recent runs finished without error." />
        ) : (
          <RunTable tasks={failed} projectName={projectName} />
        )}
      </div>
    </div>
  )
}

function RunTable({ tasks, projectName }: { tasks: Task[]; projectName: Map<string, string> }) {
  return (
    <table>
      <thead><tr><th>Task</th><th>Project</th><th>Status</th><th>Model / agent</th><th>Updated</th></tr></thead>
      <tbody>
        {tasks.map((t) => (
          <tr key={t.id}>
            <td style={{ maxWidth: 280 }}><div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</div></td>
            <td className="muted">{projectName.get(t.project_id) ?? '—'}</td>
            <td><Badge tone={isRunFailed(t.run_status) ? 'danger' : t.run_status === 'running' ? 'accent' : 'default'}>{t.run_status}</Badge></td>
            <td className="muted" style={{ fontSize: 12.5 }}>
              <div>{t.run_model ? `model: ${t.run_model}` : ''}</div>
              <div>{t.run_agent ? `agent: ${t.run_agent}` : ''}</div>
            </td>
            <td className="faint" style={{ fontSize: 12 }}>{formatDateTime(t.updated_at)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
