import { useState, type FormEvent } from 'react'
import { useSession } from '../state/session'
import { createOrganization } from '../lib/api'
import { ORG_NAME_MAX, orgErrorText, orgNameProblem } from '../lib/org'
import { Button, Field, Modal } from './ui'

/** Name field + button. Creates the organization and switches to it. */
function CreateOrganizationForm({ onDone }: { onDone?: () => void }) {
  const { reloadWorkspaces, setWorkspaceByOrg } = useSession()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const problem = orgNameProblem(name)
    if (problem) { setError(problem); return }
    setBusy(true); setError(null)
    try {
      const org = await createOrganization(name.trim())
      await reloadWorkspaces()
      setWorkspaceByOrg(org.id)
      onDone?.()
    } catch (err) {
      setError(orgErrorText(err))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)}>
      {error && <div className="form-error" role="alert">{error}</div>}
      <Field label="Organization name">
        <input value={name} maxLength={ORG_NAME_MAX} placeholder="Your agency or team" onChange={(e) => setName(e.target.value)} />
      </Field>
      <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Creating…' : 'Create organization'}</Button>
    </form>
  )
}

/** Shown above the page while the person has no organization yet. */
export function CreateOrganizationCard() {
  return (
    <div className="card card-pad" style={{ marginBottom: 24, maxWidth: 520 }}>
      <h3 style={{ marginTop: 0 }}>Create your organization</h3>
      <p className="muted" style={{ marginBottom: 14 }}>
        You are in your Personal workspace. Create an organization to invite your team, assign tasks and follow your clients.
      </p>
      <CreateOrganizationForm />
    </div>
  )
}

export function CreateOrganizationModal({ onClose }: { onClose: () => void }) {
  return <Modal title="New organization" onClose={onClose}><CreateOrganizationForm onDone={onClose} /></Modal>
}
