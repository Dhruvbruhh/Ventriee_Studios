// Typed data-access over Supabase. Every call runs with the signed-in user's
// token, so Row-Level Security decides what each read/write may touch — a
// forbidden row is simply absent, and a forbidden write errors.
import { supabase } from './supabase'
import type {
  Activity, CommandStatus, Company, Contact, Deal, Device, Invoice, Lead, LineItem, Membership, MembershipRole,
  Organization, Profile, Project, Proposal, RemoteCommand, SiteEvent, Task, TaskAssignment, TaskComment,
  UptimeCheck, Workspace,
} from './types'

/** Unwrap a Supabase `{ data, error }`, throwing a clean message on failure. */
function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

// --- Auth -----------------------------------------------------------------

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(error.message)
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut()
}

/** Send a password-reset email; the link lands back on this app's origin. */
export async function resetPassword(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
  if (error) throw new Error(error.message)
}

/** Set a new password after following a recovery link (requires the recovery session). */
export async function updatePassword(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password })
  if (error) throw new Error(error.message)
}

// --- Workspaces -----------------------------------------------------------

/** Personal workspace plus every org the user belongs to, with their role. */
export async function listWorkspaces(userId: string): Promise<Workspace[]> {
  const rows = must(
    await supabase
      .from('memberships')
      .select('role, org_id, organizations(id, name)')
      .eq('user_id', userId),
    // Untyped client infers embeds as arrays; memberships→organizations is to-one, so PostgREST returns an object.
  ) as unknown as { role: MembershipRole; org_id: string; organizations: { id: string; name: string } | null }[]

  const orgs: Workspace[] = rows
    .filter((r) => r.organizations)
    .map((r) => ({ orgId: r.org_id, name: r.organizations!.name, role: r.role }))
    .sort((a, b) => a.name.localeCompare(b.name))

  return [{ orgId: null, name: 'Personal', role: 'owner' }, ...orgs]
}

export async function createOrganization(name: string): Promise<Organization> {
  return must(await supabase.from('organizations').insert({ name }).select().single())
}

// --- Members / profiles ---------------------------------------------------

export async function listMembers(orgId: string): Promise<Membership[]> {
  return must(await supabase.from('memberships').select('*').eq('org_id', orgId))
}

export async function updateMemberRole(membershipId: string, role: MembershipRole): Promise<void> {
  must(await supabase.from('memberships').update({ role }).eq('id', membershipId).select().single())
}

export async function removeMember(membershipId: string): Promise<void> {
  const { error } = await supabase.from('memberships').delete().eq('id', membershipId)
  if (error) throw new Error(error.message)
}

/** Add an existing user to the org by their auth user id. */
export async function addMember(orgId: string, userId: string, role: MembershipRole): Promise<Membership> {
  return must(
    await supabase.from('memberships').insert({ org_id: orgId, user_id: userId, role }).select().single(),
  )
}

/** Invite someone by email through the invite-member Edge Function (owner/admin only, server-checked). */
export async function inviteMember(orgId: string, email: string, role: MembershipRole): Promise<{ invited: boolean }> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Not signed in')
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/invite-member`, {
    method: 'POST',
    headers: { authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ orgId, email: email.trim(), role }),
  })
  const body = await res.json().catch(() => null) as { ok?: boolean; invited?: boolean; error?: string } | null
  if (!res.ok || !body?.ok) throw new Error(body?.error ?? 'Invite failed')
  return { invited: body.invited ?? false }
}

/** Profiles for the given user ids, as a map. Missing ids are simply absent. */
export async function getProfiles(userIds: string[]): Promise<Map<string, Profile>> {
  const ids = [...new Set(userIds)].filter(Boolean)
  if (ids.length === 0) return new Map()
  const rows = must(
    await supabase.from('profiles').select('user_id, email, display_name').in('user_id', ids),
  ) as Profile[]
  return new Map(rows.map((p) => [p.user_id, p]))
}

// --- Projects -------------------------------------------------------------

export async function listProjects(orgId: string | null): Promise<Project[]> {
  const q = supabase.from('projects').select('*').order('created_at', { ascending: true })
  return must(await (orgId === null ? q.is('org_id', null) : q.eq('org_id', orgId)))
}

export async function createProject(orgId: string | null, name: string, status = 'active'): Promise<Project> {
  const { data: auth } = await supabase.auth.getUser()
  const ownerId = auth.user?.id
  if (!ownerId) throw new Error('Not signed in')
  return must(
    await supabase.from('projects').insert({ name, status, org_id: orgId, owner_id: ownerId }).select().single(),
  )
}

export async function updateProjectStatus(projectId: string, status: string): Promise<void> {
  must(await supabase.from('projects').update({ status }).eq('id', projectId).select().single())
}

// --- Tasks ----------------------------------------------------------------

export async function listTasksForProjects(projectIds: string[]): Promise<Task[]> {
  if (projectIds.length === 0) return []
  return must(await supabase.from('tasks').select('*').in('project_id', projectIds))
}

export interface NewTask {
  projectId: string
  title: string
  description?: string
  status?: string
  priority?: string
  deadline?: string | null
}

export async function createTask(input: NewTask): Promise<Task> {
  const { data: auth } = await supabase.auth.getUser()
  const createdBy = auth.user?.id
  if (!createdBy) throw new Error('Not signed in')
  return must(
    await supabase
      .from('tasks')
      .insert({
        project_id: input.projectId,
        title: input.title,
        description: input.description ?? '',
        status: input.status ?? 'todo',
        priority: input.priority ?? 'medium',
        deadline: input.deadline ?? null,
        created_by: createdBy,
      })
      .select()
      .single(),
  )
}

export async function updateTask(taskId: string, patch: Partial<Pick<Task, 'status' | 'priority' | 'deadline' | 'title' | 'description'>>): Promise<Task> {
  return must(await supabase.from('tasks').update(patch).eq('id', taskId).select().single())
}

// --- Assignments ----------------------------------------------------------

export async function listAssignments(taskIds: string[]): Promise<TaskAssignment[]> {
  if (taskIds.length === 0) return []
  return must(await supabase.from('task_assignments').select('*').in('task_id', taskIds))
}

export async function assignTask(taskId: string, userId: string): Promise<TaskAssignment> {
  return must(await supabase.from('task_assignments').insert({ task_id: taskId, user_id: userId }).select().single())
}

export async function unassignTask(assignmentId: string): Promise<void> {
  const { error } = await supabase.from('task_assignments').delete().eq('id', assignmentId)
  if (error) throw new Error(error.message)
}

/** Task ids assigned to a user (for the employee "my tasks" view). */
export async function listMyAssignedTaskIds(userId: string): Promise<string[]> {
  const rows = must(
    await supabase.from('task_assignments').select('task_id').eq('user_id', userId),
  ) as { task_id: string }[]
  return rows.map((r) => r.task_id)
}

export async function listTasksByIds(taskIds: string[]): Promise<Task[]> {
  if (taskIds.length === 0) return []
  return must(await supabase.from('tasks').select('*').in('id', taskIds))
}

// --- Comments -------------------------------------------------------------

export async function listComments(taskId: string): Promise<TaskComment[]> {
  return must(
    await supabase.from('task_comments').select('*').eq('task_id', taskId).order('created_at', { ascending: true }),
  )
}

export async function addComment(taskId: string, body: string): Promise<TaskComment> {
  const { data: auth } = await supabase.auth.getUser()
  const authorId = auth.user?.id
  if (!authorId) throw new Error('Not signed in')
  return must(
    await supabase.from('task_comments').insert({ task_id: taskId, author_id: authorId, body }).select().single(),
  )
}

// --- CRM + business tools -------------------------------------------------

/** Org-scoped list; null lists the personal workspace. */
async function listOrg<T>(table: string, orgId: string | null): Promise<T[]> {
  const q = supabase.from(table).select('*').order('created_at', { ascending: false })
  return must(await (orgId === null ? q.is('org_id', null) : q.eq('org_id', orgId)))
}

/** The signed-in user id, or throw. */
async function requireUserId(): Promise<string> {
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user?.id) throw new Error('Not signed in')
  return auth.user.id
}

export function listCompanies(orgId: string | null): Promise<Company[]> { return listOrg<Company>('companies', orgId) }
export async function createCompany(orgId: string | null, name: string, domain = '', website = ''): Promise<Company> {
  return must(await supabase.from('companies').insert({ org_id: orgId, owner_id: await requireUserId(), name, domain, website }).select().single())
}
export function listContacts(orgId: string | null): Promise<Contact[]> { return listOrg<Contact>('contacts', orgId) }
export async function createContact(orgId: string | null, input: { companyId?: string | null; name: string; email?: string; phone?: string }): Promise<Contact> {
  return must(await supabase.from('contacts').insert({
    org_id: orgId, owner_id: await requireUserId(), company_id: input.companyId ?? null,
    name: input.name, email: input.email ?? '', phone: input.phone ?? '',
  }).select().single())
}
export function listLeads(orgId: string | null): Promise<Lead[]> { return listOrg<Lead>('leads', orgId) }
export async function createLead(orgId: string | null, input: {
  companyId?: string | null; source?: string; status?: string; value?: number; notes?: string; nextFollowUp?: string | null
}): Promise<Lead> {
  return must(await supabase.from('leads').insert({
    org_id: orgId, owner_id: await requireUserId(), company_id: input.companyId ?? null,
    source: input.source ?? '', status: input.status ?? 'new', value: input.value ?? 0,
    notes: input.notes ?? '', next_follow_up: input.nextFollowUp ?? null,
  }).select().single())
}
export async function updateLead(leadId: string, patch: Partial<Pick<Lead, 'status' | 'value' | 'notes' | 'source'>> & { nextFollowUp?: string | null }): Promise<Lead> {
  const { nextFollowUp, ...rest } = patch
  const body = nextFollowUp !== undefined ? { ...rest, next_follow_up: nextFollowUp } : rest
  return must(await supabase.from('leads').update(body).eq('id', leadId).select().single())
}
export function listDeals(orgId: string | null): Promise<Deal[]> { return listOrg<Deal>('deals', orgId) }
export async function createDeal(orgId: string | null, input: {
  title: string; companyId?: string | null; leadId?: string | null; stage?: string; value?: number; notes?: string
}): Promise<Deal> {
  return must(await supabase.from('deals').insert({
    org_id: orgId, owner_id: await requireUserId(), company_id: input.companyId ?? null, lead_id: input.leadId ?? null,
    title: input.title, stage: input.stage ?? 'new', value: input.value ?? 0, notes: input.notes ?? '',
  }).select().single())
}
/** Move a deal through the pipeline; terminal stages stamp closed_at. */
export async function updateDealStage(dealId: string, stage: string): Promise<Deal> {
  const closedAt = stage === 'won' || stage === 'lost' ? new Date().toISOString() : null
  return must(await supabase.from('deals').update({ stage, closed_at: closedAt }).eq('id', dealId).select().single())
}
export function listActivities(orgId: string | null): Promise<Activity[]> { return listOrg<Activity>('activities', orgId) }
export async function addActivity(orgId: string | null, input: { kind: string; dealId?: string | null; body: string }): Promise<Activity> {
  return must(await supabase.from('activities').insert({
    org_id: orgId, owner_id: await requireUserId(), kind: input.kind,
    deal_id: input.dealId ?? null, body: input.body,
  }).select().single())
}

export function listProposals(orgId: string | null): Promise<Proposal[]> { return listOrg<Proposal>('proposals', orgId) }
export function listInvoices(orgId: string | null): Promise<Invoice[]> { return listOrg<Invoice>('invoices', orgId) }
export async function listProposalItems(proposalIds: string[]): Promise<LineItem[]> {
  if (proposalIds.length === 0) return []
  return must(await supabase.from('proposal_items').select('*').in('proposal_id', proposalIds))
}
export async function listInvoiceItems(invoiceIds: string[]): Promise<LineItem[]> {
  if (invoiceIds.length === 0) return []
  return must(await supabase.from('invoice_items').select('*').in('invoice_id', invoiceIds))
}

export interface DocInput {
  number?: string; companyId?: string | null; dealId?: string | null; notes?: string
  lines: Array<{ description: string; quantity: number; unit_price: number }>
}
async function insertDocItems(table: 'proposal_items' | 'invoice_items', parentId: string, items: DocInput['lines']): Promise<LineItem[]> {
  if (items.length === 0) return []
  const key = table === 'proposal_items' ? 'proposal_id' : 'invoice_id'
  const rows = items.map((i) => ({ [key]: parentId, description: i.description, quantity: i.quantity, unit_price: i.unit_price }))
  return must(await supabase.from(table).insert(rows).select())
}
export async function createProposal(orgId: string | null, input: DocInput & { status?: string }): Promise<{ proposal: Proposal; lines: LineItem[] }> {
  const proposal = must(await supabase.from('proposals').insert({
    org_id: orgId, owner_id: await requireUserId(), number: input.number ?? '', company_id: input.companyId ?? null,
    deal_id: input.dealId ?? null, status: input.status ?? 'draft', notes: input.notes ?? '',
  }).select().single()) as Proposal as Proposal
  const lines = await insertDocItems('proposal_items', proposal.id, input.lines)
  return { proposal, lines }
}
export async function updateProposalStatus(proposalId: string, status: string): Promise<Proposal> {
  const sentAt = status === 'sent' ? new Date().toISOString() : null
  return must(await supabase.from('proposals').update({ status, sent_at: sentAt }).eq('id', proposalId).select().single())
}
export async function createInvoice(orgId: string | null, input: DocInput & { status?: string }): Promise<{ invoice: Invoice; lines: LineItem[] }> {
  const invoice = must(await supabase.from('invoices').insert({
    org_id: orgId, owner_id: await requireUserId(), number: input.number ?? '', company_id: input.companyId ?? null,
    deal_id: input.dealId ?? null, status: input.status ?? 'draft', notes: input.notes ?? '',
  }).select().single()) as Invoice as Invoice
  const lines = await insertDocItems('invoice_items', invoice.id, input.lines)
  return { invoice, lines }
}
export async function updateInvoiceStatus(invoiceId: string, status: string): Promise<Invoice> {
  const now = new Date().toISOString()
  const patch = status === 'sent' ? { status, sent_at: now } : status === 'paid' ? { status, paid_at: now } : { status }
  return must(await supabase.from('invoices').update(patch).eq('id', invoiceId).select().single())
}

// --- Desktop IDE monitor (dashboard surface) ------------------------------

/** Devices of an org (RLS: owner/admin see them; project_manager sees none). */
export async function listDevices(orgId: string | null): Promise<Device[]> {
  if (orgId === null) return []
  return must(await supabase.from('devices').select('*').eq('org_id', orgId).order('last_seen_at', { ascending: false }))
}
/** Enqueue a remote command to a device you can control (RLS enforces). */
export async function enqueueCommand(input: {
  deviceId: string; orgId: string | null; type: string; payload?: Record<string, unknown>; requiresConfirmation?: boolean
}): Promise<RemoteCommand> {
  return must(await supabase.from('commands').insert({
    device_id: input.deviceId, org_id: input.orgId, type: input.type,
    payload: input.payload ?? {}, requires_confirmation: input.requiresConfirmation ?? false,
  }).select().single())
}
export async function listCommands(deviceId: string): Promise<RemoteCommand[]> {
  return must(await supabase.from('commands').select('*').eq('device_id', deviceId).order('created_at', { ascending: false }).limit(50))
}
export type { CommandStatus }

// --- Client-site analytics (migration 0011) -------------------------------

/** Visitor events for a company within the last N days, newest first. */
export async function listSiteEvents(companyId: string, days = 30): Promise<SiteEvent[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  return must(await supabase.from('site_events').select('*').eq('company_id', companyId).gte('created_at', since))
}

/** Uptime checks for a company within the last N days, newest first. */
export async function listUptimeChecks(companyId: string, days = 30): Promise<UptimeCheck[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  return must(await supabase.from('uptime_checks').select('*').eq('company_id', companyId).gte('checked_at', since))
}
