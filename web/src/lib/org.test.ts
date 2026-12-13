import { expect, test } from 'vitest'
import { canStartOrganization, hasNoOrganization, orgErrorText, orgNameProblem, pickWorkspace } from './org'
import type { Workspace } from './types'

const personal: Workspace = { orgId: null, name: 'Personal', role: 'owner' }
const owned: Workspace = { orgId: 'o1', name: 'Mine', role: 'owner' }
const employed: Workspace = { orgId: 'o2', name: 'Theirs', role: 'employee' }

test('only someone without any organization is asked to create one', () => {
  expect(hasNoOrganization([personal])).toBe(true)
  expect(hasNoOrganization([personal, owned])).toBe(false)
  expect(hasNoOrganization([personal, employed])).toBe(false)
})

test('invited employees get no "new organization" button', () => {
  expect(canStartOrganization([personal])).toBe(true)
  expect(canStartOrganization([personal, owned, employed])).toBe(true)
  expect(canStartOrganization([personal, employed])).toBe(false)
})

test('opens the workspace used last time, else the first organization', () => {
  const all = [personal, owned, employed]
  expect(pickWorkspace(all, undefined, 'o2')).toBe('o2')
  expect(pickWorkspace(all, undefined, null)).toBe('o1')
  expect(pickWorkspace(all, undefined, '')).toBeNull()
  expect(pickWorkspace(all, undefined, 'left-this-one')).toBe('o1')
  expect(pickWorkspace([personal], undefined, 'o1')).toBeNull()
  // A refresh never switches what is on screen.
  expect(pickWorkspace(all, null, 'o2')).toBeNull()
  expect(pickWorkspace(all, 'o2', 'o1')).toBe('o2')
})

test('organization name rules', () => {
  expect(orgNameProblem('  ')).toMatch(/name/)
  expect(orgNameProblem('x'.repeat(81))).toMatch(/80/)
  expect(orgNameProblem(' Ventriee ')).toBeNull()
})

test('errors are in plain words', () => {
  expect(orgErrorText(new Error('TypeError: Failed to fetch'))).toMatch(/offline/)
  expect(orgErrorText(new Error('new row violates row-level security policy'))).toMatch(/sign in again/)
  expect(orgErrorText(new Error('boom'))).toContain('boom')
  expect(orgErrorText(null)).toMatch(/Try again/)
})
