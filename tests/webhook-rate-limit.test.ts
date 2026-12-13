import { describe, expect, it } from 'vitest'
import { createRateLimiter } from '../src/main/cloud/webhookRateLimit'

describe('webhook rate limiter', () => {
  it('allows up to the limit within the window', () => {
    const limiter = createRateLimiter(3, 60_000)
    expect(limiter.allow('1.2.3.4', 1000)).toBe(true)
    expect(limiter.allow('1.2.3.4', 2000)).toBe(true)
    expect(limiter.allow('1.2.3.4', 3000)).toBe(true)
    expect(limiter.allow('1.2.3.4', 4000)).toBe(false)
  })

  it('tracks addresses independently', () => {
    const limiter = createRateLimiter(1, 60_000)
    expect(limiter.allow('a', 1000)).toBe(true)
    expect(limiter.allow('a', 2000)).toBe(false)
    expect(limiter.allow('b', 2000)).toBe(true)
  })

  it('prunes old entries so slots free up after the window', () => {
    const limiter = createRateLimiter(1, 60_000)
    expect(limiter.allow('a', 1000)).toBe(true)
    expect(limiter.allow('a', 2000)).toBe(false)
    // After the window (60s later) the old hit is pruned and the slot opens.
    expect(limiter.allow('a', 70_000)).toBe(true)
  })

  it('recovers after the window elapses', () => {
    const limiter = createRateLimiter(2, 60_000)
    expect(limiter.allow('a', 1000)).toBe(true)
    expect(limiter.allow('a', 2000)).toBe(true)
    expect(limiter.allow('a', 3000)).toBe(false)
    // Both hits are outside the new window, so the pair is pruned and a slot opens.
    expect(limiter.allow('a', 70_000)).toBe(true)
  })
})
