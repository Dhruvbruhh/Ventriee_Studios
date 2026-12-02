import { useState } from 'react'
import { useSession } from '../state/session'
import { useAsync } from '../lib/useAsync'
import { createCompany, createContact, listCompanies, listContacts } from '../lib/api'
import { Button, EmptyState, ErrorState, Field, Modal, Spinner } from '../components/ui'
import { formatDate } from '../lib/format'
import type { Company } from '../lib/types'

export function Contacts() {
  const { workspace } = useSession()
  const orgId = workspace.orgId
  const [companyOpen, setCompanyOpen] = useState(false)
  const [contactOpen, setContactOpen] = useState(false)
  const state = useAsync(async () => {
    const [companies, contacts] = await Promise.all([listCompanies(orgId), listContacts(orgId)])
    return { companies, contacts }
  }, [orgId])

  if (state.loading) return <Spinner />
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />
  const { companies, contacts } = state.data!
  const companyName = (id: string | null | undefined) => companies.find((c) => c.id === id)?.name ?? '—'

  return (
    <div>
      <h1 className="page-title">Contacts &amp; Companies</h1>
      <p className="page-sub">{workspace.name}</p>

      <div className="section-head"><h2>Companies</h2><Button variant="primary" onClick={() => setCompanyOpen(true)}>+ New company</Button></div>
      <div className="card" style={{ overflow: 'hidden', marginBottom: 28 }}>
        {companies.length === 0 ? (
          <EmptyState title="No companies yet" hint="Add a company to start tracking clients." />
        ) : (
          <table>
            <thead><tr><th>Name</th><th>Domain</th><th>Website</th><th>Added</th></tr></thead>
            <tbody>
              {companies.map((c) => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 600 }}>{c.name}</td>
                  <td className="muted">{c.domain || '—'}</td>
                  <td className="muted">{c.website || '—'}</td>
                  <td className="muted">{formatDate(c.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="section-head"><h2>Contacts</h2><Button variant="primary" onClick={() => setContactOpen(true)}>+ New contact</Button></div>
      <div className="card" style={{ overflow: 'hidden' }}>
        {contacts.length === 0 ? (
          <EmptyState title="No contacts yet" hint="Add contacts so you can reach the right people." />
        ) : (
          <table>
            <thead><tr><th>Name</th><th>Company</th><th>Email</th><th>Phone</th></tr></thead>
            <tbody>
              {contacts.map((ct) => (
                <tr key={ct.id}>
                  <td style={{ fontWeight: 600 }}>{ct.name}</td>
                  <td className="muted">{companyName(ct.company_id)}</td>
                  <td>{ct.email || '—'}</td>
                  <td className="muted">{ct.phone || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {companyOpen && <CompanyModal orgId={orgId} companies={companies} onClose={() => setCompanyOpen(false)} onCreated={() => { setCompanyOpen(false); state.reload() }} />}
      {contactOpen && <ContactModal orgId={orgId} companies={companies} onClose={() => setContactOpen(false)} onCreated={() => { setContactOpen(false); state.reload() }} />}
    </div>
  )
}

function CompanyModal({ orgId, onClose, onCreated, companies }: {
  orgId: string | null; onClose: () => void; onCreated: () => void; companies: Company[]
}) {
  const [name, setName] = useState('')
  const [domain, setDomain] = useState('')
  const [website, setWebsite] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  void companies

  async function submit() {
    if (!name.trim()) return
    setBusy(true); setError(null)
    try { await createCompany(orgId, name.trim(), domain.trim(), website.trim()); onCreated() }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed'); setBusy(false) }
  }

  return (
    <Modal title="New company" onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy || !name.trim()} onClick={() => void submit()}>{busy ? 'Saving…' : 'Create'}</Button></>}>
      {error && <div className="form-error">{error}</div>}
      <Field label="Name"><input value={name} autoFocus onChange={(e) => setName(e.target.value)} placeholder="Acme Inc." /></Field>
      <Field label="Domain"><input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="acme.com" /></Field>
      <Field label="Website"><input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://acme.com" /></Field>
    </Modal>
  )
}

function ContactModal({ orgId, companies, onClose, onCreated }: {
  orgId: string | null; companies: Company[]; onClose: () => void; onCreated: () => void
}) {
  const [name, setName] = useState('')
  const [companyId, setCompanyId] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (!name.trim()) return
    setBusy(true); setError(null)
    try {
      await createContact(orgId, { name: name.trim(), companyId: companyId || null, email: email.trim(), phone: phone.trim() })
      onCreated()
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed'); setBusy(false) }
  }

  return (
    <Modal title="New contact" onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy || !name.trim()} onClick={() => void submit()}>{busy ? 'Saving…' : 'Create'}</Button></>}>
      {error && <div className="form-error">{error}</div>}
      <Field label="Name"><input value={name} autoFocus onChange={(e) => setName(e.target.value)} placeholder="Ada Lovelace" /></Field>
      <Field label="Company">
        <select value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
          <option value="">— none —</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <Field label="Email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ada@acme.com" /></Field>
      <Field label="Phone"><input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
    </Modal>
  )
}
