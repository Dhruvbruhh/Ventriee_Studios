# User Roles and Permissions

## Desktop
Whoever is signed in is the owner and can do everything. Two accounts on the same Windows user share the same local
projects.

## Cloud organizations
Enforced by row-level security in `supabase/migrations/`, never only by the screens.

| Role | Can |
|---|---|
| owner | Everything, including deleting the organization. Ownership cannot be moved through the API |
| admin | Manage members, projects and settings. Cannot make, demote or remove an owner |
| project_manager | Create and manage projects and tasks, assign work |
| employee | Read the organization's projects and tasks, update tasks assigned to them |

A personal project (`org_id` empty) belongs to one user only.

## Agents
| Kind | Can |
|---|---|
| Builder | Write files in its own copy of the project |
| Researcher or reviewer | Read only |
| Any agent | Never deploy without approval, and never spend beyond the owner's limits |

**Not checked:** a test with two real signed-in accounts, one owner and one employee. The rules are tested on an embedded
database (`tests/migrations.test.ts`).
