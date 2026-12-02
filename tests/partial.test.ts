import { describe, expect, it } from 'vitest'
import { PARTIAL_INTERVAL_MS, emptyPartialState, isCurrentTurn, shouldFirePartial } from '../src/renderer/src/voice/partial'

describe('live partial tick gating', () => {
  it('never fires when no local stt server is configured', () => {
    const s = emptyPartialState()
    expect(shouldFirePartial(s, 1000, false, true)).toBe(false)
  })

  it('fires only while a turn is being heard', () => {
    const s = emptyPartialState()
    expect(shouldFirePartial(s, 2000, true, false)).toBe(false)
    expect(shouldFirePartial(s, 2000, true, true)).toBe(true)
  })

  it('skips a tick while a previous partial is still pending', () => {
    const s = { ...emptyPartialState(), pending: true }
    expect(shouldFirePartial(s, 10_000, true, true)).toBe(false)
  })

  it('waits out the interval between partials', () => {
    const s = { ...emptyPartialState(), lastAt: 5000 }
    expect(shouldFirePartial(s, 5000 + PARTIAL_INTERVAL_MS - 1, true, true)).toBe(false)
    expect(shouldFirePartial(s, 5000 + PARTIAL_INTERVAL_MS, true, true)).toBe(true)
  })
})

describe('stale partial dropping', () => {
  it('applies a result only to the turn it belongs to', () => {
    const s = { ...emptyPartialState(), pending: true, turnStart: 42 }
    expect(isCurrentTurn(s, 42)).toBe(true)
    expect(isCurrentTurn(s, 43)).toBe(false)
  })

  it('drops a result once the turn has ended', () => {
    const s = { ...emptyPartialState(), pending: true, turnStart: 42 }
    s.turnStart = 0 // turn ended: the listener resets to empty
    expect(isCurrentTurn(s, 42)).toBe(false)
  })

  it('never applies a result when no partial was requested', () => {
    expect(isCurrentTurn(emptyPartialState(), 42)).toBe(false)
  })
})
