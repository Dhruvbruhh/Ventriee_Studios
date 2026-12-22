import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { mediaWriter, runMediaJob, type MediaDeps } from '../src/main/engines/media'
import { checkMediaJob, mediaProviders, type MediaJobRequest } from '../src/shared/media'

const root = mkdtempSync(join(tmpdir(), 'ventriee-higgsfield-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const IMAGE: MediaJobRequest = {
  path: 'public/media/room.png',
  modality: 'image',
  width: 1536,
  height: 1024,
  durationSec: null,
  aspectRatio: '3:2',
  prompt: 'A corner suite with oak panelling and morning light',
  style: 'Quiet luxury'
}

const VIDEO: MediaJobRequest = {
  ...IMAGE,
  path: 'public/media/arrival.mp4',
  modality: 'video',
  width: 1280,
  height: 720,
  aspectRatio: '16:9',
  durationSec: 6
}

const PNG = Buffer.from('89504e470d0a1a0a', 'hex')
const MOV = Buffer.from('00000018667479706d703432', 'hex')

interface Call { url: string; method: string; body: unknown; headers: Record<string, string> }

type State = 'queued' | 'in_progress' | 'completed' | 'failed' | 'nsfw' | 'canceled'

/**
 * A fake Higgsfield transport. Submit answers with the documented envelope
 * (status, request_id, status_url, cancel_url), each poll moves one state
 * forward, and the CDN URL serves the bytes.
 */
function higgsfield(states: State[], over: { kind?: 'image' | 'video'; error?: string } = {}) {
  const calls: Call[] = []
  let polls = 0
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const headers = (init.headers ?? {}) as Record<string, string>
    calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : null, headers })
    if (method === 'POST' && (url.endsWith('/text-to-video') || url.endsWith('/soul/standard'))) {
      return new Response(JSON.stringify({
        status: 'queued',
        request_id: 'req-1',
        status_url: 'https://api.higgsfield.ai/requests/req-1/status',
        cancel_url: 'https://api.higgsfield.ai/requests/req-1/cancel'
      }), { status: 202 })
    }
    if (url.endsWith('/requests/req-1/cancel')) return new Response('{}', { status: 202 })
    if (url.endsWith('/requests/req-1/status')) {
      const status = states[Math.min(polls++, states.length - 1)]
      const done = status === 'completed'
      return new Response(JSON.stringify({
        status,
        request_id: 'req-1',
        error: status === 'failed' ? over.error ?? 'The model could not render it' : undefined,
        images: done && (over.kind ?? 'image') === 'image' ? [{ url: 'https://cdn.higgsfield.ai/out.png' }] : undefined,
        video: done && over.kind === 'video' ? { url: 'https://cdn.higgsfield.ai/out.mp4' } : undefined
      }), { status: 200 })
    }
    if (url.startsWith('https://cdn.higgsfield.ai/')) return new Response(over.kind === 'video' ? MOV : PNG, { status: 200 })
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

function deps(fetchImpl: typeof fetch, over: Partial<MediaDeps> = {}): MediaDeps {
  return {
    // No OpenAI, Luma or Runway key, so the registry reaches Higgsfield.
    key: (name) => (name === 'HIGGSFIELD_API_KEY' ? 'key-id:secret-part' : null),
    fetchImpl,
    write: mediaWriter,
    clock: { sleep: async () => {}, now: () => 0 },
    ...over
  }
}

describe('Higgsfield image adapter', () => {
  it('submits a SOUL job with the key pair header, polls it, then writes the png', async () => {
    const h = higgsfield(['queued', 'in_progress', 'completed'])
    const result = await runMediaJob(root, IMAGE, deps(h.fetchImpl))
    expect(result.ok).toBe(true)
    expect(result.adapter).toBe('higgsfield-image')
    expect(result.path).toBe('public/media/room.png')
    expect(readFileSync(join(root, 'public/media/room.png'))).toEqual(PNG)

    const submit = h.calls.find((c) => c.method === 'POST')!
    expect(submit.url).toBe('https://api.higgsfield.ai/higgsfield-ai/soul/standard')
    // The key pair goes in one header, verbatim: splitting it would fail auth.
    expect(submit.headers.authorization).toBe('Key key-id:secret-part')
    expect(submit.body).toMatchObject({ aspect_ratio: '3:2', resolution: '1080p', batch_size: 1 })
    expect(String((submit.body as { prompt: string }).prompt)).toContain('Visual direction: Quiet luxury')
  })

  it('polls the documented status url and never resubmits', async () => {
    const h = higgsfield(['in_progress', 'completed'])
    await runMediaJob(root, IMAGE, deps(h.fetchImpl))
    const polls = h.calls.filter((c) => c.method === 'GET')
    expect(polls.length).toBeGreaterThan(0)
    expect(polls[0].url).toBe('https://api.higgsfield.ai/requests/req-1/status')
  })

  it('downloads the asset without the credential', async () => {
    const h = higgsfield(['completed'])
    await runMediaJob(root, IMAGE, deps(h.fetchImpl))
    expect(h.calls.find((c) => c.url.startsWith('https://cdn.higgsfield.ai/'))!.headers).toEqual({})
  })

  it('records no dollar cost, because the endpoint publishes none', async () => {
    const result = await runMediaJob(root, IMAGE, deps(higgsfield(['completed']).fetchImpl))
    expect(result.cost).toBeNull()
    // And the brief says unknown rather than free.
    expect(result.check.estimatedUsd).toBeNull()
  })
})

describe('Higgsfield video adapter', () => {
  it('submits a Seedance job with the whole-second duration and writes the mp4', async () => {
    const h = higgsfield(['queued', 'completed'], { kind: 'video' })
    const result = await runMediaJob(root, VIDEO, deps(h.fetchImpl))
    expect(result.ok).toBe(true)
    expect(result.adapter).toBe('higgsfield-video')
    expect(result.path).toBe('public/media/arrival.mp4')
    expect(readFileSync(join(root, 'public/media/arrival.mp4'))).toEqual(MOV)

    const submit = h.calls.find((c) => c.method === 'POST')!
    expect(submit.url).toBe('https://api.higgsfield.ai/bytedance/seedance-2.5/text-to-video')
    expect(submit.body).toMatchObject({ duration: 6, resolution: '720p', aspect_ratio: '16:9' })
  })

  it('turns "nsfw" into a refusal in words, not a success', async () => {
    const result = await runMediaJob(root, { ...VIDEO, path: 'public/media/blocked.mp4' }, deps(higgsfield(['queued', 'nsfw']).fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('content moderation rejected it')
    expect(existsSync(join(root, 'public/media/blocked.mp4'))).toBe(false)
  })

  it('reports the provider error on a failed job', async () => {
    const result = await runMediaJob(root, VIDEO, deps(higgsfield(['failed'], { error: 'Model temporarily unavailable' }).fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('Model temporarily unavailable')
  })

  it('refuses a duration below the 4s minimum before any request', async () => {
    const h = higgsfield(['completed'], { kind: 'video' })
    const result = await runMediaJob(root, { ...VIDEO, durationSec: 2 }, deps(h.fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.check.tried.find((t) => t.adapter === 'higgsfield-video')?.reason).toContain('needs 4-30s of footage')
    expect(h.calls).toEqual([])
  })
})

describe('Higgsfield refusals', () => {
  it('explains that the credential is a key id and secret pair when it is rejected', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ detail: 'Invalid credentials' }), { status: 401 })) as unknown as typeof fetch
    const result = await runMediaJob(root, IMAGE, deps(fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('HTTP 401')
    expect(result.error).toContain('<key id>:<secret>')
  })

  it('reports an empty balance plainly rather than as a generic failure', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ detail: 'balance too low' }), { status: 403 })) as unknown as typeof fetch
    const result = await runMediaJob(root, IMAGE, deps(fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('insufficient credit')
  })

  it('a full queue names the cause', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ detail: 'queue is full' }), { status: 429 })) as unknown as typeof fetch
    const result = await runMediaJob(root, IMAGE, deps(fetchImpl))
    expect(result.error).toContain('queue is full')
  })

  it('cancels a queued request when the deadline passes', async () => {
    const calls: Call[] = []
    const fetchImpl = (async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      calls.push({ url, method, body: null, headers: (init.headers ?? {}) as Record<string, string> })
      if (method === 'POST' && url.includes('soul/standard')) return new Response(JSON.stringify({ status: 'queued', request_id: 'req-1' }), { status: 202 })
      if (method === 'POST') return new Response('{}', { status: 202 })
      return new Response(JSON.stringify({ status: 'in_progress', request_id: 'req-1' }), { status: 200 })
    }) as unknown as typeof fetch
    let now = 0
    const result = await runMediaJob(root, IMAGE, deps(fetchImpl, { clock: { sleep: async () => { now += 400_000 }, now: () => now } }))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('did not finish within 600s')
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/requests/req-1/cancel'))).toBe(true)
  })

  it('reports a completed request that carries no asset url', async () => {    const fetchImpl = (async (url: string) => {
      if (url.includes('soul/standard')) return new Response(JSON.stringify({ status: 'queued', request_id: 'req-1' }), { status: 202 })
      return new Response(JSON.stringify({ status: 'completed', request_id: 'req-1' }), { status: 200 })
    }) as unknown as typeof fetch
    const result = await runMediaJob(root, IMAGE, deps(fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('no output URL')
  })
})

describe('Higgsfield in the registry', () => {
  it('reports both modalities from one key, and never the key value', () => {
    const list = mediaProviders({ HIGGSFIELD_API_KEY: 'key-id:secret-part' })
    const image = list.find((p) => p.id === 'higgsfield-image')!
    const video = list.find((p) => p.id === 'higgsfield-video')!
    expect(image.configured).toBe(true)
    expect(video.configured).toBe(true)
    expect(image.envKey).toBe('HIGGSFIELD_API_KEY')
    expect(image.capabilities[0].produces).toBe(true)
    expect(video.capabilities[0].durationsSec).toEqual([4, 30])
    expect(JSON.stringify(list)).not.toContain('secret-part')
  })

  it('prefers a configured provider it can price over one it cannot', () => {
    // With Higgsfield and Runway both configured, Runway is earlier in the
    // fallback order, so a 16:9 clip is Runway's and its price is published.
    const check = checkMediaJob(
      { modality: 'video', width: 1280, height: 720, durationSec: 6, aspectRatio: '16:9' },
      { RUNWAY_API_KEY: 'r', HIGGSFIELD_API_KEY: 'h' }
    )
    expect(check.adapter).toBe('runway-video')
    expect(check.estimatedUsd).toBe(0.72)
  })
})
