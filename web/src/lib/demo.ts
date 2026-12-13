// Local preview data. Activated only by `?demo=1` **and** `import.meta.env.DEV`,
// so the production build strips this module entirely (Vite drops the branch) —
// demo mode can never ship. When active, `supabase.ts` swaps the real client for
// a read-only fake that answers from the tables below, so no Supabase call runs.
import type { SiteEvent, UptimeCheck } from './types'
import { DEMO_ORG_ID, DEMO_USER, DEMO_USER_ID } from './demoConfig'

const USER_ADMIN = 'user_demo_admin'
const USER_PM = 'user_demo_pm'
const USER_EMP = 'user_demo_emp'
const USER_EMP2 = 'user_demo_emp2'

// --- date helpers (relative to load time) --------------------------------

const MIN = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000
const iso = (offsetMs: number) => new Date(Date.now() - offsetMs).toISOString()
const daysAgo = (n: number) => iso(n * DAY)
const daysFromNow = (n: number) => iso(-n * DAY)
const hoursAgo = (n: number) => iso(n * HOUR)
const minutesAgo = (n: number) => iso(n * MIN)

type Row = Record<string, unknown> & { org_id?: string | null }

// --- core rows ------------------------------------------------------------

const companies: Row[] = [
  { id: 'co_donayan', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, name: 'Donayan', domain: 'donayan.com', website: 'https://donayan.com', created_at: daysAgo(120) },
  { id: 'co_twoplus', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, name: 'TwoPlus Fit', domain: 'twoplus.fit', website: 'https://twoplus.fit', created_at: daysAgo(110) },
  { id: 'co_sevengreens', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, name: '7Greens', domain: '7greens.in', website: 'https://7greens.in', created_at: daysAgo(95) },
  { id: 'co_quintelist', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, name: 'Quintelist', domain: 'quintelist.in', website: 'https://quintelist.in', created_at: daysAgo(80) },
  { id: 'co_gym56', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, name: 'Gym56', domain: 'gym56.cc.cd', website: 'https://gym56.cc.cd', created_at: daysAgo(60) },
  { id: 'co_policyadda', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, name: 'PolicyAdda', domain: 'policyadda.co.in', website: 'https://policyadda.co.in', created_at: daysAgo(40) },
  { id: 'co_techsc0ut', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, kind: 'private_project', name: 'TechSc0ut', domain: 'techsc0ut.vercel.app', website: 'https://techsc0ut.vercel.app', created_at: daysAgo(90) },
  { id: 'co_exyo', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, kind: 'private_project', name: 'Exyo', domain: 'exyo.cc.cd', website: 'https://exyo.cc.cd', created_at: daysAgo(70) },
  { id: 'co_vriee', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, kind: 'internal', name: 'Ventriee', domain: 'ventriee.in', website: 'https://ventriee.in', created_at: daysAgo(400) },
]

const contacts: Row[] = [
  { id: 'ct1', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_donayan', name: 'Aisha Khan', email: 'aisha@donayan.com', phone: '+91 90000 11111', created_at: daysAgo(100) },
  { id: 'ct2', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_donayan', name: 'Rahul Verma', email: 'rahul@donayan.com', phone: '+91 90000 22222', created_at: daysAgo(90) },
  { id: 'ct3', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_twoplus', name: 'Marco Silva', email: 'marco@twoplus.fit', phone: '+351 912 000 000', created_at: daysAgo(85) },
  { id: 'ct4', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_sevengreens', name: 'Nina Patel', email: 'nina@7greens.in', phone: '+91 90000 33333', created_at: daysAgo(80) },
  { id: 'ct5', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_quintelist', name: 'Owen Murray', email: 'owen@quintelist.in', phone: '+1 555 010 2020', created_at: daysAgo(55) },
  { id: 'ct6', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_policyadda', name: 'Sneha Rao', email: 'sneha@policyadda.co.in', phone: '+91 90000 44444', created_at: daysAgo(30) },
]

const leads: Row[] = [
  { id: 'ld1', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_donayan', source: 'Website', status: 'qualified', value: 4000, notes: 'Asked about a Q4 retainer.', next_follow_up: daysAgo(1), created_at: daysAgo(20) },
  { id: 'ld2', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_twoplus', source: 'Referral', status: 'new', value: 5000, notes: 'Brand refresh inquiry.', next_follow_up: daysAgo(3), created_at: daysAgo(12) },
  { id: 'ld3', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_gym56', source: 'Cold email', status: 'proposal', value: 3500, notes: 'Site rebuild proposal sent.', next_follow_up: hoursAgo(6), created_at: daysAgo(15) },
  { id: 'ld4', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_policyadda', source: 'Website', status: 'qualified', value: 6000, notes: 'Compliance content package.', next_follow_up: daysFromNow(2), created_at: daysAgo(5) },
  { id: 'ld5', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_quintelist', source: 'Events', status: 'new', value: 3000, notes: 'Met at a conference.', next_follow_up: daysFromNow(7), created_at: daysAgo(3) },
]

const deals: Row[] = [
  { id: 'dl1', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_donayan', lead_id: 'ld1', title: 'Q4 retainer · Donayan', stage: 'proposal', value: 12000, notes: '', closed_at: null, created_at: daysAgo(15) },
  { id: 'dl2', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_twoplus', title: 'Website redesign · TwoPlus', stage: 'won', value: 8000, notes: '', closed_at: daysAgo(1), created_at: daysAgo(40) },
  { id: 'dl3', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_sevengreens', title: 'Content pipeline · 7Greens', stage: 'contacted', value: 5000, notes: '', closed_at: null, created_at: daysAgo(25) },
  { id: 'dl4', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_quintelist', title: 'CRO sprint · Quintelist', stage: 'won', value: 6000, notes: '', closed_at: daysAgo(2), created_at: daysAgo(50) },
  { id: 'dl5', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_gym56', lead_id: 'ld3', title: 'Brand refresh · Gym56', stage: 'new', value: 3500, notes: '', closed_at: null, created_at: daysAgo(8) },
  { id: 'dl6', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_policyadda', title: 'Compliance pages · PolicyAdda', stage: 'lost', value: 2000, notes: 'Went with another agency.', closed_at: daysAgo(10), created_at: daysAgo(35) },
  { id: 'dl7', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, company_id: 'co_techsc0ut', title: 'Platform dev · TechSc0ut', stage: 'proposal', value: 15000, notes: '', closed_at: null, created_at: daysAgo(6) },
]

const activities: Row[] = [
  { id: 'ac1', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, kind: 'note', deal_id: 'dl1', contact_id: 'ct1', body: 'Call with Aisha: budget approved, waiting on scope doc.', created_at: hoursAgo(4) },
  { id: 'ac2', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, kind: 'deal', deal_id: 'dl2', contact_id: 'ct3', body: 'Contract signed · kickoff next week.', created_at: daysAgo(1) },
  { id: 'ac3', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, kind: 'note', deal_id: 'dl3', contact_id: 'ct4', body: 'Sent wireframe links; awaiting feedback.', created_at: hoursAgo(20) },
]

const proposals: Row[] = [
  { id: 'pp1', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, number: 'P-2026-014', company_id: 'co_donayan', deal_id: 'dl1', status: 'sent', notes: 'Q4 retainer, 3 months.', sent_at: daysAgo(4), created_at: daysAgo(10) },
  { id: 'pp2', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, number: 'P-2026-015', company_id: 'co_quintelist', deal_id: 'dl4', status: 'draft', notes: 'CRO sprint.', sent_at: null, created_at: daysAgo(3) },
]

const invoices: Row[] = [
  { id: 'iv1', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, number: 'INV-2026-031', company_id: 'co_donayan', deal_id: 'dl2', status: 'sent', notes: 'Website refresh phase 1.', sent_at: daysAgo(7), paid_at: null, created_at: daysAgo(9) },
  { id: 'iv2', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, number: 'INV-2026-030', company_id: 'co_twoplus', deal_id: 'dl2', status: 'paid', notes: 'Brand identity package.', sent_at: daysAgo(18), paid_at: daysAgo(5), created_at: daysAgo(20) },
  { id: 'iv3', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, number: 'INV-2026-032', company_id: 'co_sevengreens', deal_id: 'dl3', status: 'sent', notes: 'CMS migration support.', sent_at: daysAgo(2), paid_at: null, created_at: daysAgo(4) },
]

const proposalItems: Row[] = [
  { id: 'pi1', proposal_id: 'pp1', description: 'Design system audit', quantity: 1, unit_price: 3000 },
  { id: 'pi2', proposal_id: 'pp1', description: 'Monthly retainer', quantity: 3, unit_price: 2000 },
  { id: 'pi3', proposal_id: 'pp2', description: 'CRO sprint', quantity: 1, unit_price: 6000 },
]

const invoiceItems: Row[] = [
  { id: 'ii1', invoice_id: 'iv1', description: 'Website refresh phase 1', quantity: 1, unit_price: 8000 },
  { id: 'ii2', invoice_id: 'iv2', description: 'Brand identity package', quantity: 1, unit_price: 6000 },
  { id: 'ii3', invoice_id: 'iv3', description: 'CMS migration support', quantity: 1, unit_price: 4000 },
]

const projects: Row[] = [
  { id: 'pr1', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, name: 'Donayan website refresh', status: 'active', client_id: 'co_donayan', created_at: daysAgo(90) },
  { id: 'pr2', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, name: 'TwoPlus brand system', status: 'active', client_id: 'co_twoplus', created_at: daysAgo(75) },
  { id: 'pr3', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, name: '7Greens CMS migration', status: 'completed', client_id: 'co_sevengreens', created_at: daysAgo(200) },
  { id: 'pr4', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, name: 'Quintelist SEO audit', status: 'active', client_id: 'co_quintelist', created_at: daysAgo(40) },
  { id: 'pr5', org_id: DEMO_ORG_ID, owner_id: DEMO_USER_ID, name: 'PolicyAdda redesign', status: 'active', client_id: 'co_policyadda', created_at: daysAgo(30) },
]

const tasks: Row[] = [
  { id: 't1', project_id: 'pr1', title: 'Homepage hero sections', description: 'Design and build the hero layout for desktop and mobile.', status: 'in_progress', priority: 'high', deadline: daysFromNow(2), created_by: DEMO_USER_ID, created_at: daysAgo(6), updated_at: hoursAgo(2), run_status: 'running', run_model: 'mercury-3', run_agent: 'ui-designer', run_device_id: 'dev1' },
  { id: 't2', project_id: 'pr1', title: 'Fix login form validation', description: 'Client reported 500 on submit with empty email.', status: 'in_review', priority: 'urgent', deadline: daysAgo(1), created_by: DEMO_USER_ID, created_at: daysAgo(2), updated_at: hoursAgo(1), run_status: 'failed', run_model: 'mercury-3', run_agent: 'senior-developer', run_device_id: 'dev1' },
  { id: 't3', project_id: 'pr2', title: 'Logo concepts', description: 'Three directions to present on Thursday.', status: 'todo', priority: 'medium', deadline: daysFromNow(5), created_by: DEMO_USER_ID, created_at: daysAgo(4), updated_at: daysAgo(4) },
  { id: 't4', project_id: 'pr4', title: 'Keyword cluster research', description: 'Group the primary keywords into clusters for the audit.', status: 'in_progress', priority: 'high', deadline: daysAgo(1), created_by: USER_PM, created_at: daysAgo(3), updated_at: hoursAgo(3), run_status: 'queued' },
  { id: 't5', project_id: 'pr5', title: 'Accessibility pass', description: 'WCAG AA audit on the new template pages.', status: 'blocked', priority: 'high', deadline: daysFromNow(1), created_by: USER_PM, created_at: daysAgo(2), updated_at: daysAgo(1) },
  { id: 't6', project_id: 'pr3', title: 'Migrate blog posts', description: 'Move 40 posts, preserve permalinks.', status: 'completed', priority: 'low', deadline: daysAgo(20), created_by: DEMO_USER_ID, created_at: daysAgo(30), updated_at: daysAgo(18) },
  { id: 't7', project_id: 'pr1', title: 'Copywriting across pages', description: 'Tone pass on all English copy.', status: 'todo', priority: 'medium', deadline: daysFromNow(6), created_by: DEMO_USER_ID, created_at: daysAgo(1), updated_at: daysAgo(1) },
  { id: 't8', project_id: 'pr2', title: 'Type scale tokens', description: 'Define the type scale as design tokens.', status: 'in_progress', priority: 'medium', deadline: daysFromNow(3), created_by: DEMO_USER_ID, created_at: daysAgo(1), updated_at: hoursAgo(2), run_status: 'starting', run_model: 'mercury-3', run_agent: 'design-system' },
]

const assignments: Row[] = [
  { id: 'a1', task_id: 't1', user_id: DEMO_USER_ID, assigned_at: daysAgo(5) },
  { id: 'a2', task_id: 't2', user_id: USER_ADMIN, assigned_at: daysAgo(4) },
  { id: 'a3', task_id: 't4', user_id: USER_PM, assigned_at: daysAgo(3) },
  { id: 'a4', task_id: 't5', user_id: USER_EMP, assigned_at: daysAgo(2) },
  { id: 'a5', task_id: 't8', user_id: USER_EMP2, assigned_at: daysAgo(1) },
]

const memberships: Row[] = [
  { id: 'mm_owner', org_id: DEMO_ORG_ID, user_id: DEMO_USER_ID, role: 'owner', created_at: daysAgo(365), organizations: { id: DEMO_ORG_ID, name: 'Ventriee' } },
  { id: 'mm_admin', org_id: DEMO_ORG_ID, user_id: USER_ADMIN, role: 'admin', created_at: daysAgo(300) },
  { id: 'mm_pm', org_id: DEMO_ORG_ID, user_id: USER_PM, role: 'project_manager', created_at: daysAgo(250) },
  { id: 'mm_emp', org_id: DEMO_ORG_ID, user_id: USER_EMP, role: 'employee', created_at: daysAgo(200) },
  { id: 'mm_emp2', org_id: DEMO_ORG_ID, user_id: USER_EMP2, role: 'employee', created_at: daysAgo(180) },
]

const profiles: Row[] = [
  { user_id: DEMO_USER_ID, email: 'dhruv@ventriee.in', display_name: 'Dhruv' },
  { user_id: USER_ADMIN, email: 'priya@ventriee.in', display_name: 'Priya' },
  { user_id: USER_PM, email: 'arjun@ventriee.in', display_name: 'Arjun' },
  { user_id: USER_EMP, email: 'mei@ventriee.in', display_name: 'Mei' },
  { user_id: USER_EMP2, email: 'zoe@ventriee.in', display_name: 'Zoe' },
]

const devices: Row[] = [
  { id: 'dev1', user_id: DEMO_USER_ID, org_id: DEMO_ORG_ID, name: 'Dhruv laptop A', platform: 'win32', app_version: '0.3.20', current_project: 'Donayan website refresh', remote_enabled: true, last_seen_at: minutesAgo(5), created_at: daysAgo(60) },
  { id: 'dev2', user_id: USER_ADMIN, org_id: DEMO_ORG_ID, name: 'Priya MacBook', platform: 'darwin', app_version: '0.3.20', current_project: 'TwoPlus brand system', remote_enabled: true, last_seen_at: minutesAgo(50), created_at: daysAgo(55) },
  { id: 'dev3', user_id: USER_PM, org_id: DEMO_ORG_ID, name: 'Arjun workstation', platform: 'linux', app_version: '0.3.18', current_project: '', remote_enabled: false, last_seen_at: daysAgo(3), created_at: daysAgo(80) },
]

const commands: Row[] = [
  { id: 'cmd1', device_id: 'dev1', org_id: DEMO_ORG_ID, type: 'project.status', payload: {}, status: 'done', requires_confirmation: false, result: { ok: true }, error: '', requested_by: DEMO_USER_ID, created_at: daysAgo(2), claimed_at: daysAgo(2), finished_at: daysAgo(2), expires_at: daysAgo(1) },
  { id: 'cmd2', device_id: 'dev1', org_id: DEMO_ORG_ID, type: 'run.start', payload: { instruction: 'Fix the failing build on the login page' }, status: 'running', requires_confirmation: true, result: {}, error: '', requested_by: DEMO_USER_ID, created_at: hoursAgo(1), claimed_at: hoursAgo(1), finished_at: null, expires_at: daysFromNow(1) },
  { id: 'cmd3', device_id: 'dev1', org_id: DEMO_ORG_ID, type: 'preview.open', payload: {}, status: 'done', requires_confirmation: false, result: { port: 3000 }, error: '', requested_by: DEMO_USER_ID, created_at: daysAgo(4), claimed_at: daysAgo(4), finished_at: daysAgo(4), expires_at: daysAgo(3) },
]

// --- generated site analytics (per company) -------------------------------

const PATHS = ['/', '/pricing', '/features', '/blog/hello', '/contact']
const REFS = ['', '', 'news.example.com', 'google.com']
const COUNTRIES = ['us', 'in', 'gb', 'de', 'br']
const DEVICE_TYPES = ['desktop', 'desktop', 'mobile', 'mobile', 'tablet']

function demoEvents(companyId: string): SiteEvent[] {
  const out: SiteEvent[] = []
  for (let i = 0; i < 30; i++) {
    for (let j = 0; j < 3 + (i % 5); j++) {
      out.push({
        id: `${companyId}-e-${i}-${j}`,
        org_id: DEMO_ORG_ID,
        company_id: companyId,
        path: PATHS[j % PATHS.length],
        ref_domain: REFS[j % REFS.length],
        country: COUNTRIES[(i + j) % COUNTRIES.length],
        device_type: DEVICE_TYPES[(i + j) % DEVICE_TYPES.length],
        created_at: new Date(Date.now() - i * DAY - j * HOUR).toISOString(),
      })
    }
  }
  return out
}

function demoChecks(companyId: string): UptimeCheck[] {
  const out: UptimeCheck[] = []
  for (let i = 0; i < 120; i++) {
    const fail = i === 20 || i === 21 || i === 40 || i === 60 || i === 61
    out.push({
      id: `${companyId}-c-${i}`,
      org_id: DEMO_ORG_ID,
      company_id: companyId,
      ok: !fail,
      response_ms: 120 + ((i * 7) % 300),
      checked_at: new Date(Date.now() - i * HOUR).toISOString(),
    })
  }
  return out
}

// --- read-only fake query builder -----------------------------------------

let demoDataCache: Record<string, Row[]> | null = null
/** All demo rows, built lazily so the module has no top-level side effects. */
function demoData(): Record<string, Row[]> {
  if (!demoDataCache) {
    demoDataCache = {
      memberships,
      profiles,
      projects,
      tasks,
      task_assignments: assignments,
      task_comments: [],
      companies,
      contacts,
      leads,
      deals,
      activities,
      proposals,
      proposal_items: proposalItems,
      invoices,
      invoice_items: invoiceItems,
      devices,
      commands,
      site_events: companies.flatMap((c) => demoEvents(String(c.id))) as unknown as Row[],
      uptime_checks: companies.flatMap((c) => demoChecks(String(c.id))) as unknown as Row[],
    }
  }
  return demoDataCache
}

class DemoQuery {
  private filters: Array<(r: Row) => boolean> = []
  private mutation = false

  constructor(private table: string) {}

  select(): this { return this }
  order(_col: string, _o?: unknown): this { return this }
  limit(_n: number): this { return this }
  single(): this { return this }

  eq(col: string, val: unknown): this {
    this.filters.push((r) => r[col] === val)
    return this
  }
  is(col: string, val: unknown): this {
    const v = val ?? null
    this.filters.push((r) => (r[col] ?? null) === v)
    return this
  }
  in(col: string, vals: unknown[]): this {
    this.filters.push((r) => vals.includes(r[col]))
    return this
  }
  gte(col: string, val: string): this {
    this.filters.push((r) => String(r[col]) >= val)
    return this
  }
  lte(col: string, val: string): this {
    this.filters.push((r) => String(r[col]) <= val)
    return this
  }
  insert(): this { this.mutation = true; return this }
  update(): this { this.mutation = true; return this }
  delete(): this { this.mutation = true; return this }

  /** Resolve the query once awaited: `{ data, error }`, as Supabase returns. */
  then<TResult1 = { data: Row[] | null; error: { message: string } | null }, TResult2 = never>(
    onFulfilled?: ((value: TResult1) => TResult1 | PromiseLike<TResult1>) | null,
    onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.run()).then(onFulfilled as never, onRejected as never)
  }

  private run(): { data: Row[] | null; error: { message: string } | null } {
    if (this.mutation) return { data: null, error: { message: 'Demo mode is read-only' } }
    const data = (demoData()[this.table] ?? []).filter((r) => this.filters.every((f) => f(r)))
    return { data, error: null }
  }
}

/**
 * A minimal stand-in for the Supabase client that serves only the read queries
 * the app issues, from in-memory demo rows. Cast to `SupabaseClient` at the
 * call site; the real client is never touched in demo mode.
 */
export function createDemoSupabase(): unknown {
  return {
    from: (table: string) => new DemoQuery(table),
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: DEMO_USER }, error: null }),
      signInWithPassword: async () => ({ data: {}, error: null }),
      signOut: async () => {},
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      resetPasswordForEmail: async () => ({ error: null }),
      updateUser: async () => ({ data: {}, error: null }),
    },
    channel: () => {
      const ch = { on: () => ch, subscribe: () => {} }
      return ch
    },
    removeChannel: async () => {},
  }
}
