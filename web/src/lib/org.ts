import type { Workspace } from './types'

export const ORG_NAME_MAX = 80

/** Plain-words problem with an organization name, or null when it is fine. */
export function orgNameProblem(name: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Give the organization a name.'
  if (trimmed.length > ORG_NAME_MAX) return `Keep the name under ${ORG_NAME_MAX} characters.`
  return null
}

/** True when the person only has their Personal workspace. */
export function hasNoOrganization(workspaces: Workspace[]): boolean {
  return workspaces.every((w) => w.orgId === null)
}

/**
 * Which workspace to open: the current one, else the one used last time, else
 * the first organization. `last` is '' when Personal was chosen on purpose.
 */
export function pickWorkspace(workspaces: Workspace[], current: string | null | undefined, last: string | null): string | null {
  const has = (id: string | null) => workspaces.some((w) => w.orgId === id)
  if (current !== undefined && has(current)) return current
  if (last === '') return null
  if (last && has(last)) return last
  return workspaces.find((w) => w.orgId !== null)?.orgId ?? null
}

/** Invited employees work inside someone else's organization, so they get no button. */
export function canStartOrganization(workspaces: Workspace[]): boolean {
  return hasNoOrganization(workspaces) || workspaces.some((w) => w.orgId !== null && w.role === 'owner')
}

/** Turn a server or network error into something a person can act on. */
export function orgErrorText(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  if (/failed to fetch|network/i.test(message)) return 'You seem to be offline. Check your connection and try again.'
  if (/row-level security|jwt|not signed in/i.test(message)) return 'Your sign-in has expired. Sign out, sign in again and retry.'
  return message ? `Could not create the organization: ${message}` : 'Could not create the organization. Try again.'
}
