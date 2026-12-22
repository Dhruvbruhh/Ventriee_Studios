import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useSession } from '../state/session'
import { useAsync } from '../lib/useAsync'
import {
  createInvoice, createProposal, listCompanies, listInvoiceItems, listInvoices,
  listProposalItems, listProposals, updateInvoiceStatus, updateProposalStatus,
} from '../lib/api'
import { Button, EmptyState, ErrorState, Field, Modal, Spinner, useDialogFocus } from '../components/ui'
import { docTotal, formatMoney } from '../lib/billing'
import { formatDate } from '../lib/format'
import type { Company, LineItem } from '../lib/types'

type DocLine = LineItem & { proposal_id?: string; invoice_id?: string }

interface DocMeta { id: string; number: string; company_id: string | null; status: string; created_at: string }

export function Billing() {
  const { workspace } = useSession()
  const orgId = workspace.orgId
  const [tab, setTab] = useState<'proposals' | 'invoices'>('proposals')
  const state = useAsync(async () => {
    const [proposals, invoices, companies] = await Promise.all([
      listProposals(orgId), listInvoices(orgId), listCompanies(orgId),
    ])
    const [propLines, invLines] = await Promise.all([
      listProposalItems(proposals.map((p) => p.id)),
      listInvoiceItems(invoices.map((i) => i.id)),
    ])
    return { proposals, invoices, companies, propLines, invLines }
  }, [orgId])

  if (state.loading) return <Spinner />
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />
  const { proposals, invoices, companies, propLines, invLines } = state.data!
  const companyName = (id: string | null | undefined) => companies.find((c) => c.id === id)?.name ?? '—'

  return (
    <div>
      <h1 className="page-title">Billing</h1>
      <p className="page-sub">{workspace.name}</p>
      <div className="tabs">
        <button className={`tab ${tab === 'proposals' ? 'active' : ''}`} onClick={() => setTab('proposals')}>Proposals</button>
        <button className={`tab ${tab === 'invoices' ? 'active' : ''}`} onClick={() => setTab('invoices')}>Invoices</button>
      </div>

      {tab === 'proposals' ? (
        <DocsTab kind="proposals" docs={proposals} companies={companies} lines={propLines}
          companyName={companyName} orgId={orgId} onChanged={state.reload} />
      ) : (
        <DocsTab kind="invoices" docs={invoices} companies={companies} lines={invLines}
          companyName={companyName} orgId={orgId} onChanged={state.reload} />
      )}
    </div>
  )
}

const PROPOSAL_STATUSES = ['draft', 'sent', 'accepted', 'declined']
const INVOICE_STATUSES = ['draft', 'sent', 'paid']

function DocsTab({ kind, docs, companies, lines, companyName, orgId, onChanged }: {
  kind: 'proposals' | 'invoices'
  docs: DocMeta[]; companies: Company[]; lines: DocLine[]
  companyName: (id: string | null | undefined) => string; orgId: string | null; onChanged: () => void
}) {
  const [creating, setCreating] = useState(false)
  const [printing, setPrinting] = useState<DocMeta | null>(null)
  const statuses = kind === 'proposals' ? PROPOSAL_STATUSES : INVOICE_STATUSES
  const listLabel = kind === 'proposals' ? 'Proposal' : 'Invoice'
  const nextNumber = `${kind === 'proposals' ? 'P' : 'INV'}-${String(docs.length + 1).padStart(3, '0')}`

  async function changeStatus(doc: DocMeta, status: string) {
    if (kind === 'proposals') {
      if (status === doc.status) return
      await updateProposalStatus(doc.id, status)
    } else {
      await updateInvoiceStatus(doc.id, status)
    }
    onChanged()
  }

  function openPrint(doc: DocMeta) {
    setPrinting(doc)
    document.body.classList.add('modal-open')
  }
  function closePrint() {
    document.body.classList.remove('modal-open')
    setPrinting(null)
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}>
        <Button variant="primary" onClick={() => setCreating(true)}>+ New {listLabel}</Button>
      </div>

      {docs.length === 0 ? (
        <div className="card"><EmptyState title={`No ${listLabel.toLowerCase()}s yet`} hint="Create a document with line items." /></div>
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <table>
            <thead><tr><th>{listLabel}</th><th>Client</th><th>Total</th><th>Status</th><th>Created</th><th /></tr></thead>
            <tbody>
              {docs.map((doc) => {
                const key = kind === 'proposals' ? 'proposal_id' : 'invoice_id'
                const docLines = lines.filter((l) => l[key] === doc.id)
                const total = docTotal(docLines)
                return (
                  <tr key={doc.id}>
                    <td style={{ fontWeight: 600 }}>{doc.number || '—'}</td>
                    <td className="muted">{companyName(doc.company_id)}</td>
                    <td className="money">{formatMoney(total)}</td>
                    <td>
                      <select style={{ width: 'auto' }} value={doc.status} aria-label="Status"
                        onChange={(e) => void changeStatus(doc, e.target.value)}>
                        {[...new Set([doc.status, ...statuses])].map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </td>
                    <td className="muted">{formatDate(doc.created_at)}</td>
                    <td><Button size="sm" onClick={() => openPrint(doc)}>Print</Button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {creating && <CreateDocModal kind={kind} orgId={orgId} companies={companies} defaultNumber={nextNumber}
        onClose={() => setCreating(false)} onCreated={() => { setCreating(false); onChanged() }} />}
      {printing && <PrintModal kind={kind} doc={printing}
        lines={lines.filter((l) => l[kind === 'proposals' ? 'proposal_id' : 'invoice_id'] === printing.id)}
        companyName={companyName} onClose={closePrint} />}
    </div>
  )
}

function CreateDocModal({ kind, orgId, companies, defaultNumber, onClose, onCreated }: {
  kind: 'proposals' | 'invoices'; orgId: string | null; companies: Company[]
  defaultNumber: string; onClose: () => void; onCreated: () => void
}) {
  const [number, setNumber] = useState(defaultNumber)
  const [companyId, setCompanyId] = useState('')
  const [lines, setLines] = useState([{ description: '', quantity: '1', unit_price: '' }])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function updateLine(i: number, patch: Partial<{ description: string; quantity: string; unit_price: string }>) {
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)))
  }

  async function submit() {
    const cleanLines = lines
      .filter((l) => l.description.trim() && Number(l.quantity) > 0)
      .map((l) => ({ description: l.description.trim(), quantity: Number(l.quantity), unit_price: Number(l.unit_price) || 0 }))
    if (cleanLines.length === 0) { setError('Add at least one line item'); return }
    setBusy(true); setError(null)
    try {
      const input = { number: number.trim() || defaultNumber, companyId: companyId || null, lines: cleanLines }
      if (kind === 'proposals') await createProposal(orgId, input)
      else await createInvoice(orgId, input)
      onCreated()
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); setBusy(false) }
  }

  return (
    <Modal title={`New ${kind === 'proposals' ? 'proposal' : 'invoice'}`} onClose={onClose} wide
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy} onClick={() => void submit()}>{busy ? 'Saving…' : 'Create'}</Button></>}>
      {error && <div className="form-error">{error}</div>}
      <div className="row" style={{ marginBottom: 14 }}>
        <Field label="Number"><input value={number} onChange={(e) => setNumber(e.target.value)} style={{ width: 150 }} /></Field>
        <Field label="Client">
          <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} style={{ minWidth: 220 }}>
            <option value="">— none —</option>
            {companies.filter((c) => !c.kind || c.kind === 'client').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      </div>

      <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 8 }}>Line items</div>
      {lines.map((l, i) => (
        <div key={i} className="row" style={{ marginBottom: 8 }}>
          <input aria-label={`Line ${i + 1} description`} placeholder="Description" value={l.description} onChange={(e) => updateLine(i, { description: e.target.value })} />
          <input aria-label={`Line ${i + 1} quantity`} type="number" min="0" step="0.01" placeholder="Qty" value={l.quantity} onChange={(e) => updateLine(i, { quantity: e.target.value })} style={{ width: 76 }} />
          <input aria-label={`Line ${i + 1} unit price`} type="number" min="0" step="0.01" placeholder="Price" value={l.unit_price} onChange={(e) => updateLine(i, { unit_price: e.target.value })} style={{ width: 110 }} />
          <Button variant="ghost" size="sm" onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))} aria-label="Remove line">✕</Button>
        </div>
      ))}
      <div style={{ marginTop: 6 }}>
        <Button size="sm" onClick={() => setLines((ls) => [...ls, { description: '', quantity: '1', unit_price: '' }])}>+ Add line</Button>
      </div>
    </Modal>
  )
}

function PrintModal({ kind, doc, lines, companyName, onClose }: {
  kind: 'proposals' | 'invoices'; doc: DocMeta; lines: DocLine[]
  companyName: (id: string | null | undefined) => string; onClose: () => void
}) {
  const total = docTotal(lines)
  const label = kind === 'proposals' ? 'Proposal' : 'Invoice'
  const ref = useDialogFocus(onClose)
  return createPortal(
    <div className="overlay">
      <div ref={ref} className="modal wide" role="dialog" aria-modal="true" aria-label={`${label} ${doc.number || ''}`} tabIndex={-1}>
        <div className="modal-head no-print"><h3>{label} · {doc.number || '—'}</h3><Button variant="ghost" size="sm" onClick={onClose} aria-label="Close">✕</Button></div>
        <div className="modal-body">
          <div className="print-area" style={{ padding: 12 }}>
            <div className="row between" style={{ marginBottom: 18 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 18 }}>Ventriee<span style={{ color: '#2f6df6' }}>.</span></div>
                <div className="muted" style={{ fontSize: 12 }}>{label} {doc.number || '—'}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="muted">Client</div>
                <div style={{ fontWeight: 600 }}>{companyName(doc.company_id)}</div>
                <div className="muted" style={{ fontSize: 12 }}>{formatDate(doc.created_at)}</div>
              </div>
            </div>
            <table>
              <thead><tr><th>Item</th><th style={{ textAlign: 'right' }}>Qty</th><th style={{ textAlign: 'right' }}>Rate</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td>{l.description}</td>
                    <td style={{ textAlign: 'right' }}>{Number(l.quantity)}</td>
                    <td style={{ textAlign: 'right' }}>{formatMoney(l.unit_price)}</td>
                    <td style={{ textAlign: 'right' }} className="money">{formatMoney(Number(l.quantity) * Number(l.unit_price))}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={3} style={{ textAlign: 'right', fontWeight: 600 }}>Total</td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }} className="money">{formatMoney(total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div className="modal-foot no-print">
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" onClick={() => window.print()}>Print / Save PDF</Button>
        </div>
        </div>
      </div>,
    document.body,
  )
}
