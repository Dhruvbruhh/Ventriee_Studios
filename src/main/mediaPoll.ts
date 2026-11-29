/**
 * The create-then-poll half of a media provider: submit one job, wait for it,
 * download the result. Video and 3D providers work this way, images do not.
 *
 * Pure sequencing. Every network call is injected, so timeout, failure and
 * cancel are testable without a provider, a key or a real wait.
 */

export type PollState = 'pending' | 'done' | 'failed'

export interface PollTiming {
  /** Wait before the first poll: a video job is never ready immediately. */
  initialWaitMs: number
  /** First gap between polls; doubles up to `maxIntervalMs`. */
  intervalMs: number
  maxIntervalMs: number
  /** Hard deadline from submit. A job past it is cancelled, never left running. */
  timeoutMs: number
}

/** Luma's own advice: wait 30s, poll every 5s, give up after 10 minutes. */
export const VIDEO_TIMING: PollTiming = { initialWaitMs: 30_000, intervalMs: 5_000, maxIntervalMs: 30_000, timeoutMs: 600_000 }

/** A 3D model is slower than a clip and has two passes, so each pass gets longer. */
export const MODEL_TIMING: PollTiming = { initialWaitMs: 15_000, intervalMs: 5_000, maxIntervalMs: 20_000, timeoutMs: 480_000 }

export interface JobHandle {
  id: string
}

export interface CreatePollSpec<T> {
  submit: () => Promise<JobHandle>
  poll: (id: string) => Promise<T>
  /** Where the job is now, from the provider's own payload. */
  state: (job: T) => PollState
  /** Why it failed, in the provider's words; null when it did not. */
  failure?: (job: T) => string | null
  /** Best-effort: stop a job we are no longer waiting for, so it is not billed further. */
  cancel?: (id: string) => Promise<void>
  timing: PollTiming
}

export interface Polled<T> {
  ok: boolean
  /** The provider's job id, kept even on failure so the owner can look it up. */
  id: string | null
  /** The last payload seen; null when submit itself failed. */
  job: T | null
  /** How many status reads it took. */
  polls: number
  elapsedMs: number
  error?: string
}

/**
 * Submit, wait, poll with backoff until done, failed or out of time. Never
 * throws: a submit failure, a poll failure, a provider failure and a timeout are
 * all results. A timeout cancels the job first, so a stalled job is not left
 * spending.
 */
export async function createThenPoll<T>(
  spec: CreatePollSpec<T>,
  io: { sleep: (ms: number) => Promise<void>; now: () => number }
): Promise<Polled<T>> {
  const started = io.now()
  let handle: JobHandle
  try {
    handle = await spec.submit()
  } catch (error) {
    return { ok: false, id: null, job: null, polls: 0, elapsedMs: io.now() - started, error: (error as Error).message }
  }

  const stop = async (reason: string, job: T | null, polls: number): Promise<Polled<T>> => {
    let error = reason
    if (spec.cancel) {
      // A cancel that fails must not hide the real reason the job stopped.
      try { await spec.cancel(handle.id) } catch { /* the provider already dropped it */ }
    }
    return { ok: false, id: handle.id, job, polls, elapsedMs: io.now() - started, error }
  }

  let wait = spec.timing.intervalMs
  let polls = 0
  let last: T | null = null
  await io.sleep(spec.timing.initialWaitMs)
  for (;;) {
    if (io.now() - started > spec.timing.timeoutMs) {
      return stop(`The provider did not finish within ${Math.round(spec.timing.timeoutMs / 1000)}s, so the job was cancelled.`, last, polls)
    }
    let job: T
    try {
      job = await spec.poll(handle.id)
    } catch (error) {
      // One unreadable status is not a dead job; only the deadline ends the wait.
      const message = (error as Error).message
      if (io.now() - started + wait > spec.timing.timeoutMs) {
        return stop(`Status could not be read (${message}) and the deadline passed, so the job was cancelled.`, last, polls)
      }
      await io.sleep(wait)
      wait = Math.min(wait * 2, spec.timing.maxIntervalMs)
      continue
    }
    last = job
    polls += 1
    const state = spec.state(job)
    if (state === 'done') {
      return { ok: true, id: handle.id, job, polls, elapsedMs: io.now() - started }
    }
    if (state === 'failed') {
      const why = spec.failure?.(job) || 'the provider did not say why'
      return { ok: false, id: handle.id, job, polls, elapsedMs: io.now() - started, error: `The provider could not produce it: ${why}` }
    }
    await io.sleep(wait)
    wait = Math.min(wait * 2, spec.timing.maxIntervalMs)
  }
}

/** The real clock, for production. Tests pass a fake so nothing waits. */
export const realClock = { sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), now: () => Date.now() }
