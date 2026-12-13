import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { mediaWriter, runMediaJob, type MediaDeps } from '../src/main/engines/media'
import { mediaProviders } from '../src/shared/media'
import type { MediaJobRequest } from '../src/shared/media'

const root = mkdtempSync(join(tmpdir(), 'ventriee-media-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const JOB: MediaJobRequest = {
  path: 'public/media/hero.png',
  modality: 'image',
  width: 1536,
  height: 1024,
  durationSec: null,
  aspectRatio: '3:2',
  prompt: 'A quiet hotel lobby at dusk',
  style: 'Warm stone and brass'
}

/** One PNG byte payload as the image endpoint returns it, base64 in JSON. */
const PNG = Buffer.from('89504e470d0a1a0a', 'hex')

function deps(over: Partial<MediaDeps> = {}): MediaDeps & { calls: Array<{ url: string; body: unknown; auth: string }> } {
  const calls: Array<{ url: string; body: unknown; auth: string }> = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)), auth: (init.headers as Record<string, string>).authorization })
    return new Response(JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] }), { status: 200 })
  }) as unknown as typeof fetch
  return { key: () => 'sk-test-key', fetchImpl, write: mediaWriter, calls, ...over } as MediaDeps & { calls: typeof calls }
}

describe('runMediaJob', () => {
  it('a dry run produces the brief and the decision with no request and no file', async () => {
    const d = deps()
    const result = await runMediaJob(root, JOB, d, { dryRun: true })
    expect(result.dryRun).toBe(true)
    expect(result.ok).toBe(true)
    expect(result.adapter).toBe('openai-images')
    expect(result.brief).toContain('A quiet hotel lobby at dusk')
    expect(result.path).toBeNull()
    expect(d.calls).toEqual([])
    expect(readdirSync(root)).toEqual([])
  })

  it('refuses a job it cannot do without making a request', async () => {
    const d = deps()
    const result = await runMediaJob(root, { ...JOB, modality: 'audio' }, d)
    expect(result.ok).toBe(false)
    expect(result.adapter).toBeNull()
    expect(result.brief).toContain('Why it is not being generated')
    expect(d.calls).toEqual([])
  })

  it('refuses when the key is missing, naming the variable', async () => {
    const d = deps({ key: () => null })
    const result = await runMediaJob(root, JOB, d)
    expect(result.ok).toBe(false)
    // Every image provider is named, not just the first one tried.
    expect(result.check.needsKey).toEqual(['OPENAI_API_KEY', 'HIGGSFIELD_API_KEY'])
    expect(d.calls).toEqual([])
  })

  it('produces the image and writes it inside the project', async () => {
    const d = deps()
    const result = await runMediaJob(root, JOB, d)
    expect(result.ok).toBe(true)
    expect(result.path).toBe('public/media/hero.png')
    expect(d.calls).toHaveLength(1)
    expect(d.calls[0].url).toBe('https://api.openai.com/v1/images/generations')
    expect(d.calls[0].auth).toBe('Bearer sk-test-key')
    expect(d.calls[0].body).toMatchObject({ model: 'gpt-image-1', size: '1536x1024' })
    expect(readFileSync(join(root, 'public/media/hero.png'))).toEqual(PNG)
  })

  it('carries the visual direction into the prompt the provider receives', async () => {
    const d = deps()
    await runMediaJob(root, JOB, d)
    expect(String((d.calls[0].body as { prompt: string }).prompt)).toContain('Visual direction: Warm stone and brass')
  })

  it('reports a provider failure in words that keep the status and the provider message', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ error: { message: 'billing hard limit reached' } }), { status: 429 })) as unknown as typeof fetch
    const result = await runMediaJob(root, JOB, deps({ fetchImpl }))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('HTTP 429')
    expect(result.error).toContain('billing hard limit reached')
  })

  it('refuses a path outside the project', async () => {
    const result = await runMediaJob(root, { ...JOB, path: '../escape.png' }, deps())
    expect(result.ok).toBe(false)
    expect(result.error).toContain('inside the project')
  })

  it('validates the request before spending anything', async () => {
    const d = deps()
    await expect(runMediaJob(root, { ...JOB, prompt: '   ' }, d)).rejects.toThrow('Say what the media should show')
    await expect(runMediaJob(root, { ...JOB, width: 9000 }, d)).rejects.toThrow('8192px')
    expect(d.calls).toEqual([])
  })
})

describe('mediaWriter', () => {
  it('creates missing folders but never writes outside the project', () => {
    expect(mediaWriter(root, 'assets/generated/a.png', PNG)).toBe('assets/generated/a.png')
    expect(readFileSync(join(root, 'assets/generated/a.png'))).toEqual(PNG)
    expect(() => mediaWriter(root, '../b.png', PNG)).toThrow('Invalid workspace path')
  })
})

describe('mediaProviders over stored keys', () => {
  it('marks only the provider whose key resolves as configured', () => {
    const list = mediaProviders({ OPENAI_API_KEY: 'stored' })
    expect(list.find((p) => p.id === 'openai-images')?.configured).toBe(true)
    expect(list.find((p) => p.id === 'luma-video')?.configured).toBe(false)
  })
})
