import { expect, test } from 'vitest'
import { commandStatusLabel, currentProjectLabel, isOnline, isRunActive, isRunFailed, runnerName } from './devices'

test('online/offline from last_seen_at', () => {
  const now = new Date('2026-12-15T00:00:00Z')
  expect(isOnline('2026-12-15T00:00:30Z', now)).toBe(true)
  expect(isOnline('2026-12-15T00:00:00Z', now)).toBe(true) // exactly TTL
  expect(isOnline('2026-12-14T23:50:00Z', now)).toBe(false)
  expect(isOnline(null, now)).toBe(false)
})

test('command status labels', () => {
  expect(commandStatusLabel('queued')).toBe('Queued')
  expect(commandStatusLabel('failed')).toBe('Failed')
  expect(commandStatusLabel('mystery')).toBe('mystery')
})

test('run activity detection', () => {
  expect(isRunActive('running')).toBe(true)
  expect(isRunActive('queued')).toBe(true)
  expect(isRunActive('done')).toBe(false)
  expect(isRunFailed('failed')).toBe(true)
  expect(isRunFailed('running')).toBe(false)
})

test('optional current project and run device fall back to a dash', () => {
  expect(currentProjectLabel({ current_project: 'Donayan site' })).toBe('Donayan site')
  expect(currentProjectLabel({ current_project: '  ' })).toBe('—')
  expect(currentProjectLabel({})).toBe('—')

  const devices = [{ id: 'd1', name: 'Laptop A' }]
  expect(runnerName(devices, 'd1')).toBe('Laptop A')
  expect(runnerName(devices, null)).toBe('—')
  expect(runnerName(devices, 'gone')).toBe('—')
})
