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
import { checkMediaJob, mediaBrief, MEDIA_ADAPTERS, withExtension, aspectOf, type MediaAdapter, type MediaJobRequest, type MediaJobResult } from '../../shared/media'
import { createThenPoll, MODEL_TIMING, realClock, VIDEO_TIMING } from './mediaPoll'
import { workspacePath } from '../editor/files'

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

/** Parse one provider reply. A non-2xx response is still returned so the caller can word its own refusal. */
async function responseBody<T>(res: Response): Promise<{ ok: boolean; body: T & { error?: { message?: string; detail?: string }; message?: string; detail?: unknown } ; text: string }> {
  const text = await res.text().catch(() => '')
  let body = {} as T & { error?: { message?: string; detail?: string }; message?: string; detail?: unknown }
  try { body = JSON.parse(text) } catch { /* not JSON */ }
  return { ok: res.ok, body, text }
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
    const { ok, body, text } = await responseBody<Generation>(res)
    if (ok) return body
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
 * Fetch the finished asset. The URL is signed by the provider, so the key is not
 * sent with it: it would leak into a third-party CDN's logs for no benefit.
 *
 * The served type wins over what the provider promised, because the extension is
 * decided from it: an mp4 named `.png` is a real defect, not a cosmetic one.
 */
async function download(url: string, fetchImpl: typeof fetch, fallbackMime: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(300_000) })
  if (!res.ok) throw new Error(`The generated file could not be downloaded (HTTP ${res.status})`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  const served = (res.headers?.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  return { bytes, mime: /^(image|video)\//.test(served) ? served : fallbackMime }
}

/**
 * Runway Dev API, gen4.5 text-to-video. Submit a task, poll it, then download the
 * output. Every generation endpoint is asynchronous and reports its own credits.
 */
async function runwayVideo(job: MediaJobRequest, key: string, fetchImpl: typeof fetch, clock: NonNullable<MediaDeps['clock']>): Promise<{ bytes: Uint8Array; mime: string; cost: string | null }> {
  interface Task { id?: string; status?: string; failure?: string; failureCode?: string; output?: string[]; cost?: { credits?: number } }
  // The version header is required by every Runway endpoint.
  const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json', 'X-Runway-Version': '2024-11-06' }

  const read = async (res: Response): Promise<Task> => {
    const { ok, body, text } = await responseBody<Task>(res)
    if (ok) return body
    const said = body?.error || body?.message || text.trim().slice(0, 300)
    if (res.status === 401 || res.status === 403) throw new Error(`Runway rejected the API key (HTTP ${res.status}). Check RUNWAY_API_KEY in the environment.`)
    if (res.status === 429) throw new Error(`Runway's rate limit or credit balance was reached (HTTP 429)${said ? `: ${said}` : ''}`)
    throw new Error(`Runway request failed (HTTP ${res.status})${said ? `: ${said}` : ''}`)
  }

  const polled = await createThenPoll<Task>({
    submit: async () => {
      const res = await fetchImpl('https://api.dev.runwayml.com/v1/text_to_video', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: 'gen4.5',
          promptText: job.style.trim() ? `${job.prompt}. Visual direction: ${job.style.trim()}` : job.prompt,
          // gen4.5 accepts only these two pixel ratios; the size is the ratio.
          ratio: job.aspectRatio === '9:16' ? '720:1280' : '1280:720',
          duration: Math.round(job.durationSec ?? 5)
        }),
        signal: AbortSignal.timeout(120_000)
      })
      const created = await read(res)
      if (!created.id) throw new Error('Runway accepted the request but returned no task id')
      return { id: created.id }
    },
    poll: async (id) => read(await fetchImpl(`https://api.dev.runwayml.com/v1/tasks/${encodeURIComponent(id)}`, { headers, signal: AbortSignal.timeout(60_000) })),
    state: (t) => (t.status === 'SUCCEEDED' ? 'done' : t.status === 'FAILED' || t.status === 'CANCELLED' ? 'failed' : 'pending'),
    failure: (t) => (t.failure ? `${t.failure}${t.failureCode ? ` (${t.failureCode})` : ''}` : null),
    // Runway refunds a cancelled task, so this really does stop the spend.
    cancel: async (id) => { await fetchImpl(`https://api.dev.runwayml.com/v1/tasks/${encodeURIComponent(id)}`, { method: 'DELETE', headers, signal: AbortSignal.timeout(30_000) }) },
    timing: VIDEO_TIMING
  }, clock)

  if (!polled.ok) throw new Error(polled.error ?? 'Runway did not produce the video')
  const url = polled.job?.output?.find(Boolean)
  if (!url) throw new Error('Runway reported the task as succeeded but returned no output URL')
  const credits = polled.job?.cost?.credits
  const downloaded = await download(url, fetchImpl, 'video/mp4')
  return { ...downloaded, cost: typeof credits === 'number' ? `${credits} Runway credits` : null }
}

/**
 * Higgsfield: one asynchronous request lifecycle for every model. The credential
 * is a key id and secret pair sent as `Key <id>:<secret>`, so the single stored
 * variable holds both.
 */
async function higgsfield(job: MediaJobRequest, key: string, fetchImpl: typeof fetch, clock: NonNullable<MediaDeps['clock']>): Promise<{ bytes: Uint8Array; mime: string; cost: string | null }> {
  interface Status { status?: string; request_id?: string; status_url?: string; cancel_url?: string; error?: string; images?: Array<{ url?: string }>; video?: { url?: string } }
  const headers = { authorization: `Key ${key}`, 'content-type': 'application/json', accept: 'application/json' }
  const video = job.modality === 'video'
  const prompt = job.style.trim() ? `${job.prompt}\n\nVisual direction: ${job.style.trim()}` : job.prompt

  const read = async (res: Response): Promise<Status> => {
    const { ok, body, text } = await responseBody<Status>(res)
    if (ok) return body
    const said = typeof body?.detail === 'string' ? body.detail : text.trim().slice(0, 300)
    if (res.status === 401) throw new Error(`Higgsfield rejected the credentials (HTTP 401). HIGGSFIELD_API_KEY must be "<key id>:<secret>".`)
    if (res.status === 403) throw new Error('Higgsfield refused the request because the account has insufficient credit (HTTP 403).')
    if (res.status === 429) throw new Error(`Higgsfield's queue is full (HTTP 429)${said ? `: ${said}` : ''}`)
    throw new Error(`Higgsfield request failed (HTTP ${res.status})${said ? `: ${said}` : ''}`)
  }

  const polled = await createThenPoll<Status>({
    submit: async () => {
      const url = video
        ? 'https://api.higgsfield.ai/bytedance/seedance-2.5/text-to-video'
        : 'https://api.higgsfield.ai/higgsfield-ai/soul/standard'
      const body = video
        ? {
            prompt,
            duration: Math.round(job.durationSec ?? 5),
            // Both endpoints name the same tiers, so the job's height decides it.
            resolution: job.height > 720 ? '1080p' : '720p',
            aspect_ratio: job.aspectRatio
          }
        : { prompt, aspect_ratio: job.aspectRatio, resolution: job.height > 720 ? '1080p' : '720p', batch_size: 1 }
      const created = await read(await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) }))
      if (!created.request_id) throw new Error('Higgsfield accepted the request but returned no request id')
      return { id: created.request_id }
    },
    // Poll the documented status URL: the submission returns the same one, and
    // only the request id is needed to rebuild it.
    poll: async (id) => read(await fetchImpl(statusUrl(id), { headers, signal: AbortSignal.timeout(60_000) })),
    state: (s) => (s.status === 'completed' ? 'done' : s.status === 'failed' || s.status === 'nsfw' || s.status === 'canceled' ? 'failed' : 'pending'),
    failure: (s) => s.error ?? (s.status === 'nsfw' ? 'content moderation rejected it' : null),
    // Only a queued request can be cancelled; anything later returns 400, which
    // the runner swallows so the real reason survives.
    cancel: async (id) => { await fetchImpl(cancelUrl(id), { method: 'POST', headers, signal: AbortSignal.timeout(30_000) }) },
    timing: VIDEO_TIMING
  }, clock)

  if (!polled.ok) throw new Error(polled.error ?? 'Higgsfield did not produce the asset')
  const url = video ? polled.job?.video?.url : polled.job?.images?.find((i) => i.url)?.url
  if (!url) throw new Error('Higgsfield reported the request as completed but returned no output URL')
  const downloaded = await download(url, fetchImpl, video ? 'video/mp4' : 'image/png')
  return { ...downloaded, cost: null }
}

/**
 * Meshy Text-to-3D: two tasks, not one. A `preview` task generates the mesh, a
 * `refine` task textures that finished preview, then the GLB is downloaded.
 * Both use POST /openapi/v2/text-to-3d and GET /openapi/v2/text-to-3d/{id}.
 *
 * `target_formats: ['glb']` keeps Meshy from rendering every other format, which
 * is a real cost and latency saving rather than a cosmetic one.
 */
async function meshy3d(job: MediaJobRequest, key: string, fetchImpl: typeof fetch, clock: NonNullable<MediaDeps['clock']>): Promise<{ bytes: Uint8Array; mime: string; cost: string | null }> {
  interface Task { id?: string; status?: string; model_urls?: Record<string, string | undefined>; task_error?: { message?: string } | null; consumed_credits?: number }
  const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json' }
  const prompt = job.style.trim() ? `${job.prompt}\n\nVisual direction: ${job.style.trim()}` : job.prompt

  const read = async (res: Response): Promise<Task> => {
    const { ok, body, text } = await responseBody<Task>(res)
    if (ok) return body
    const said = body?.message || body?.task_error?.message || text.trim().slice(0, 300)
    if (res.status === 401) throw new Error('Meshy rejected the API key (HTTP 401). Check MESHY_API_KEY in the environment.')
    // Meshy distinguishes an empty balance from a free plan in one status, so both are named.
    if (res.status === 402) throw new Error(`Meshy needs credits for this task (HTTP 402)${said ? `: ${said}` : ''}`)
    if (res.status === 403) throw new Error(`Meshy content moderation blocked the prompt (HTTP 403)${said ? `: ${said}` : ''}`)
    if (res.status === 429) throw new Error(`Meshy's rate limit was reached (HTTP 429)${said ? `: ${said}` : ''}`)
    throw new Error(`Meshy request failed (HTTP ${res.status})${said ? `: ${said}` : ''}`)
  }

  const create = async (body: Record<string, unknown>): Promise<string> => {
    const created = (await read(await fetchImpl('https://api.meshy.ai/openapi/v2/text-to-3d', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000)
    }))) as Task & { result?: string }
    if (!created.result) throw new Error('Meshy accepted the request but returned no task id')
    return created.result
  }

  const taskUrl = (id: string) => `https://api.meshy.ai/openapi/v2/text-to-3d/${encodeURIComponent(id)}`
  const run = (submit: () => Promise<{ id: string }>) => createThenPoll<Task>({
    submit,
    poll: async (id) => read(await fetchImpl(taskUrl(id), { headers, signal: AbortSignal.timeout(60_000) })),
    state: (t) => (t.status === 'SUCCEEDED' ? 'done' : t.status === 'FAILED' || t.status === 'CANCELED' ? 'failed' : 'pending'),
    failure: (t) => t.task_error?.message ?? null,
    // Meshy refunds a PENDING task on delete; an IN_PROGRESS one answers 409,
    // which the runner swallows so the real reason survives.
    cancel: async (id) => { await fetchImpl(taskUrl(id), { method: 'DELETE', headers, signal: AbortSignal.timeout(30_000) }) },
    timing: MODEL_TIMING
  }, clock)

  const preview = await run(async () => ({ id: await create({ mode: 'preview', prompt, ai_model: 'meshy-7.1', target_formats: ['glb'] }) }))
  if (!preview.ok) throw new Error(preview.error ?? 'Meshy did not produce the mesh')

  const refine = await run(async () => ({
    // The refined task textures the preview that just finished; the preview id is
    // the only link between them.
    id: await create({ mode: 'refine', preview_task_id: preview.id, enable_pbr: true, target_formats: ['glb'] })
  }))
  if (!refine.ok) throw new Error(refine.error ?? 'Meshy produced the mesh but could not texture it')

  const url = refine.job?.model_urls?.glb
  if (!url) throw new Error('Meshy reported the model as finished but returned no GLB URL')
  const downloaded = await download(url, fetchImpl, 'model/gltf-binary')
  const credits = [preview.job?.consumed_credits, refine.job?.consumed_credits].filter((c): c is number => typeof c === 'number')
  return { ...downloaded, cost: credits.length ? `${credits.reduce((a, b) => a + b, 0)} Meshy credits` : null }
}

/** The documented status URL, for the one call that cannot use the returned one. */
const statusUrl = (id: string) => `https://api.higgsfield.ai/requests/${encodeURIComponent(id)}/status`
const cancelUrl = (id: string) => `https://api.higgsfield.ai/requests/${encodeURIComponent(id)}/cancel`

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
    else if (check.adapter === 'runway-video') produced = await runwayVideo(job, deps.key('RUNWAY_API_KEY')!, deps.fetchImpl ?? fetch, clock)
    else if (check.adapter === 'higgsfield-image' || check.adapter === 'higgsfield-video') produced = await higgsfield(job, deps.key('HIGGSFIELD_API_KEY')!, deps.fetchImpl ?? fetch, clock)
    else if (check.adapter === 'meshy-3d') produced = await meshy3d(job, deps.key('MESHY_API_KEY')!, deps.fetchImpl ?? fetch, clock)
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
