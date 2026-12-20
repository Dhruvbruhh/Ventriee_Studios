import { describe, expect, it } from 'vitest'
import { classifyFailure, finishedFileBlocks, handoff } from '../src/shared/failover'

describe('classifyFailure', () => {
  it.each([
    ['HTTP 429: Rate limit reached for requests', 'rate_limit'],
    ['429 You exceeded your current quota per minute, rate limit', 'rate_limit'],
    ['insufficient_quota: You exceeded your current quota, check your plan and billing', 'quota'],
    ['402 Payment Required', 'quota'],
    ["This model's maximum context length is 8192 tokens", 'context'],
    ['401 Unauthorized: invalid api key', 'auth'],
    ['model "gpt-9" does not exist', 'model_missing'],
    ['503 Service Unavailable', 'outage'],
    ['fetch failed', 'outage'],
    ['session stalled: went silent for 60s', 'timeout'],
    ['something odd', 'unknown'],
    [undefined, 'unknown']
  ])('%s -> %s', (error, kind) => {
    expect(classifyFailure(error).kind).toBe(kind)
  })
})

describe('handoff', () => {
  const partial = `Plan first.
=== FILE: src/a.ts ===
export const a = 1
=== END FILE ===
=== FILE: src/b.ts ===
export const b =`

  it('keeps only complete file blocks', () => {
    const done = finishedFileBlocks(partial)
    expect(done.map((d) => d.path)).toEqual(['src/a.ts'])
  })

  it('tells the next model what is done and why the last one stopped', () => {
    const h = handoff('BASE', { model: 'm1', error: '429 rate limit', partial })
    expect(h.failure.kind).toBe('rate_limit')
    expect(h.prompt.startsWith('BASE')).toBe(true)
    expect(h.prompt).toContain('m1')
    expect(h.prompt).toContain('src/a.ts')
    expect(h.carry).toContain('export const a = 1')
    expect(h.carry).not.toContain('src/b.ts')
  })

  it('asks for the whole task when nothing finished', () => {
    const h = handoff('BASE', { model: 'm1', error: 'boom', partial: '' })
    expect(h.carry).toBe('')
    expect(h.prompt).toContain('do the whole task')
  })
})
