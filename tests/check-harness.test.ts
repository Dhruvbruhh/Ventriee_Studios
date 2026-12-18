import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs helper for the live check scripts, no types
import { ended, timed } from '../scripts/lib/app.mjs'

describe('live check harness', () => {
  it('timed rejects a call that never answers', async () => {
    await expect(timed(new Promise(() => {}), 20, 'snapshot')).rejects.toThrow('snapshot gave no answer')
    await expect(timed(Promise.resolve(7), 1000, 'x')).resolves.toBe(7)
  })

  it('ended stops on done, failed or stopped jobs, not paused or running ones', () => {
    const snap = (status: string) => ({ jobs: [{ status }], tasks: [], running: false })
    expect(ended(snap('done'))).toBe(true)
    expect(ended(snap('failed'))).toBe(true)
    expect(ended(snap('stopped'))).toBe(true)
    expect(ended(snap('paused'))).toBe(false)
    expect(ended(snap('running'))).toBe(false)
    expect(ended({ jobs: [], tasks: [], running: false })).toBe(false)
  })
})
