import { describe, expect, it } from 'vitest'
import { createThenPoll, VIDEO_TIMING, type PollTiming, type PollState } from '../src/main/engines/mediaPoll'

const timing: PollTiming = { initialWaitMs: 1000, intervalMs: 500, maxIntervalMs: 4000, timeoutMs: 10_000 }

/** A fake clock: sleeping advances time instantly, so nothing really waits. */
function clock() {
  let t = 0
  const sleeps: number[] = []
  return {
    io: { sleep: async (ms: number) => { sleeps.push(ms); t += ms }, now: () => t },
    sleeps,
    advance: (ms: number) => { t += ms }
  }
}

interface Job { state: PollState; reason?: string }

/** A provider that reports the given states in order, then repeats the last. */
function scripted(states: Job[]) {
  const polls: string[] = []
  let i = 0
  return {
    polls,
    spec: {
      submit: async () => ({ id: 'job-1' }),
      poll: async (id: string) => { polls.push(id); return states[Math.min(i++, states.length - 1)] },
      state: (j: Job) => j.state,
      failure: (j: Job) => j.reason ?? null,
      timing
    }
  }
}

describe('createThenPoll', () => {
  it('waits, polls until done and returns the finished job', async () => {
    const c = clock()
    const s = scripted([{ state: 'pending' }, { state: 'pending' }, { state: 'done' }])
    const result = await createThenPoll(s.spec, c.io)
    expect(result.ok).toBe(true)
    expect(result.id).toBe('job-1')
    expect(result.polls).toBe(3)
    // First wait is the provider's own advice, then backoff starts at the interval.
    expect(c.sleeps).toEqual([1000, 500, 1000])
  })

  it('backs off up to the cap instead of hammering the provider', async () => {
    const c = clock()
    const s = scripted([{ state: 'pending' }, { state: 'pending' }, { state: 'pending' }, { state: 'pending' }, { state: 'done' }])
    await createThenPoll({ ...s.spec, timing: { ...timing, maxIntervalMs: 1200 } }, c.io)
    expect(c.sleeps).toEqual([1000, 500, 1000, 1200, 1200])
  })

  it('reports a provider failure with its own words and keeps the job id', async () => {
    const s = scripted([{ state: 'failed', reason: 'content_moderated (content_moderated)' }])
    const result = await createThenPoll(s.spec, clock().io)
    expect(result.ok).toBe(false)
    expect(result.id).toBe('job-1')
    expect(result.error).toContain('content_moderated')
    expect(result.polls).toBe(1)
  })

  it('says the provider did not say why rather than printing an empty reason', async () => {
    const s = scripted([{ state: 'failed' }])
    const result = await createThenPoll(s.spec, clock().io)
    expect(result.error).toContain('did not say why')
  })

  it('times out and cancels the job instead of waiting forever', async () => {
    const c = clock()
    const cancelled: string[] = []
    const s = scripted([{ state: 'pending' }])
    const result = await createThenPoll({ ...s.spec, cancel: async (id) => { cancelled.push(id) } }, c.io)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('within 10s')
    expect(cancelled).toEqual(['job-1'])
    // The deadline is honoured: it never slept past the timeout.
    expect(c.io.now()).toBeLessThanOrEqual(timing.timeoutMs + timing.maxIntervalMs)
  })

  it('a failed cancel does not hide the real reason', async () => {
    const s = scripted([{ state: 'pending' }])
    const result = await createThenPoll({ ...s.spec, cancel: async () => { throw new Error('provider is down') } }, clock().io)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('within 10s')
  })

  it('reports a submit failure without polling', async () => {
    const s = scripted([{ state: 'done' }])
    const result = await createThenPoll({ ...s.spec, submit: async () => { throw new Error('Luma rejected the API key (HTTP 401)') } }, clock().io)
    expect(result.ok).toBe(false)
    expect(result.id).toBeNull()
    expect(result.polls).toBe(0)
    expect(result.error).toContain('HTTP 401')
    expect(s.polls).toEqual([])
  })

  it('survives one unreadable status and still finishes', async () => {
    const c = clock()
    let calls = 0
    const result = await createThenPoll({
      submit: async () => ({ id: 'job-2' }),
      poll: async () => {
        calls += 1
        if (calls === 1) throw new Error('network blip')
        return { state: 'done' as PollState }
      },
      state: (j: { state: PollState }) => j.state,
      timing
    }, c.io)
    expect(result.ok).toBe(true)
    expect(result.polls).toBe(1)
  })

  it('stops when the status stays unreadable past the deadline', async () => {
    const cancelled: string[] = []
    const result = await createThenPoll({
      submit: async () => ({ id: 'job-3' }),
      poll: async () => { throw new Error('gateway timeout') },
      state: () => 'pending' as PollState,
      cancel: async (id) => { cancelled.push(id) },
      timing
    }, clock().io)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('gateway timeout')
    expect(cancelled).toEqual(['job-3'])
  })

  it('carries a real timing for video: 30s first wait, 10 minute deadline', () => {
    expect(VIDEO_TIMING.initialWaitMs).toBe(30_000)
    expect(VIDEO_TIMING.timeoutMs).toBe(600_000)
  })
})
