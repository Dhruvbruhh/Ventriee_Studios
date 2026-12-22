/**
 * Editions, as the product sees them:
 * - Basic: the Personal workspace. Full studio with the user's own keys and projects.
 * - Agency: an organization workspace. Shared company projects, tasks, devices and audit
 *   trail, with what you may do set by your role.
 *
 * This is a display of what the server allows, not a lock. The app is open source, so a
 * client check can be removed by anyone; Supabase RLS (supabase/migrations/0001) enforces
 * every rule below. Keep the two in step: tests/edition.test.ts names each policy.
 */

export type OrgRole = 'owner' | 'admin' | 'project_manager' | 'employee'

export interface Entitlements {
  edition: 'basic' | 'agency'
  /** Server-reported role in the active organization; null in Basic. */
  role: OrgRole | null
  orgName: string | null
  can: {
    /** organizations_update, memberships_write */
    manageOrganization: boolean
    manageMembers: boolean
    /** Only the owner may grant the owner role. */
    grantOwner: boolean
    /** projects_insert / projects_update / tasks_* / task_assignments_write */
    manageProjects: boolean
    /** projects_delete */
    deleteProjects: boolean
    /** audit_log_select for the org trail; devices_select for org devices */
    readOrgAudit: boolean
    /** An employee updates only tasks assigned to them. */
    assignedTasksOnly: boolean
  }
}

const ROLE_LABEL: Record<OrgRole, string> = { owner: 'Owner', admin: 'Admin', project_manager: 'Project manager', employee: 'Employee' }

export const roleLabel = (role: OrgRole | null) => (role ? ROLE_LABEL[role] : '')

export function entitlementsFor(active: { role: string | null; orgName: string | null } | null): Entitlements {
  const role = active && active.role && active.role in ROLE_LABEL ? (active.role as OrgRole) : null
  if (!role) {
    // Personal workspace, or an org that reports no membership for this user: Basic.
    return {
      edition: 'basic', role: null, orgName: null,
      can: { manageOrganization: false, manageMembers: false, grantOwner: false, manageProjects: true, deleteProjects: true, readOrgAudit: false, assignedTasksOnly: false }
    }
  }
  const any = (...roles: OrgRole[]) => roles.includes(role)
  return {
    edition: 'agency',
    role,
    orgName: active?.orgName ?? null,
    can: {
      manageOrganization: any('owner', 'admin'),
      manageMembers: any('owner', 'admin'),
      grantOwner: any('owner'),
      manageProjects: any('owner', 'admin', 'project_manager'),
      deleteProjects: any('owner', 'admin'),
      readOrgAudit: any('owner', 'admin'),
      assignedTasksOnly: role === 'employee'
    }
  }
}
