import { expect, test } from 'vitest'
import { commandStatusLabel, isOnline, isRunActive, isRunFailed } from './devices'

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
