import { useState } from 'react'
import { useSession } from '../state/session'
import { useAsync } from '../lib/useAsync'
import { listCompanies, listContacts, listProjects, listSiteEvents, listUptimeChecks } from '../lib/api'
import { Badge, Card, EmptyState, ErrorState, Spinner } from '../components/ui'
import { deriveUptime, deriveVisitors, splitCompanies, uptimePercent } from '../lib/site'
import { formatDate } from '../lib/format'
import type { Company, SiteEvent, UptimeCheck } from '../lib/types'

interface CompanyData { company: Company; events: SiteEvent[]; checks: UptimeCheck[] }

const DEMO = new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('demo') === '1'

export function Clients() {
  const { workspace } = useSession()
  const orgId = workspace.orgId
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const state = useAsync(async () => {
    const companies = await listCompanies(orgId)
    const perCompany = await Promise.all(companies.map(async (c) => {
      let events = await listSiteEvents(c.id)
      let checks = await listUptimeChecks(c.id)
      if (DEMO && events.length === 0 && checks.length === 0) {
        events = demoEvents(c.id); checks = demoChecks(c.id)
      }
      return { company: c, events, checks }
    }))
    const [contacts, projects] = await Promise.all([listContacts(orgId), listProjects(orgId)])
    return { perCompany, contacts, projects }
  }, [orgId])

  if (state.loading) return <Spinner />
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />
  const { perCompany, contacts, projects } = state.data!

  const { clients, privateProjects, internal } = splitCompanies(
    perCompany.map((d) => ({ ...d, kind: d.company.kind })),
  )
  const groups = [
    { label: 'Clients', items: clients },
    { label: 'Private projects', items: privateProjects },
    { label: 'Internal sites', items: internal },
  ].filter((g) => g.items.length > 0)
  const all = [...clients, ...privateProjects, ...internal]

  if (all.length === 0) {
    return (
      <div>
        <h1 className="page-title">Clients</h1>
        <p className="page-sub">{workspace.name} · track client sites and relationships</p>
        <div className="card"><EmptyState title="No clients yet" hint="Add a company under Contacts & Companies to start tracking their site." /></div>
      </div>
    )
  }

  const selected = all.find((d) => d.company.id === selectedId) ?? all[0]

  return (
    <div>
      <h1 className="page-title">Clients</h1>
      <p className="page-sub">{workspace.name} · {all.length} tracked site{all.length === 1 ? '' : 's'}</p>

      <div className="grid clients-grid">
        <div>
          {groups.map((g) => (
            <div key={g.label}>
              <div className="section-head"><h2>{g.label}</h2></div>
              <div className="card" style={{ overflow: 'hidden', marginBottom: 14 }}>
                <table>
                  <tbody>
                    {g.items.map((d) => {
                      const pct = uptimePercent(d.checks)
                      const visitors = deriveVisitors(d.events).total
                      const active = selected.company.id === d.company.id
                      return (
                        <tr key={d.company.id} onClick={() => setSelectedId(d.company.id)}
                          tabIndex={0} role="button" aria-pressed={active}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(d.company.id) } }}
                          style={{ cursor: 'pointer', background: active ? 'var(--accent-soft)' : undefined }}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{d.company.name}</div>
                            <div className="muted" style={{ fontSize: 12 }}>{d.company.website || '—'}</div>
                            <div className="row" style={{ marginTop: 6, gap: 6, flexWrap: 'wrap' }}>
                              <Badge tone={pct === null ? 'default' : pct >= 99 ? 'ok' : pct >= 95 ? 'warn' : 'danger'}>
                                {pct === null ? 'No checks' : `${pct}% up`}
                              </Badge>
                              <span className="faint" style={{ fontSize: 12 }}>{visitors} visits/30d</span>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
        <ClientDetail orgId={orgId} data={selected} contacts={contacts.filter((c) => c.company_id === selected.company.id)}
          projects={projects.filter((p) => p.client_id === selected.company.id)} />
      </div>
    </div>
  )
}

function ClientDetail({ orgId, data, contacts, projects }: {
  orgId: string | null; data: CompanyData; contacts: { name: string; email: string; phone: string }[]; projects: { name: string; status: string }[]
}) {
  const [tab, setTab] = useState<'visitors' | 'uptime'>('visitors')
  return (
    <div>
      <Card pad className="card-pad" style={{ marginBottom: 16 }}>
        <div className="row between">
          <div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>{data.company.name}</div>
            {data.company.website && <div className="muted"><a href={normalizeUrl(data.company.website)} target="_blank" rel="noreferrer">{data.company.website}</a></div>}
            {data.company.domain && <div className="faint" style={{ fontSize: 12 }}>domain · {data.company.domain}</div>}
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="stat-label">Added</div>
            <div className="muted" style={{ fontSize: 13 }}>{formatDate(data.company.created_at)}</div>
          </div>
        </div>
        {contacts.length > 0 && (
          <div className="stack" style={{ gap: 6, marginTop: 12 }}>
            {contacts.map((c, i) => (
              <div key={i} className="row" style={{ flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 600 }}>{c.name}</span>
                {c.email && <a className="muted" href={`mailto:${c.email}`} style={{ fontSize: 13 }}>{c.email}</a>}
                {c.phone && <span className="faint" style={{ fontSize: 13 }}>{c.phone}</span>}
              </div>
            ))}
          </div>
        )}
        {projects.length > 0 && (
          <div className="row" style={{ flexWrap: 'wrap', marginTop: 12, gap: 6 }}>
            {projects.map((p, i) => <Badge key={i} tone={p.status === 'completed' ? 'ok' : p.status === 'active' ? 'accent' : 'default'}>{p.name}</Badge>)}
          </div>
        )}
      </Card>

      <div className="tabs">
        <button className={`tab ${tab === 'visitors' ? 'active' : ''}`} onClick={() => setTab('visitors')}>Visitors</button>
        <button className={`tab ${tab === 'uptime' ? 'active' : ''}`} onClick={() => setTab('uptime')}>Uptime</button>
      </div>
      {tab === 'visitors'
        ? <VisitorsTab orgId={orgId} company={data.company} events={data.events} />
        : <UptimeTab checks={data.checks} />}
    </div>
  )
}

function normalizeUrl(u: string): string {
  return /^https?:\/\//.test(u) ? u : `https://${u}`
}

function VisitorsTab({ orgId, company, events }: { orgId: string | null; company: Company; events: SiteEvent[] }) {
  const v = deriveVisitors(events)
  if (v.total === 0) {
    return (
      <div className="card card-pad">
        <div className="stat-label" style={{ marginBottom: 6 }}>No visits yet</div>
        <p className="muted" style={{ fontSize: 13.5, marginBottom: 12 }}>
          Add the tracking snippet to <strong>{company.website || company.domain}</strong> to start collecting traffic.
        </p>
        {orgId && <pre className="snippet">{trackSnippet(company.id)}</pre>}
        {!orgId && <div className="muted" style={{ fontSize: 13 }}>Select a workspace to get a copyable snippet.</div>}
      </div>
    )
  }
  const max = Math.max(1, ...v.byDay.map((d) => d.count))
  return (
    <div>
      <Card className="card-pad" style={{ marginBottom: 16 }}>
        <div className="row between" style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 28, fontWeight: 700 }}>{v.total}</div>
          <div className="muted" style={{ fontSize: 13 }}>visits · last 30 days</div>
        </div>
        <div className="row" style={{ alignItems: 'flex-end', gap: 3, height: 96 }}>
          {v.byDay.map((d) => (
            <div key={d.date} style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }} title={`${d.date} · ${d.count}`}>
              <div style={{ height: `${Math.round((d.count / max) * 100)}%`, minHeight: d.count ? 2 : 0, background: 'var(--accent)', borderRadius: 2, opacity: d.count ? 1 : 0.15 }} />
            </div>
          ))}
        </div>
      </Card>
      <div className="grid grid-2">
        <Breakdown title="Top pages" rows={v.topPages} />
        <Breakdown title="Referrers" rows={v.referrers} />
        <Breakdown title="Countries" rows={v.countries} />
        <Breakdown title="Devices" rows={v.devices} />
      </div>
    </div>
  )
}

function Breakdown({ title, rows }: { title: string; rows: Array<{ label: string; count: number }> }) {
  const total = rows.reduce((s, r) => s + r.count, 0)
  return (
    <Card className="card-pad">
      <div className="stat-label" style={{ marginBottom: 10 }}>{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="row between" style={{ marginBottom: 6 }}>
          <span className="muted" style={{ fontSize: 13 }}>{r.label}</span>
          <span className="faint" style={{ fontSize: 12 }}>{r.count} · {total ? Math.round((r.count / total) * 100) : 0}%</span>
        </div>
      ))}
    </Card>
  )
}

function UptimeTab({ checks }: { checks: UptimeCheck[] }) {
  const u = deriveUptime(checks)
  if (u.checkCount === 0) {
    return <div className="card"><EmptyState title="Not checked yet" hint="The uptime check worker hasn't pinged this site. Run the check worker to start monitoring." /></div>
  }
  return (
    <div>
      <div className="grid grid-3" style={{ marginBottom: 16 }}>
        <Card className="card-pad stat"><div className="stat-label">Uptime</div><div className="stat-value">{u.percent === null ? '—' : `${u.percent}%`}</div></Card>
        <Card className="card-pad stat"><div className="stat-label">Checks / failures</div><div className="stat-value">{u.checkCount}<span className="muted" style={{ fontSize: 14 }}> / {u.downCount}</span></div></Card>
        <Card className="card-pad stat"><div className="stat-label">Avg response</div><div className="stat-value">{u.avgMs === null ? '—' : `${u.avgMs}ms`}</div></Card>
      </div>
      <div className="section-head"><h2>Incidents</h2></div>
      <div className="card" style={{ overflow: 'hidden', marginBottom: 20 }}>
        {u.incidents.length === 0 ? (
          <EmptyState title="No downtime" hint="Every check passed in the last 30 days." />
        ) : (
          <table>
            <thead><tr><th>Started</th><th>Ended</th><th>Duration</th><th>Status</th></tr></thead>
            <tbody>
              {u.incidents.map((inc, i) => (
                <tr key={i}>
                  <td className="muted">{formatDate(inc.start)}</td>
                  <td className="muted">{inc.end ? formatDate(inc.end) : '—'}</td>
                  <td>{formatDuration(inc.durationMs)}</td>
                  <td><Badge tone={inc.ongoing ? 'warn' : 'danger'}>{inc.ongoing ? 'Ongoing' : 'Resolved'}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

function formatDuration(ms: number): string {
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))}s`
  const min = Math.round(ms / 60_000)
  if (min < 60) return `${min}m`
  return `${Math.round(min / 60)}h`
}

/** The snippet to paste into <head> of the client's site (see web/public/track.js). */
function trackSnippet(companyId: string): string {
  const host = typeof location !== 'undefined' ? location.origin : 'https://YOUR_HOST'
  const endpoint = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/track-visit`
  return `<script async src="${host}/track.js" data-company="${companyId}" data-endpoint="${endpoint}"></script>`
}

// --- Demo data (only when ?demo=1) ----------------------------------------

const DAY = 86_400_000

function demoEvents(companyId: string): SiteEvent[] {
  const events: SiteEvent[] = []
  const paths = ['/', '/pricing', '/features', '/blog/hello', '/contact']
  const refs = ['', '', 'news.example.com', 'google.com']
  const countries = ['us', 'in', 'gb', 'de', 'br']
  const devices = ['desktop', 'desktop', 'mobile', 'mobile', 'tablet']
  for (let i = 0; i < 30; i++) {
    for (let j = 0; j < 3 + (i % 5); j++) {
      events.push({
        id: `${companyId}-e-${i}-${j}`, org_id: null, company_id: companyId,
        path: paths[j % paths.length], ref_domain: refs[j % refs.length],
        country: countries[(i + j) % countries.length], device_type: devices[(i + j) % devices.length],
        created_at: new Date(Date.now() - i * DAY - j * 3_600_000).toISOString(),
      })
    }
  }
  return events
}

function demoChecks(companyId: string): UptimeCheck[] {
  const checks: UptimeCheck[] = []
  for (let i = 0; i < 120; i++) {
    const fail = i === 20 || i === 21 || i === 40 || i === 60 || i === 61
    checks.push({
      id: `${companyId}-c-${i}`, org_id: null, company_id: companyId,
      ok: !fail, response_ms: 120 + Math.round(Math.random() * 300),
      checked_at: new Date(Date.now() - i * 3_600_000).toISOString(),
    })
  }
  return checks
}
