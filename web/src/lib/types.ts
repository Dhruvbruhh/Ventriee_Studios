// Row shapes for the shared Supabase backend. Mirrors
// supabase/migrations/0001_multitenant_foundation.sql, 0002_remote_control.sql,
// 0003_web_dashboard.sql and 0004_ownership_guard.sql.
// RLS on the server is the authority on access; these are just the wire shapes.

export type MembershipRole = 'owner' | 'admin' | 'project_manager' | 'employee'

export interface Organization { id: string; name: string; owner_id: string; created_at: string }
export interface Membership { id: string; org_id: string; user_id: string; role: MembershipRole; created_at: string }
/** org_id null => the user's personal workspace. */
export interface Project { id: string; org_id: string | null; owner_id: string; name: string; status: string; created_at: string; client_id?: string | null }
export interface Task {
  id: string
  project_id: string
  title: string
  description: string
  status: string
  priority: string
  deadline: string | null
  created_by: string
  created_at: string
  updated_at: string
  /** Desktop agent activity (migration 0005); '' when the task never ran on a desktop. */
  run_status?: string
  run_model?: string
  run_agent?: string
  /** Device that ran the task (migration 0017); absent until the desktop reports it. */
  run_device_id?: string | null
}
export interface TaskAssignment { id: string; task_id: string; user_id: string; assigned_at: string }
export interface TaskComment { id: string; task_id: string; author_id: string; body: string; created_at: string }
export interface Profile { user_id: string; email: string; display_name: string }

/** The workspace the dashboard is scoped to: personal (org null) or one org. */
export interface Workspace {
  orgId: string | null
  name: string
  /** The signed-in user's role in this workspace. Personal => 'owner'. */
  role: MembershipRole
}

// --- CRM + business tools (migration 0010) -------------------------------

export interface Company {
  id: string; org_id: string | null; owner_id: string
  name: string; domain: string; website: string; created_at: string
  /** 'client' (default) | 'private_project' | 'internal' (migration 0013). */
  kind?: string
}
export interface Contact {
  id: string; org_id: string | null; owner_id: string; company_id: string | null
  name: string; email: string; phone: string; created_at: string
}
export interface Lead {
  id: string; org_id: string | null; owner_id: string; company_id: string | null
  source: string; status: string; value: number; notes: string
  next_follow_up: string | null; created_at: string
}
export interface Deal {
  id: string; org_id: string | null; owner_id: string; company_id: string | null; lead_id: string | null
  title: string; stage: string; value: number; notes: string; closed_at: string | null; created_at: string
}
export interface Activity {
  id: string; org_id: string | null; owner_id: string
  kind: string; deal_id: string | null; contact_id: string | null; body: string; created_at: string
}
export interface LineItem { id: string; description: string; quantity: number; unit_price: number }
export interface Proposal {
  id: string; org_id: string | null; owner_id: string; number: string
  deal_id: string | null; company_id: string | null; status: string; notes: string
  sent_at: string | null; created_at: string
}
export interface Invoice {
  id: string; org_id: string | null; owner_id: string; number: string
  deal_id: string | null; company_id: string | null; status: string; notes: string
  sent_at: string | null; paid_at: string | null; created_at: string
}

// --- Client-site analytics (migration 0011) -------------------------------

export interface SiteEvent {
  id: string
  org_id: string | null
  company_id: string | null
  path: string
  ref_domain: string
  country: string
  device_type: string
  created_at: string
}
export interface UptimeCheck {
  id: string
  org_id: string | null
  company_id: string | null
  ok: boolean
  response_ms: number
  checked_at: string
}

// --- Desktop IDE monitor (dashboard surface) ------------------------------

export interface Device {
  id: string; user_id: string; org_id: string | null
  name: string; platform: string; remote_enabled: boolean; last_seen_at: string; created_at: string
  app_version?: string
  /** Project open on the desktop (migration 0017); absent or empty when unknown. */
  current_project?: string
}
export type CommandStatus = 'queued' | 'claimed' | 'running' | 'done' | 'failed' | 'expired'
export interface RemoteCommand {
  id: string; device_id: string; org_id: string | null; type: string; payload: Record<string, unknown>
  status: CommandStatus; requires_confirmation: boolean; result: Record<string, unknown>; error: string
  requested_by: string; created_at: string; claimed_at: string | null; finished_at: string | null; expires_at: string
}
export interface DeviceGrant {
  id: string; device_id: string; user_id: string; granted_by: string
  project_id: string | null; expires_at: string | null; created_at: string
}
