/**
 * The network half of Part 12: one adapter is implemented for real (OpenAI's
 * image endpoint), and every other provider in the registry is reported as
 * incapable rather than faked.
 *
 * A job is checked against the capability contract before anything is sent, then
 * the image is written inside the project. Nothing here writes outside the
 * project, and nothing here prints a key.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { checkMediaJob, mediaBrief, MEDIA_ADAPTERS, withExtension, aspectOf, type MediaAdapter, type MediaJobRequest, type MediaJobResult } from '../shared/media'
import { createThenPoll, realClock, VIDEO_TIMING } from './mediaPoll'
import { workspacePath } from './files'

export interface MediaDeps {
  /** The one environment-like key source: the app's stored keys and process env. */
  key: (envName: string) => string | null
  fetchImpl?: typeof fetch
  /** Writes the produced bytes inside the project and returns the project-relative path. */
  write: (root: string, path: string, bytes: Uint8Array) => string
  /** Supplied by tests to remove every real wait; production uses the real clock. */
  clock?: { sleep: (ms: number) => Promise<void>; now: () => number }
}

export interface MediaResult extends MediaJobResult {}

const adapterById = (id: string | null): MediaAdapter | null => MEDIA_ADAPTERS.find((a) => a.id === id) ?? null

/** A request whose size and prompt are bounded before they reach a provider. */
export function validJob(job: unknown): MediaJobRequest {
  const j = (job ?? {}) as Partial<MediaJobRequest>
  if (typeof j.path !== 'string' || !j.path.trim()) throw new Error('A media job needs an output path inside the project')
  if (!j.modality) throw new Error('A media job needs a modality')
  const width = Math.round(Number(j.width))
  const height = Math.round(Number(j.height))
  if (!Number.isFinite(width) || !Number.isFinite(height)) throw new Error('A media job needs a pixel size')
  if (width > 8192 || height > 8192) throw new Error('Media output is limited to 8192px per side')
  const prompt = String(j.prompt ?? '').trim()
  if (!prompt) throw new Error('Say what the media should show')
  if (prompt.length > 4000) throw new Error('The media prompt is limited to 4000 characters')
  return {
    path: j.path,
    modality: j.modality,
    width,
    height,
    durationSec: j.durationSec === null || j.durationSec === undefined ? null : Number(j.durationSec),
    // A job may state its ratio; the size is what the provider is actually asked for.
    aspectRatio: j.aspectRatio && typeof j.aspectRatio === 'string' ? j.aspectRatio : aspectOf(width, height),
    prompt,
    style: String(j.style ?? '').slice(0, 2000)
  }
}

/** The OpenAI image adapter, the only one with a request written. */
async function openAiImage(job: MediaJobRequest, key: string, fetchImpl: typeof fetch): Promise<{ bytes: Uint8Array; mime: string }> {
  const size = job.aspectRatio === '3:2' ? '1536x1024' : job.aspectRatio === '2:3' ? '1024x1536' : '1024x1024'
  const prompt = job.style.trim() ? `${job.prompt}\n\nVisual direction: ${job.style.trim()}` : job.prompt
  const res = await fetchImpl('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-image-1', prompt, size, n: 1 }),
    signal: AbortSignal.timeout(180_000)
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    let said = body.trim().slice(0, 300)
    try { const j = JSON.parse(body); said = j?.error?.message ?? said } catch { /* not JSON */ }
    if (res.status === 401 || res.status === 403) throw new Error(`OpenAI rejected the API key (HTTP ${res.status}). Check it in Settings → Connectors.`)
    if (res.status === 429) throw new Error(`OpenAI's rate limit or quota was reached (HTTP 429)${said ? `: ${said}` : ''}`)
    throw new Error(`OpenAI image request failed (HTTP ${res.status})${said ? `: ${said}` : ''}`)
  }
  const body = (await res.json()) as { data?: Array<{ b64_json?: string }> }
  const b64 = body.data?.[0]?.b64_json
  if (!b64) throw new Error('OpenAI returned no image data')
  return { bytes: new Uint8Array(Buffer.from(b64, 'base64')), mime: 'image/png' }
}

/**
 * Luma Agents API, ray-3.2 text-to-video. Submit a generation, poll until it is
 * completed, then download the presigned URL. The presigned URL is fetched
 * without the key: it carries its own signature.
 */
async function lumaVideo(job: MediaJobRequest, key: string, fetchImpl: typeof fetch, clock: NonNullable<MediaDeps['clock']>): Promise<{ bytes: Uint8Array; mime: string; cost: string | null }> {
  const resolution = job.height >= 1080 ? '1080p' : job.height >= 720 ? '720p' : '540p'
  interface Generation { id?: string; state?: string; failure_reason?: string | null; failure_code?: string | null; output?: Array<{ type?: string; url?: string }>; usage?: { credits_charged?: number | null } }
  const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json' }
  const prompt = job.style.trim() ? `${job.prompt}\n\nVisual direction: ${job.style.trim()}` : job.prompt

  const read = async (res: Response): Promise<Generation> => {
    const text = await res.text().catch(() => '')
    let body: Generation & { error?: { message?: string; detail?: string } } = {}
    try { body = JSON.parse(text) } catch { /* not JSON */ }
    if (res.ok) return body
    const said = body?.error?.detail || body?.error?.message || text.trim().slice(0, 300)
    if (res.status === 401 || res.status === 403) throw new Error(`Luma rejected the API key (HTTP ${res.status}). Check LUMA_AGENTS_API_KEY in Settings → Connectors.`)
    if (res.status === 429) throw new Error(`Luma's rate limit was reached (HTTP 429)${said ? `: ${said}` : ''}`)
    throw new Error(`Luma request failed (HTTP ${res.status})${said ? `: ${said}` : ''}`)
  }

  const polled = await createThenPoll<Generation>({
    submit: async () => {
      const res = await fetchImpl('https://agents.lumalabs.ai/v1/generations', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: 'ray-3.2',
          type: 'video',
          prompt,
          aspect_ratio: job.aspectRatio,
          video: { resolution, duration: `${Math.round(job.durationSec ?? 5)}s` }
        }),
        signal: AbortSignal.timeout(120_000)
      })
      const created = await read(res)
      if (!created.id) throw new Error('Luma accepted the request but returned no generation id')
      return { id: created.id }
    },
    poll: async (id) => read(await fetchImpl(`https://agents.lumalabs.ai/v1/generations/${encodeURIComponent(id)}`, { headers, signal: AbortSignal.timeout(60_000) })),
    state: (g) => (g.state === 'completed' ? 'done' : g.state === 'failed' ? 'failed' : 'pending'),
    failure: (g) => (g.failure_reason ? `${g.failure_reason}${g.failure_code ? ` (${g.failure_code})` : ''}` : null),
    // Deleting a four-hour-old generation is not a cancel. Leaving it is honest.
    timing: VIDEO_TIMING
  }, clock)

  if (!polled.ok) throw new Error(polled.error ?? 'Luma did not produce the video')
  const url = polled.job?.output?.find((o) => o.url)?.url
  if (!url) throw new Error('Luma reported the video as complete but returned no download URL')
  const media = await fetchImpl(url, { signal: AbortSignal.timeout(300_000) })
  if (!media.ok) throw new Error(`The generated video could not be downloaded (HTTP ${media.status})`)
  const bytes = new Uint8Array(await media.arrayBuffer())
  const credits = polled.job?.usage?.credits_charged
  return { bytes, mime: 'video/mp4', cost: typeof credits === 'number' ? `${credits} Luma credits` : null }
}

/**
 * Check, brief, then (unless dry) produce. Never throws for a refusal: the
 * brief carries the reasons. A provider or disk failure is reported in `error`.
 */
export async function runMediaJob(root: string, request: unknown, deps: MediaDeps, options: { dryRun?: boolean } = {}): Promise<MediaResult> {
  const job = validJob(request)
  const env = Object.fromEntries(MEDIA_ADAPTERS.flatMap((a) => (a.envKey ? [[a.envKey, deps.key(a.envKey) ?? undefined]] : [])))
  const check = checkMediaJob(job, env)
  const adapter = adapterById(check.adapter)
  const brief = mediaBrief(job, adapter, check)
  const base: MediaResult = { ok: check.ok, dryRun: options.dryRun === true, adapter: check.adapter, check, brief, path: null }
  // A path outside the project is refused before the paid request, not after it.
  try { workspacePath(root, job.path) } catch { return { ...base, ok: false, error: 'The output path must be a file inside the project' } }
  if (!check.ok || options.dryRun) return base

  try {
    const clock = deps.clock ?? realClock
    let produced: { bytes: Uint8Array; mime: string; cost?: string | null }
    if (check.adapter === 'openai-images') produced = await openAiImage(job, deps.key('OPENAI_API_KEY')!, deps.fetchImpl ?? fetch)
    else if (check.adapter === 'luma-video') produced = await lumaVideo(job, deps.key('LUMA_AGENTS_API_KEY')!, deps.fetchImpl ?? fetch, clock)
    else throw new Error(`${adapter?.label ?? check.adapter} has no request implemented`)
    const path = deps.write(root, withExtension(job.path, produced.mime), produced.bytes)
    return { ...base, path, cost: produced.cost ?? null }
  } catch (error) {
    return { ...base, ok: false, error: (error as Error).message }
  }
}

/** The default writer: inside the project only, through the workspace path guard. */
export function mediaWriter(root: string, path: string, bytes: Uint8Array): string {
  const target = workspacePath(root, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, bytes)
  return path
}
