import { useState } from 'react'
import { useSession } from '../state/session'
import { useAsync } from '../lib/useAsync'
import {
  addActivity, createDeal, createLead, listActivities, listCompanies, listDeals, listLeads, updateDealStage, updateLead,
} from '../lib/api'
import { Badge, Button, EmptyState, ErrorState, Field, Modal, Spinner } from '../components/ui'
import { DEAL_STAGES, DEAL_STAGE_LABELS, isDealOpen } from '../lib/crm'
import { formatMoney } from '../lib/billing'
import { formatDateTime } from '../lib/format'
import type { Activity, Deal, Lead } from '../lib/types'

export function CRM() {
  const { workspace } = useSession()
  const orgId = workspace.orgId
  const [tab, setTab] = useState<'pipeline' | 'leads' | 'activity'>('pipeline')
  const state = useAsync(async () => {
    const [leads, deals, companies, activities] = await Promise.all([
      listLeads(orgId), listDeals(orgId), listCompanies(orgId), listActivities(orgId),
    ])
    return { leads, deals, companies, activities }
  }, [orgId])

  if (state.loading) return <Spinner />
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />
  const { leads, deals, companies, activities } = state.data!
  const companyName = (id: string | null | undefined) => companies.find((c) => c.id === id)?.name ?? '—'

  const openDeals = deals.filter((d) => isDealOpen(d.stage))
  const pipelineValue = openDeals.reduce((s, d) => s + (Number(d.value) || 0), 0)

  return (
    <div>
      <h1 className="page-title">CRM</h1>
      <p className="page-sub">{workspace.name} — pipeline {formatMoney(pipelineValue)} · {openDeals.length} open</p>

      <div className="tabs">
        <button className={`tab ${tab === 'pipeline' ? 'active' : ''}`} onClick={() => setTab('pipeline')}>Pipeline</button>
        <button className={`tab ${tab === 'leads' ? 'active' : ''}`} onClick={() => setTab('leads')}>Leads</button>
        <button className={`tab ${tab === 'activity' ? 'active' : ''}`} onClick={() => setTab('activity')}>Activity</button>
      </div>

      {tab === 'pipeline' && <Pipeline deals={deals} companyName={companyName} orgId={orgId} onChanged={state.reload} />}
      {tab === 'leads' && <Leads leads={leads} companyName={companyName} orgId={orgId} onChanged={state.reload} />}
      {tab === 'activity' && <Activity activities={activities} deals={deals} orgId={orgId} onChanged={state.reload} />}
    </div>
  )
}

function Activity({ activities, deals, orgId, onChanged }: {
  activities: Activity[]; deals: Deal[]; orgId: string | null; onChanged: () => void
}) {
  const [kind, setKind] = useState('call')
  const [body, setBody] = useState('')
  const [dealId, setDealId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dealName = (id: string | null | undefined) => deals.find((d) => d.id === id)?.title ?? '—'

  async function submit() {
    if (!body.trim()) return
    setBusy(true); setError(null)
    try {
      await addActivity(orgId, { kind, dealId: dealId || null, body: body.trim() })
      setBody(''); setDealId(''); onChanged()
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed') }
    setBusy(false)
  }

  return (
    <div className="grid grid-2">
      <div className="card card-pad">
        <h2 style={{ fontSize: 15, marginBottom: 12 }}>Log an activity</h2>
        {error && <div className="form-error">{error}</div>}
        <div className="row">
          <Field label="Type">
            <select style={{ width: 'auto' }} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="call">Call</option>
              <option value="email">Email</option>
              <option value="meeting">Meeting</option>
              <option value="note">Note</option>
            </select>
          </Field>
          <Field label="Deal">
            <select style={{ width: 'auto', minWidth: 170 }} value={dealId} onChange={(e) => setDealId(e.target.value)}>
              <option value="">— none —</option>
              {deals.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Detail"><textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="What happened?" /></Field>
        <Button variant="primary" disabled={busy || !body.trim()} onClick={() => void submit()}>{busy ? 'Adding…' : 'Add activity'}</Button>
      </div>

      <div className="card card-pad">
        <h2 style={{ fontSize: 15, marginBottom: 12 }}>Timeline</h2>
        {activities.length === 0 ? (
          <div className="muted" style={{ fontSize: 13 }}>No activity yet.</div>
        ) : (
          <div className="stack" style={{ gap: 10 }}>
            {activities.map((a) => (
              <div key={a.id} style={{ borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
                <div className="row between">
                  <Badge tone="accent">{a.kind}</Badge>
                  <span className="faint" style={{ fontSize: 11.5 }}>{formatDateTime(a.created_at)}</span>
                </div>
                <div style={{ marginTop: 6, fontSize: 13.5 }}>{a.body}</div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>Deal: {dealName(a.deal_id)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function Pipeline({ deals, companyName, orgId, onChanged }: {
  deals: Deal[]; companyName: (id: string | null | undefined) => string; orgId: string | null; onChanged: () => void
}) {
  const [creating, setCreating] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)

  async function drop(dealId: string, stage: string) {
    const deal = deals.find((d) => d.id === dealId)
    if (!deal || deal.stage === stage) return
    await updateDealStage(dealId, stage)
    onChanged()
  }

  if (deals.length === 0) {
    return (
      <div className="card">
        <EmptyState title="No deals yet" hint="Create a deal and drag it through the pipeline."
          action={<Button variant="primary" onClick={() => setCreating(true)}>+ New deal</Button>} />
        {creating && <CreateDealModal orgId={orgId} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); onChanged() }} />}
      </div>
    )
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14, paddingRight: 4 }}>
        <Button variant="primary" onClick={() => setCreating(true)}>+ New deal</Button>
      </div>
      <div className="board">
        {DEAL_STAGES.map((stage) => {
          const inCol = deals.filter((d) => d.stage === stage)
          return (
            <div
              key={stage} className={`column ${over === stage ? 'drop' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setOver(stage) }}
              onDragLeave={() => setOver((s) => (s === stage ? null : s))}
              onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/plain'); if (id) void drop(id, stage) }}
            >
              <div className="column-head">
                <span>{DEAL_STAGE_LABELS[stage]}</span>
                <span className="count">{inCol.length}</span>
              </div>
              <div className="column-body">
                {inCol.map((d) => (
                  <div
                    key={d.id} className={`task-card ${dragId === d.id ? 'dragging' : ''}`}
                    draggable
                    onDragStart={(e) => { e.dataTransfer.setData('text/plain', d.id); e.dataTransfer.effectAllowed = 'move'; setDragId(d.id) }}
                    onDragEnd={() => setDragId(null)}
                    title={d.notes}
                  >
                    <div className="t-title">{d.title}</div>
                    <div className="t-meta">
                      <span className="muted" style={{ fontSize: 12 }}>{companyName(d.company_id)}</span>
                      <span className="faint" style={{ fontSize: 12 }}>{formatMoney(d.value)}</span>
                    </div>
                    <select style={{ width: '100%', marginTop: 6 }} value={d.stage}
                      aria-label={`Move ${d.title} to another stage`}
                      onChange={(e) => void drop(d.id, e.target.value)}>
                      {DEAL_STAGES.map((s) => <option key={s} value={s}>{DEAL_STAGE_LABELS[s]}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>
      {creating && <CreateDealModal orgId={orgId} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); onChanged() }} />}
    </div>
  )
}

function Leads({ leads, companyName, orgId, onChanged }: {
  leads: Lead[]; companyName: (id: string | null | undefined) => string; orgId: string | null; onChanged: () => void
}) {
  const [creating, setCreating] = useState(false)
  const [followUp, setFollowUp] = useState<Record<string, string>>({})
  const LEAD_TONE: Record<string, 'accent' | 'ok' | 'warn' | 'danger' | 'default'> = {
    new: 'accent', contacted: 'ok', qualified: 'warn', unqualified: 'default',
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}>
        <Button variant="primary" onClick={() => setCreating(true)}>+ New lead</Button>
      </div>
      {leads.length === 0 ? (
        <div className="card">
          <EmptyState title="No leads yet" hint="Log your first inbound lead." />
        </div>
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <table>
            <thead><tr><th>Company</th><th>Source</th><th>Status</th><th>Value</th><th>Next follow-up</th></tr></thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id}>
                  <td style={{ fontWeight: 600 }}>{companyName(l.company_id)}</td>
                  <td className="muted">{l.source || '—'}</td>
                  <td><Badge tone={LEAD_TONE[l.status] ?? 'default'}>{l.status}</Badge></td>
                  <td className="money">{formatMoney(l.value)}</td>
                  <td>
                    <div className="row">
                      <span className="muted" style={{ fontSize: 12.5 }}>{l.next_follow_up ? formatDateTime(l.next_follow_up) : '—'}</span>
                      <input
                        type="datetime-local" style={{ width: 190 }} aria-label="Reschedule follow-up"
                        value={followUp[l.id] ?? ''}
                        onChange={(e) => setFollowUp((s) => ({ ...s, [l.id]: e.target.value }))}
                        onBlur={async () => {
                          const v = followUp[l.id]
                          if (!v) return
                          await updateLead(l.id, { nextFollowUp: new Date(v).toISOString() })
                          onChanged()
                        }}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && <CreateLeadModal orgId={orgId} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); onChanged() }} />}
    </div>
  )
}

function CreateLeadModal({ orgId, onClose, onCreated }: { orgId: string | null; onClose: () => void; onCreated: () => void }) {
  const [value, setValue] = useState('')
  const [source, setSource] = useState('')
  const [notes, setNotes] = useState('')
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setBusy(true); setError(null)
    try {
      await createLead(orgId, { source, notes, value: Number(value) || 0, nextFollowUp: next ? new Date(next).toISOString() : null })
      onCreated()
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); setBusy(false) }
  }

  return (
    <Modal title="New lead" onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy} onClick={() => void submit()}>{busy ? 'Saving…' : 'Create lead'}</Button></>}>
      {error && <div className="form-error">{error}</div>}
      <Field label="Source"><input value={source} autoFocus onChange={(e) => setSource(e.target.value)} placeholder="web, referral, cold…" /></Field>
      <Field label="Expected value"><input type="number" min="0" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0.00" /></Field>
      <Field label="Notes"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <Field label="Next follow-up"><input type="datetime-local" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
    </Modal>
  )
}

function CreateDealModal({ orgId, onClose, onCreated }: { orgId: string | null; onClose: () => void; onCreated: () => void }) {
  const [title, setTitle] = useState('')
  const [value, setValue] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (!title.trim()) return
    setBusy(true); setError(null)
    try {
      await createDeal(orgId, { title: title.trim(), value: Number(value) || 0, notes })
      onCreated()
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); setBusy(false) }
  }

  return (
    <Modal title="New deal" onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy || !title.trim()} onClick={() => void submit()}>{busy ? 'Saving…' : 'Create deal'}</Button></>}>
      {error && <div className="form-error">{error}</div>}
      <Field label="Title"><input value={title} autoFocus onChange={(e) => setTitle(e.target.value)} placeholder="Website redesign" /></Field>
      <Field label="Value"><input type="number" min="0" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0.00" /></Field>
      <Field label="Notes"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </Modal>
  )
}
