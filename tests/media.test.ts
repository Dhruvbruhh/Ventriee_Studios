import { describe, expect, it } from 'vitest'
import { aspectOf, checkMediaJob, mediaBrief, mediaProviders, withExtension, type MediaAdapter, type MediaJobRequest } from '../src/shared/media'

const job = (over: Partial<MediaJobRequest> = {}): MediaJobRequest => ({
  path: 'public/hero.png',
  modality: 'image',
  width: 1536,
  height: 1024,
  durationSec: null,
  aspectRatio: '3:2',
  prompt: 'A quiet hotel lobby at dusk',
  style: 'Warm stone and brass',
  ...over
})

const env = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, 'k']))

/** A video provider that only takes 5-10s, to exercise the range rule. */
const SHORT_VIDEO: MediaAdapter = {
  id: 'short-video',
  label: 'Short video',
  envKey: 'SHORT_KEY',
  capabilities: [
    { modality: 'video', produces: true, aspectRatios: ['16:9'], maxWidth: 1920, maxHeight: 1080, durationsSec: [5, 10], unitCostUsd: 0.4 }
  ]
}

describe('aspectOf', () => {
  it('names the ratio a pixel size really is', () => {
    expect(aspectOf(1536, 1024)).toBe('3:2')
    expect(aspectOf(1024, 1536)).toBe('2:3')
    expect(aspectOf(1024, 1024)).toBe('1:1')
    expect(aspectOf(1920, 1080)).toBe('16:9')
  })
})

describe('checkMediaJob', () => {
  it('picks the image adapter when its key is present', () => {
    const check = checkMediaJob(job(), env(['OPENAI_API_KEY']))
    expect(check.ok).toBe(true)
    expect(check.adapter).toBe('openai-images')
    expect(check.tried).toEqual([])
  })

  it('refuses with the missing variable named, never silently', () => {
    const check = checkMediaJob(job(), {})
    expect(check.ok).toBe(false)
    expect(check.adapter).toBeNull()
    expect(check.needsKey).toEqual(['OPENAI_API_KEY', 'HIGGSFIELD_API_KEY'])
    expect(check.tried[0]).toEqual({ adapter: 'openai-images', reason: 'needs OPENAI_API_KEY, which is not configured' })
  })

  it('refuses an aspect ratio the provider does not offer, before any request', () => {
    const check = checkMediaJob(job({ aspectRatio: '9:16' }), env(['OPENAI_API_KEY']))
    expect(check.ok).toBe(false)
    expect(check.tried[0].reason).toContain('does not do 9:16')
  })

  it('refuses a size above the provider maximum', () => {
    const check = checkMediaJob(job({ width: 4096, height: 2731, aspectRatio: '3:2' }), env(['OPENAI_API_KEY']))
    expect(check.ok).toBe(false)
    expect(check.tried[0].reason).toContain('1536px wide')
  })

  it('refuses a modality no adapter produces, and says so for each', () => {
    const check = checkMediaJob(job({ modality: 'audio' }), env(['OPENAI_API_KEY']))
    expect(check.ok).toBe(false)
    expect(check.tried.every((t) => /does not produce audio|cannot audio/.test(t.reason))).toBe(true)
  })

  it('falls back to the first adapter that can do the job', () => {
    const incapable: MediaAdapter = { id: 'broken', label: 'Broken', envKey: 'B', capabilities: [{ modality: 'video', produces: false, aspectRatios: [], maxWidth: null, maxHeight: null, durationsSec: null, unitCostUsd: null }] }
    const check = checkMediaJob(job({ modality: 'video', width: 1920, height: 1080, aspectRatio: '16:9', durationSec: 8 }), env(['SHORT_KEY']), [incapable, SHORT_VIDEO])
    expect(check.adapter).toBe('short-video')
    expect(check.tried).toEqual([{ adapter: 'broken', reason: 'cannot video yet' }])
    expect(check.estimatedUsd).toBe(0.4)
  })

  it('refuses a duration outside the provider range', () => {
    const check = checkMediaJob(job({ modality: 'video', width: 1920, height: 1080, aspectRatio: '16:9', durationSec: 30 }), env(['SHORT_KEY']), [SHORT_VIDEO])
    expect(check.ok).toBe(false)
    expect(check.tried[0].reason).toBe('needs 5-10s of footage')
  })

  it('reports an unpublished price as unknown, never as free', () => {
    const check = checkMediaJob(job(), env(['OPENAI_API_KEY']))
    expect(check.estimatedUsd).toBeNull()
    expect(mediaBrief(job(), null, check)).toContain('Cost: unknown')
  })

  it('picks the 3D adapter when its key is present, and nothing else claims 3d', () => {
    const model = job({ modality: '3d', path: 'public/models/urn.glb' })
    const check = checkMediaJob(model, env(['MESHY_API_KEY']))
    expect(check.ok).toBe(true)
    expect(check.adapter).toBe('meshy-3d')
    expect(check.estimatedUsd).toBeNull()
    // Without the key it is refused, and the other adapters must not claim it.
    const refused = checkMediaJob(model, env(['OPENAI_API_KEY', 'LUMA_AGENTS_API_KEY', 'RUNWAY_API_KEY', 'HIGGSFIELD_API_KEY']))
    expect(refused.adapter).toBeNull()
    expect(refused.tried.filter((t) => t.adapter !== 'meshy-3d').every((t) => t.reason === 'does not produce 3d')).toBe(true)
  })
})

describe('mediaBrief', () => {
  it('states the output, provider, subject and direction', () => {
    const check = checkMediaJob(job(), env(['OPENAI_API_KEY']))
    const brief = mediaBrief(job(), { id: 'openai-images', label: 'OpenAI images', envKey: 'OPENAI_API_KEY', capabilities: [] }, check)
    expect(brief).toContain('image to public/hero.png (1536x1024px, 3:2)')
    expect(brief).toContain('Provider: OpenAI images')
    expect(brief).toContain('A quiet hotel lobby at dusk')
    expect(brief).toContain('Warm stone and brass')
  })

  it('explains a refusal and what would unblock it', () => {
    const brief = mediaBrief(job(), null, checkMediaJob(job(), {}))
    expect(brief).toContain('### Why it is not being generated')
    expect(brief).toContain('Connect a provider key first: OPENAI_API_KEY')
  })

  it('says when no subject was given instead of sending an empty prompt', () => {
    const brief = mediaBrief(job({ prompt: '' }), null, checkMediaJob(job(), {}))
    expect(brief).toContain('No subject was given')
  })
})

describe('mediaProviders', () => {
  it('reports configured state without ever exposing the key', () => {
    const list = mediaProviders({ OPENAI_API_KEY: 'sk-secret-value' })
    expect(list.map((p) => p.id)).toEqual(['openai-images', 'luma-video', 'runway-video', 'higgsfield-image', 'higgsfield-video', 'meshy-3d'])
    expect(list[0].configured).toBe(true)
    expect(list[1].configured).toBe(false)
    expect(JSON.stringify(list)).not.toContain('sk-secret-value')
  })

  it('reports Luma as a real video producer, and the key it reads', () => {
    const luma = mediaProviders({ LUMA_AGENTS_API_KEY: 'luma-secret' }).find((p) => p.id === 'luma-video')!
    expect(luma.envKey).toBe('LUMA_AGENTS_API_KEY')
    expect(luma.configured).toBe(true)
    expect(luma.capabilities[0]).toMatchObject({ modality: 'video', produces: true, durationsSec: [5, 10], durationOptionsSec: [5, 10] })
    // Credits are not dollars, so the price stays unknown rather than guessed.
    expect(luma.capabilities[0].unitCostUsd).toBeNull()
  })
})

describe('withExtension', () => {
  it('gives the file the extension its real type has', () => {
    expect(withExtension('public/hero.png', 'image/png')).toBe('public/hero.png')
    expect(withExtension('public/hero', 'image/jpeg')).toBe('public/hero.jpg')
    expect(withExtension('public/hero.png', 'image/webp')).toBe('public/hero.webp')
    expect(withExtension('public/hero.png', 'video/mp4')).toBe('public/hero.mp4')
    expect(withExtension('public/model', 'model/gltf-binary')).toBe('public/model.glb')
  })
})
