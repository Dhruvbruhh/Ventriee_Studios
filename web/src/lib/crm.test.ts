import { expect, test } from 'vitest'
import { derivePipelineStats, followUpsDue, isDealOpen } from './crm'
import type { Deal, Lead } from './types'

const deal = (patch: Partial<Deal>, id = ''): Deal => ({
  id, org_id: null, owner_id: '', company_id: null, lead_id: null,
  title: '', stage: 'new', value: 0, notes: '', closed_at: null, created_at: '2026-01-01T00:00:00Z', ...patch,
})

test('pipeline value sums open stages only', () => {
  const deals = [
    deal({ stage: 'new', value: 100 }),
    deal({ stage: 'proposal', value: 250 }),
    deal({ stage: 'won', value: 500, closed_at: '2026-12-01T00:00:00Z' }),
    deal({ stage: 'lost', value: 900, closed_at: '2026-12-02T00:00:00Z' }),
  ]
  const s = derivePipelineStats(deals, new Date('2026-12-15T00:00:00Z'))
  expect(s.pipelineValue).toBe(350)
  expect(s.openDeals).toBe(2)
  expect(s.wonThisMonth).toBe(1)
  expect(s.wonValueThisMonth).toBe(500)
})

test('won deals from a previous month are not counted this month', () => {
  const deals = [deal({ stage: 'won', value: 100, closed_at: '2026-10-05T00:00:00Z' })]
  const s = derivePipelineStats(deals, new Date('2026-12-15T00:00:00Z'))
  expect(s.wonThisMonth).toBe(0)
  expect(s.wonValueThisMonth).toBe(0)
})

test('deals without a closed date never count as won this month', () => {
  const deals = [deal({ stage: 'won', value: 100, closed_at: null })]
  const s = derivePipelineStats(deals, new Date('2026-12-15T00:00:00Z'))
  expect(s.wonThisMonth).toBe(0)
})

test('stage helpers', () => {
  expect(isDealOpen('new')).toBe(true)
  expect(isDealOpen('proposal')).toBe(true)
  expect(isDealOpen('won')).toBe(false)
  expect(isDealOpen('lost')).toBe(false)
})

test('follow-ups due', () => {
  const lead = (next: string | null): Lead => ({
    id: '', org_id: null, owner_id: '', company_id: null, source: '', status: 'new',
    value: 0, notes: '', next_follow_up: next, created_at: '',
  })
  const now = new Date('2026-12-15T00:00:00Z')
  expect(followUpsDue([lead('2026-12-10T00:00:00Z'), lead('2026-12-20T00:00:00Z'), lead(null)], now)).toBe(1)
  expect(followUpsDue([], now)).toBe(0)
})
