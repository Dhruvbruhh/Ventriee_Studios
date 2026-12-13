import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { mediaWriter, runMediaJob, type MediaDeps } from '../src/main/engines/media'
import { checkMediaJob, type MediaJobRequest } from '../src/shared/media'

const root = mkdtempSync(join(tmpdir(), 'ventriee-runway-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const VIDEO: MediaJobRequest = {
  path: 'public/media/hero.mp4',
  modality: 'video',
  width: 1280,
  height: 720,
  durationSec: 5,
  aspectRatio: '16:9',
  prompt: 'A slow aerial approach to a stone hotel entrance at dawn',
  style: 'Warm, cinematic'
}

const MP4 = Buffer.from('00000018667479706d703432', 'hex')

interface Call { url: string; method: string; body: unknown; headers: Record<string, string> }

/**
 * A fake Runway transport: submit returns a task id, each poll moves one state
 * forward, and the output URL serves the mp4. Records every call and header.
 */
function runway(
  states: Array<'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED'>,
  over: { credits?: number | null; failure?: string; failureCode?: string } = {}
) {
  const calls: Call[] = []
  let polls = 0
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const headers = (init.headers ?? {}) as Record<string, string>
    calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : null, headers })
    if (url.endsWith('/v1/text_to_video') && method === 'POST') {
      return new Response(JSON.stringify({ id: 'task-1' }), { status: 200 })
    }
    if (url.includes('/v1/tasks/task-1') && method === 'DELETE') return new Response('{}', { status: 200 })
    if (url.includes('/v1/tasks/task-1')) {
      const status = states[Math.min(polls++, states.length - 1)]
      return new Response(JSON.stringify({
        id: 'task-1',
        status,
        failure: status === 'FAILED' ? over.failure ?? 'The output was flagged' : null,
        failureCode: status === 'FAILED' ? over.failureCode ?? null : null,
        output: status === 'SUCCEEDED' ? ['https://storage.example.com/runway-out.mp4'] : [],
        cost: over.credits === undefined ? { credits: 60 } : over.credits === null ? null : { credits: over.credits }
      }), { status: 200 })
    }
    if (url.startsWith('https://storage.example.com/')) return new Response(MP4, { status: 200 })
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

function deps(fetchImpl: typeof fetch, over: Partial<MediaDeps> = {}): MediaDeps {
  return {
    // Luma is not configured, so the registry falls through to Runway.
    key: (name) => (name === 'RUNWAY_API_KEY' ? 'runway-test-key' : null),
    fetchImpl,
    write: mediaWriter,
    clock: { sleep: async () => {}, now: () => 0 },
    ...over
  }
}

describe('Runway video adapter', () => {
  it('submits one gen4.5 task, polls it, then downloads the mp4 into the project', async () => {
    const r = runway(['PENDING', 'RUNNING', 'SUCCEEDED'])
    const result = await runMediaJob(root, VIDEO, deps(r.fetchImpl))
    expect(result.ok).toBe(true)
    expect(result.adapter).toBe('runway-video')
    expect(result.path).toBe('public/media/hero.mp4')
    expect(readFileSync(join(root, 'public/media/hero.mp4'))).toEqual(MP4)

    const submit = r.calls.find((c) => c.method === 'POST')!
    expect(submit.url).toBe('https://api.dev.runwayml.com/v1/text_to_video')
    expect(submit.headers.authorization).toBe('Bearer runway-test-key')
    // Every Runway endpoint requires the version header; without it the API answers 400.
    expect(submit.headers['X-Runway-Version']).toBe('2024-11-06')
    expect(submit.body).toMatchObject({ model: 'gen4.5', ratio: '1280:720', duration: 5 })
    expect(String((submit.body as { promptText: string }).promptText)).toContain('Visual direction: Warm, cinematic')
  })

  it('asks for the portrait pixel ratio when the job is 9:16', async () => {
    const r = runway(['SUCCEEDED'])
    const result = await runMediaJob(root, { ...VIDEO, width: 720, height: 1280, aspectRatio: '9:16' }, deps(r.fetchImpl))
    expect(result.ok).toBe(true)
    expect((r.calls.find((c) => c.method === 'POST')!.body as { ratio: string }).ratio).toBe('720:1280')
  })

  it('downloads the output url without the key', async () => {
    const r = runway(['SUCCEEDED'])
    await runMediaJob(root, VIDEO, deps(r.fetchImpl))
    expect(r.calls.find((c) => c.url.startsWith('https://storage.example.com/'))!.headers).toEqual({})
  })

  it('records the credits the provider charged, or nothing when it did not say', async () => {
    const said = await runMediaJob(root, VIDEO, deps(runway(['SUCCEEDED'], { credits: 60 }).fetchImpl))
    expect(said.cost).toBe('60 Runway credits')
    const silent = await runMediaJob(root, VIDEO, deps(runway(['SUCCEEDED'], { credits: null }).fetchImpl))
    expect(silent.cost).toBeNull()
  })

  it('reports a failed task with the provider code, writing no file', async () => {
    const result = await runMediaJob(root, { ...VIDEO, path: 'public/media/bad.mp4' }, deps(runway(['FAILED'], { failure: 'Output rejected by the safety filter', failureCode: 'SAFETY.INPUT.TEXT' }).fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('Output rejected by the safety filter')
    expect(result.error).toContain('SAFETY.INPUT.TEXT')
    expect(result.path).toBeNull()
    expect(existsSync(join(root, 'public/media/bad.mp4'))).toBe(false)
  })

  it('cancels the task when it does not finish inside the deadline', async () => {
    const calls: Call[] = []
    const fetchImpl = (async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      calls.push({ url, method, body: null, headers: (init.headers ?? {}) as Record<string, string> })
      if (method === 'POST') return new Response(JSON.stringify({ id: 'task-1' }), { status: 200 })
      if (method === 'DELETE') return new Response('{}', { status: 200 })
      return new Response(JSON.stringify({ id: 'task-1', status: 'RUNNING' }), { status: 200 })
    }) as unknown as typeof fetch
    let now = 0
    const result = await runMediaJob(root, VIDEO, deps(fetchImpl, { clock: { sleep: async () => { now += 400_000 }, now: () => now } }))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('did not finish within 600s')
    // Runway refunds a cancelled task, so this is a real cancel, not a shrug.
    expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('/v1/tasks/task-1'))).toBe(true)
  })

  it('refuses a duration outside 2-10s before any request', async () => {
    const r = runway(['SUCCEEDED'])
    const result = await runMediaJob(root, { ...VIDEO, durationSec: 20 }, deps(r.fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.check.tried.find((t) => t.adapter === 'runway-video')?.reason).toBe('needs 2-10s of footage')
    expect(r.calls).toEqual([])
  })

  it('refuses a half-second duration rather than silently rounding it', async () => {
    const r = runway(['SUCCEEDED'])
    const result = await runMediaJob(root, { ...VIDEO, durationSec: 4.5 }, deps(r.fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.check.tried.find((t) => t.adapter === 'runway-video')?.reason).toContain('whole number of seconds')
    expect(r.calls).toEqual([])
  })

  it('refuses a ratio gen4.5 does not make, and names what it offers', async () => {
    const r = runway(['SUCCEEDED'])
    const result = await runMediaJob(root, { ...VIDEO, width: 1024, height: 1024, aspectRatio: '1:1' }, deps(r.fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.check.tried.find((t) => t.adapter === 'runway-video')?.reason).toContain('does not do 1:1')
    expect(r.calls).toEqual([])
  })

  it('names the key variable when no video key is configured', async () => {
    const r = runway(['SUCCEEDED'])
    const result = await runMediaJob(root, VIDEO, deps(r.fetchImpl, { key: () => null }))
    expect(result.ok).toBe(false)
    expect(result.check.needsKey).toEqual(expect.arrayContaining(['LUMA_AGENTS_API_KEY', 'RUNWAY_API_KEY']))
    expect(r.calls).toEqual([])
  })

  it('a rejected key says which variable to check and does not retry', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ error: 'invalid api key' }), { status: 401 })) as unknown as typeof fetch
    const result = await runMediaJob(root, VIDEO, deps(fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('HTTP 401')
    expect(result.error).toContain('RUNWAY_API_KEY')
  })

  it('reports a succeeded task with no output url instead of claiming a video', async () => {
    const fetchImpl = (async (url: string) => {
      if (url.endsWith('/v1/text_to_video')) return new Response(JSON.stringify({ id: 'task-1' }), { status: 200 })
      return new Response(JSON.stringify({ id: 'task-1', status: 'SUCCEEDED', output: [] }), { status: 200 })
    }) as unknown as typeof fetch
    const result = await runMediaJob(root, VIDEO, deps(fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('no output URL')
  })

  it('takes the extension from what the CDN actually served, not what was asked for', async () => {
    const fetchImpl = (async (url: string) => {
      if (url.endsWith('/v1/text_to_video')) return new Response(JSON.stringify({ id: 'task-1' }), { status: 200 })
      if (url.includes('/v1/tasks/task-1')) return new Response(JSON.stringify({ id: 'task-1', status: 'SUCCEEDED', output: ['https://storage.example.com/out.bin'] }), { status: 200 })
      return new Response(MP4, { status: 200, headers: { 'content-type': 'video/webm' } })
    }) as unknown as typeof fetch
    const result = await runMediaJob(root, VIDEO, deps(fetchImpl))
    expect(result.ok).toBe(true)
    expect(result.path).toBe('public/media/hero.webm')
  })

  it('keeps the provider\'s own type when the CDN serves none', async () => {
    const result = await runMediaJob(root, VIDEO, deps(runway(['SUCCEEDED']).fetchImpl))
    expect(result.path).toBe('public/media/hero.mp4')
  })

  it('prices the job from the published per-second rate, not as unknown', () => {
    const check = checkMediaJob(
      { modality: 'video', width: 1280, height: 720, durationSec: 5, aspectRatio: '16:9' },
      { RUNWAY_API_KEY: 'k' },
      // Only Runway is offered, so the price is unambiguously its own.
      [{
        id: 'runway-video',
        label: 'Runway video (Gen-4.5)',
        envKey: 'RUNWAY_API_KEY',
        capabilities: [{ modality: 'video', produces: true, aspectRatios: ['16:9'], maxWidth: 1280, maxHeight: 1280, durationsSec: [2, 10], unitCostUsd: null, perSecondUsd: 0.12 }]
      }]
    )
    expect(check.ok).toBe(true)
    // 12 credits a second at $0.01 a credit.
    expect(check.estimatedUsd).toBe(0.6)
  })
})
