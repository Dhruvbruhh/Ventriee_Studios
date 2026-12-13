import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { mediaWriter, runMediaJob, type MediaDeps } from '../src/main/engines/media'
import type { MediaJobRequest } from '../src/shared/media'

const root = mkdtempSync(join(tmpdir(), 'ventriee-luma-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const VIDEO: MediaJobRequest = {
  path: 'public/media/hero.mp4',
  modality: 'video',
  width: 1280,
  height: 720,
  durationSec: 5,
  aspectRatio: '16:9',
  prompt: 'A slow dolly shot through a misty greenhouse at sunrise',
  style: 'Warm, cinematic'
}

const MP4 = Buffer.from('00000018667479706d703432', 'hex')

interface Call { url: string; method: string; body: unknown; auth?: string }

/**
 * A fake Luma transport: submit returns an id, each poll moves one state
 * forward, and the presigned URL serves the mp4. Records every call.
 */
function luma(states: Array<'queued' | 'completed' | 'failed'>, over: { credits?: number | null; failReason?: string } = {}) {
  const calls: Call[] = []
  let polls = 0
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const auth = (init.headers as Record<string, string> | undefined)?.authorization
    calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : null, auth })
    if (url.endsWith('/v1/generations') && method === 'POST') {
      return new Response(JSON.stringify({ id: 'gen-1', type: 'video', state: 'queued', output: [] }), { status: 201 })
    }
    if (url.includes('/v1/generations/gen-1')) {
      const state = states[Math.min(polls++, states.length - 1)]
      return new Response(JSON.stringify({
        id: 'gen-1',
        state,
        output: state === 'completed' ? [{ type: 'video', url: 'https://storage.example.com/out.mp4?X-Amz-Signature=abc' }] : [],
        failure_reason: state === 'failed' ? over.failReason ?? 'generation_failed' : null,
        usage: { credits_charged: over.credits === undefined ? 100 : over.credits }
      }), { status: 200 })
    }
    if (url.startsWith('https://storage.example.com/')) return new Response(MP4, { status: 200 })
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

function deps(fetchImpl: typeof fetch, over: Partial<MediaDeps> = {}): MediaDeps {
  return {
    key: (name) => (name === 'LUMA_AGENTS_API_KEY' ? 'luma-test-key' : null),
    fetchImpl,
    write: mediaWriter,
    clock: { sleep: async () => {}, now: () => 0 },
    ...over
  }
}

describe('Luma video adapter', () => {
  it('submits one ray-3.2 job, polls it, then downloads the mp4 into the project', async () => {
    const l = luma(['queued', 'queued', 'completed'])
    const result = await runMediaJob(root, VIDEO, deps(l.fetchImpl))
    expect(result.ok).toBe(true)
    expect(result.adapter).toBe('luma-video')
    expect(result.path).toBe('public/media/hero.mp4')
    expect(readFileSync(join(root, 'public/media/hero.mp4'))).toEqual(MP4)

    const submit = l.calls.find((c) => c.method === 'POST')!
    expect(submit.url).toBe('https://agents.lumalabs.ai/v1/generations')
    expect(submit.auth).toBe('Bearer luma-test-key')
    expect(submit.body).toMatchObject({ model: 'ray-3.2', type: 'video', aspect_ratio: '16:9', video: { resolution: '720p', duration: '5s' } })
    expect(String((submit.body as { prompt: string }).prompt)).toContain('Visual direction: Warm, cinematic')
  })

  it('downloads the presigned url without the key, which it does not need', async () => {
    const l = luma(['completed'])
    await runMediaJob(root, VIDEO, deps(l.fetchImpl))
    const download = l.calls.find((c) => c.url.startsWith('https://storage.example.com/'))!
    expect(download.auth).toBeUndefined()
  })

  it('polls with a GET and never sends the prompt again', async () => {
    const l = luma(['queued', 'completed'])
    await runMediaJob(root, VIDEO, deps(l.fetchImpl))
    const polls = l.calls.filter((c) => c.method === 'GET' && c.url.includes('/v1/generations/'))
    expect(polls.length).toBeGreaterThan(0)
    expect(polls[0].url).toBe('https://agents.lumalabs.ai/v1/generations/gen-1')
    expect(polls.every((p) => p.body === null)).toBe(true)
  })

  it('records the credits the provider charged, or nothing when it did not say', async () => {
    const said = await runMediaJob(root, VIDEO, deps(luma(['completed'], { credits: 400 }).fetchImpl))
    expect(said.cost).toBe('400 Luma credits')
    const silent = await runMediaJob(root, VIDEO, deps(luma(['completed'], { credits: null }).fetchImpl))
    expect(silent.cost).toBeNull()
  })

  it('reports a failed generation with the provider reason, writing no file', async () => {
    const result = await runMediaJob(root, { ...VIDEO, path: 'public/media/bad.mp4' }, deps(luma(['failed'], { failReason: 'content_moderated' }).fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('content_moderated')
    expect(result.path).toBeNull()
    expect(existsSync(join(root, 'public/media/bad.mp4'))).toBe(false)
  })

  it('refuses a duration the provider does not make, before any request', async () => {
    const l = luma(['completed'])
    const result = await runMediaJob(root, { ...VIDEO, durationSec: 7 }, deps(l.fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.check.tried.find((t) => t.adapter === 'luma-video')?.reason).toContain('only makes 5s or 10s clips')
    expect(l.calls).toEqual([])
  })

  it('refuses a job with no duration rather than guessing one', async () => {
    const l = luma(['completed'])
    const result = await runMediaJob(root, { ...VIDEO, durationSec: null }, deps(l.fetchImpl))
    expect(result.ok).toBe(false)
    expect(l.calls).toEqual([])
  })

  it('names the key variable when the video key is missing', async () => {
    const l = luma(['completed'])
    const result = await runMediaJob(root, VIDEO, deps(l.fetchImpl, { key: () => null }))
    expect(result.ok).toBe(false)
    expect(result.check.needsKey).toContain('LUMA_AGENTS_API_KEY')
    expect(l.calls).toEqual([])
  })

  it('a rejected key says which variable to check and does not retry', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ error: { message: 'invalid api key' } }), { status: 401 })) as unknown as typeof fetch
    const result = await runMediaJob(root, VIDEO, deps(fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('HTTP 401')
    expect(result.error).toContain('LUMA_AGENTS_API_KEY')
  })

  it('reports a failed download instead of claiming a video', async () => {
    const fetchImpl = (async (url: string, init: RequestInit = {}) => {
      if (url.endsWith('/v1/generations')) return new Response(JSON.stringify({ id: 'gen-1' }), { status: 201 })
      if (url.includes('/v1/generations/gen-1')) return new Response(JSON.stringify({ id: 'gen-1', state: 'completed', output: [{ url: 'https://storage.example.com/out.mp4' }] }), { status: 200 })
      return new Response('expired', { status: 403 })
    }) as unknown as typeof fetch
    const result = await runMediaJob(root, VIDEO, deps(fetchImpl, { write: mediaWriter }))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('could not be downloaded (HTTP 403)')
  })

  it('refuses a completed generation that carries no download url', async () => {
    const fetchImpl = (async (url: string) => {
      if (url.endsWith('/v1/generations')) return new Response(JSON.stringify({ id: 'gen-1' }), { status: 201 })
      return new Response(JSON.stringify({ id: 'gen-1', state: 'completed', output: [] }), { status: 200 })
    }) as unknown as typeof fetch
    const result = await runMediaJob(root, VIDEO, deps(fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('no download URL')
  })

  it('gives the output the mp4 extension even when the owner named a png', async () => {
    const result = await runMediaJob(root, { ...VIDEO, path: 'public/media/clip.png' }, deps(luma(['completed']).fetchImpl))
    expect(result.path).toBe('public/media/clip.mp4')
  })
})
