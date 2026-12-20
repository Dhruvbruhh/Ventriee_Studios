import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { entitlementsFor } from '../src/shared/edition'

const rls = readFileSync('supabase/migrations/0001_multitenant_foundation.sql', 'utf8')

/** The role array a policy's has_org_role check uses, read from the migration itself. */
function rolesIn(policy: string): string[] {
  const start = rls.indexOf(`create policy ${policy} `)
  const body = rls.slice(start, rls.indexOf('create policy', start + 10))
  const m = body.match(/has_org_role\([^,]+,\s*array\[([^\]]+)\]/)
  return m ? m[1].split(',').map((s) => s.trim().replace(/'/g, '')) : []
}

describe('entitlementsFor', () => {
  it('is Basic in the personal workspace and for an unknown role', () => {
    expect(entitlementsFor(null).edition).toBe('basic')
    expect(entitlementsFor({ role: 'superuser', orgName: 'X' }).edition).toBe('basic')
    expect(entitlementsFor(null).can.manageProjects).toBe(true)
  })

  it('matches the RLS policies role by role', () => {
    const checks: Array<[keyof ReturnType<typeof entitlementsFor>['can'], string]> = [
      ['manageOrganization', 'organizations_update'],
      ['manageMembers', 'memberships_write'],
      ['manageProjects', 'projects_update'],
      ['deleteProjects', 'projects_delete'],
      ['readOrgAudit', 'audit_log_select']
    ]
    for (const [cap, policy] of checks) {
      const allowed = rolesIn(policy)
      expect(allowed.length, policy).toBeGreaterThan(0)
      for (const role of ['owner', 'admin', 'project_manager', 'employee']) {
        expect(entitlementsFor({ role, orgName: 'Ventriee' }).can[cap], `${role} ${cap}`).toBe(allowed.includes(role))
      }
    }
  })

  it('limits employees to their assigned tasks and only the owner grants ownership', () => {
    const emp = entitlementsFor({ role: 'employee', orgName: 'Ventriee' })
    expect(emp.edition).toBe('agency')
    expect(emp.can.assignedTasksOnly).toBe(true)
    expect(entitlementsFor({ role: 'admin', orgName: 'Ventriee' }).can.grantOwner).toBe(false)
    expect(entitlementsFor({ role: 'owner', orgName: 'Ventriee' }).can.grantOwner).toBe(true)
  })
})
