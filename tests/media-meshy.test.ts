import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { mediaWriter, runMediaJob, type MediaDeps } from '../src/main/engines/media'
import { checkMediaJob, type MediaJobRequest } from '../src/shared/media'

const root = mkdtempSync(join(tmpdir(), 'ventriee-meshy-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const MODEL: MediaJobRequest = {
  path: 'public/models/lobby-urn.glb',
  modality: '3d',
  width: 512,
  height: 512,
  durationSec: null,
  aspectRatio: '1:1',
  prompt: 'A tall stone urn with a bronze rim',
  style: 'Warm stone, editorial'
}

/** A minimal but real GLB header, so the file on disk is a GLB and not a string. */
const GLB = Buffer.from('676c5446000000020000000c', 'hex')

const clock = { sleep: async () => {}, now: () => 0 }

interface Call { url: string; method: string; body: Record<string, unknown> | null; headers: Record<string, string> }

/**
 * A fake Meshy: two task ids, each moving PENDING -> SUCCEEDED on its second
 * read. Records every call so the two-pass lifecycle can be asserted.
 */
function meshy(over: { failRefine?: boolean; noUrls?: boolean; credits?: [number, number] | null } = {}) {
  const calls: Call[] = []
  const reads = new Map<string, number>()
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const headers = (init.headers ?? {}) as Record<string, string>
    calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : null, headers })

    if (url.endsWith('/openapi/v2/text-to-3d') && method === 'POST') {
      const body = JSON.parse(String(init.body)) as { mode: string }
      return new Response(JSON.stringify({ result: body.mode === 'preview' ? 'preview-1' : 'refine-1' }), { status: 200 })
    }
    if (url.includes('/openapi/v2/text-to-3d/')) {
      const id = decodeURIComponent(url.split('/').pop()!)
      const seen = (reads.get(id) ?? 0) + 1
      reads.set(id, seen)
      const failed = id === 'refine-1' && over.failRefine
      const done = seen >= 2
      const payload: Record<string, unknown> = {
        id,
        status: failed ? 'FAILED' : done ? 'SUCCEEDED' : 'IN_PROGRESS',
        task_error: failed ? { message: 'the mesh could not be textured' } : null
      }
      if (done && !failed) {
        const credits = over.credits === undefined ? [20, 10] : over.credits
        payload.consumed_credits = id === 'preview-1' ? credits?.[0] : credits?.[1]
        if (id === 'refine-1' && !over.noUrls) {
          payload.model_urls = { glb: 'https://assets.example.com/refine-1/model.glb?Expires=1' }
        }
      }
      return new Response(JSON.stringify(payload), { status: 200 })
    }
    if (url.startsWith('https://assets.example.com/')) return new Response(GLB, { status: 200 })
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

const deps = (fetchImpl: typeof fetch): MediaDeps => ({
  key: (name) => (name === 'MESHY_API_KEY' ? 'meshy-test-key' : null),
  fetchImpl,
  write: mediaWriter,
  clock
})

describe('Meshy text-to-3D', () => {
  it('refuses a 3D job with no key, naming the variable', () => {
    const check = checkMediaJob(MODEL, {})
    expect(check.ok).toBe(false)
    expect(check.adapter).toBeNull()
    expect(check.needsKey).toEqual(['MESHY_API_KEY'])
    expect(check.tried.some((t) => t.adapter === 'meshy-3d' && t.reason.includes('MESHY_API_KEY'))).toBe(true)
  })

  it('runs a preview then a refine, and writes the GLB inside the project', async () => {
    const fake = meshy()
    const result = await runMediaJob(root, MODEL, deps(fake.fetchImpl))

    expect(result.ok).toBe(true)
    expect(result.adapter).toBe('meshy-3d')
    expect(result.path).toBe('public/models/lobby-urn.glb')
    expect(existsSync(join(root, result.path!))).toBe(true)
    expect(readFileSync(join(root, result.path!)).equals(GLB)).toBe(true)

    // Two submits, preview first, and the refine names the finished preview.
    const submits = fake.calls.filter((c) => c.method === 'POST')
    expect(submits).toHaveLength(2)
    expect(submits[0].body).toMatchObject({ mode: 'preview', ai_model: 'meshy-7.1', target_formats: ['glb'] })
    expect(submits[0].body?.prompt).toContain('A tall stone urn with a bronze rim')
    expect(submits[0].body?.prompt).toContain('Visual direction: Warm stone, editorial')
    expect(submits[1].body).toMatchObject({ mode: 'refine', preview_task_id: 'preview-1', target_formats: ['glb'] })
  })

  it('reports the credits both passes consumed, summed', async () => {
    const result = await runMediaJob(root, MODEL, deps(meshy().fetchImpl))
    expect(result.cost).toBe('30 Meshy credits')
  })

  it('leaves the cost unknown when the provider does not report credits', async () => {
    const result = await runMediaJob(root, MODEL, deps(meshy({ credits: null }).fetchImpl))
    expect(result.ok).toBe(true)
    expect(result.cost).toBeNull()
  })

  it('fails with the provider reason when the refine fails, and writes no file', async () => {
    const target = 'public/models/never.glb'
    const result = await runMediaJob(root, { ...MODEL, path: target }, deps(meshy({ failRefine: true }).fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('could not be textured')
    expect(existsSync(join(root, target))).toBe(false)
  })

  it('fails, rather than writing nothing quietly, when the finished task has no GLB', async () => {
    const result = await runMediaJob(root, MODEL, deps(meshy({ noUrls: true }).fetchImpl))
    expect(result.ok).toBe(false)
    expect(result.error).toContain('no GLB URL')
  })

  it('refuses an over-long prompt before spending, naming the real limit', () => {
    const check = checkMediaJob({ ...MODEL, prompt: 'x'.repeat(900) }, { MESHY_API_KEY: 'k' })
    expect(check.ok).toBe(false)
    expect(check.tried.find((t) => t.adapter === 'meshy-3d')?.reason).toContain('at most 800 characters')
  })

  it('sends nothing on a dry run', async () => {
    const fake = meshy()
    const result = await runMediaJob(root, MODEL, deps(fake.fetchImpl), { dryRun: true })
    expect(result.ok).toBe(true)
    expect(result.path).toBeNull()
    expect(fake.calls).toHaveLength(0)
    expect(result.brief).toContain('Meshy 3D')
    expect(result.brief).toContain('Cost: unknown')
  })
})
