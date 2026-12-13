import { describe, expect, it } from 'vitest'
import {
  escalateModels,
  escalationReason,
  LOW_CONFIDENCE,
  nextTier,
  routeModels,
  type RouteInput
} from '../src/shared/routing'
import { parseVerdict } from '../src/main/orchestration/review'
import type { ModelOption } from '../src/shared/types'

/** Four models, one per cost tier, so the ladder has a rung to climb to. */
const options: ModelOption[] = [
  { provider: 'p1', providerLabel: 'Local', model: 'tiny-3b', free: true, configured: true },
  { provider: 'p1', providerLabel: 'Local', model: 'mid-8b', free: true, configured: true },
  { provider: 'p1', providerLabel: 'Hosted', model: 'big-pro', free: false, configured: true },
  { provider: 'p1', providerLabel: 'Hosted', model: 'max-ultra', free: false, configured: true }
]
const tiers = { 'p1::tiny-3b': { costTier: 'free' as const }, 'p1::mid-8b': { costTier: 'low' as const }, 'p1::big-pro': { costTier: 'medium' as const }, 'p1::max-ultra': { costTier: 'high' as const } }

const input = (extra: Partial<RouteInput> = {}): RouteInput => ({ role: 'frontend', models: options, costPreference: 'balanced', profiles: tiers, ...extra })

describe('escalation trigger', () => {
  it('escalates after two failed verifications', () => {
    expect(escalationReason(0)).toBeNull()
    expect(escalationReason(1)).toBeNull()
    expect(escalationReason(2)).toBe('two-failures')
    expect(escalationReason(3)).toBe('two-failures')
  })

  it('escalates on a low confidence review even on the first failure', () => {
    expect(escalationReason(1, LOW_CONFIDENCE - 0.1)).toBe('low-confidence')
    expect(escalationReason(0, 0.2)).toBe('low-confidence')
  })

  it('does not escalate on a confident review, a missing one, or a nonsense number', () => {
    expect(escalationReason(1, 0.9)).toBeNull()
    expect(escalationReason(1, null)).toBeNull()
    expect(escalationReason(1, Number.NaN)).toBeNull()
    // 1 is a confident pass; only below the threshold counts.
    expect(escalationReason(1, LOW_CONFIDENCE)).toBeNull()
  })
})

describe('tier ladder', () => {
  it('steps one tier up and stops at the top', () => {
    expect(nextTier('free')).toBe('low')
    expect(nextTier('low')).toBe('medium')
    expect(nextTier('medium')).toBe('high')
    expect(nextTier('high')).toBeNull()
  })

  it('moves exactly one tier, not to the strongest model', () => {
    const { chain, escalation } = escalateModels({ ...input(), from: 'tiny-3b', trigger: 'two-failures' })
    expect(escalation.from).toBe('tiny-3b')
    expect(escalation.fromTier).toBe('free')
    expect(escalation.toTier).toBe('low')
    expect(chain.map((c) => c.option.model)).toEqual(['mid-8b'])
    expect(escalation.text).toBe('Escalated from tiny-3b (free tier) to mid-8b (low tier): the task failed verification twice.')
  })

  it('never retries the model that just failed', () => {
    const { chain } = escalateModels({ ...input(), from: 'big-pro', trigger: 'two-failures' })
    expect(chain.map((c) => c.option.model)).toEqual(['max-ultra'])
  })

  it('says so when it is already at the top instead of pretending it climbed', () => {
    const { chain, escalation } = escalateModels({ ...input(), from: 'max-ultra', trigger: 'low-confidence' })
    expect(chain.map((c) => c.option.model)).not.toContain('max-ultra')
    expect(escalation.toTier).not.toBe('high')
    expect(escalation.text).toContain("No model ranked above max-ultra's high tier")
    expect(escalation.text).toContain('the last review was unsure')
  })

  it('reports honestly when no other model is available at all', () => {
    const only = options.slice(0, 1)
    const { chain, escalation } = escalateModels({ role: 'qa', models: only, costPreference: 'cheap', profiles: tiers, from: 'tiny-3b', trigger: 'two-failures' })
    expect(chain).toEqual([])
    expect(escalation.to).toBeNull()
    expect(escalation.text).toContain('No other model is available to retry tiny-3b')
  })

  it('falls back within the pool when nothing sits above the failed tier', () => {
    // Two models on the same low tier: there is no higher rung, so the retry
    // moves to the other model rather than retrying the one that just failed.
    const pair = options.slice(1, 2).concat([{ provider: 'p2', providerLabel: 'Other', model: 'mid-cheap', free: true, configured: true }])
    const profiles = { 'p1::mid-8b': { costTier: 'low' as const }, 'p2::mid-cheap': { costTier: 'low' as const } }
    const { chain, escalation } = escalateModels({ role: 'qa', models: pair, costPreference: 'balanced', profiles, from: 'mid-8b', trigger: 'two-failures' })
    expect(chain.map((c) => c.option.model)).toEqual(['mid-cheap'])
    expect(escalation.text).toContain("No model ranked above mid-8b's low tier")
    expect(escalation.text).toContain('so the retry runs on mid-cheap')
  })

  it('says no models were discovered rather than crashing', () => {
    const { chain, escalation } = escalateModels({ role: 'qa', models: [], costPreference: 'balanced', from: 'tiny-3b', trigger: 'two-failures' })
    expect(chain).toEqual([])
    expect(escalation.text).toContain('no models were discovered')
  })

  it('keeps every model in the new tier as a fallback, ranked by the owner preference', () => {
    const pair: ModelOption[] = [
      ...options,
      { provider: 'p2', providerLabel: 'Other', model: 'mid-cheap', free: true, configured: true }
    ]
    const profiles = { ...tiers, 'p2::mid-cheap': { costTier: 'low' as const, codingScore: 60 } }
    const { chain } = escalateModels({ role: 'frontend', models: pair, costPreference: 'cheap', profiles, from: 'tiny-3b', trigger: 'two-failures' })
    // Both low-tier models are offered, the failed one is not, and the order is the router's own ranking.
    expect(chain.map((c) => c.option.model).sort()).toEqual(['mid-8b', 'mid-cheap'])
    const ranked = routeModels({ role: 'frontend', models: pair, costPreference: 'cheap', profiles }).map((c) => c.option.model)
    expect(chain.map((c) => c.option.model)).toEqual(ranked.filter((m) => ['mid-8b', 'mid-cheap'].includes(m)))
  })

  it('leaves ordinary routing untouched: routeModels still ranks the whole pool', () => {
    const ranked = routeModels(input())
    expect(ranked.length).toBeGreaterThan(1)
  })
})

describe('reviewer confidence', () => {
  it('reads a numeric confidence out of the verdict', () => {
    expect(parseVerdict('{"verdict":"pass","reasoning":"ok","blockers":[],"confidence":0.35}').confidence).toBe(0.35)
  })

  it('reads a stringified confidence, and null when absent or out of range', () => {
    expect(parseVerdict('{"verdict":"fail","confidence":"0.2"}').confidence).toBe(0.2)
    expect(parseVerdict('{"verdict":"pass","reasoning":"ok"}').confidence).toBeNull()
    expect(parseVerdict('{"verdict":"pass","confidence":1.4}').confidence).toBeNull()
    expect(parseVerdict('not json at all').confidence).toBeNull()
  })
})
