/**
 * Creative media production (master prompt Part 12): one provider-agnostic
 * contract for image, video, audio and 3D jobs, plus the capability check that
 * refuses a job a provider cannot actually do before anything is sent, and the
 * media brief that states what is being produced and why.
 *
 * Data and decisions only. Nothing here talks to a network; the adapters in
 * src/main/media.ts do that, and only after this check passes.
 */

export type MediaModality = 'image' | 'video' | 'audio' | '3d'

export const MEDIA_MODALITIES: MediaModality[] = ['image', 'video', 'audio', '3d']

export interface MediaCapability {
  modality: MediaModality
  /**
   * True when the adapter can produce this today. False means the provider needs
   * something the adapter does not do yet (an upload ticket, a render-and-poll
   * round trip), so it is refused in words instead of pretending a job started.
   */
  produces: boolean
  aspectRatios: string[]
  maxWidth: number | null
  maxHeight: number | null
  /** Inclusive accepted range in seconds, for timed media; null for still output. */
  durationsSec: [number, number] | null
  /** Exact lengths the provider accepts, when it does not take a range (Luma: 5s or 10s). */
  durationOptionsSec?: number[]
  /** USD per output as the provider publishes it; null when unpublished, never shown as free. */
  unitCostUsd: number | null
  /**
   * USD per second of output, for a provider that publishes a per-second rate
   * instead of a per-output one (Runway: 12 credits/s at $0.01 a credit). Used
   * only when `unitCostUsd` is null and the job states its length.
   */
  perSecondUsd?: number
  /**
   * Longest prompt the provider accepts. A longer one is refused here rather than
   * silently cut: the brief the owner reads must be the brief that was sent.
   */
  maxPromptChars?: number
}

export interface MediaAdapter {
  id: string
  label: string
  /** Environment variable the key is read from; undefined for a provider that needs none. */
  envKey?: string
  /** Why this adapter exists in the registry when it cannot produce yet. */
  note?: string
  capabilities: MediaCapability[]
}

/**
 * Adapters in fallback order. The first one that can do the job, and has its key,
 * is chosen. Every provider here has a request written against its official API;
 * a provider that cannot do a job says so in words rather than pretending.
 */
export const MEDIA_ADAPTERS: MediaAdapter[] = [
  {
    id: 'openai-images',
    label: 'OpenAI images',
    envKey: 'OPENAI_API_KEY',
    capabilities: [
      { modality: 'image', produces: true, aspectRatios: ['1:1', '3:2', '2:3'], maxWidth: 1536, maxHeight: 1536, durationsSec: null, unitCostUsd: null }
    ]
  },
  {
    id: 'luma-video',
    // The Luma Agents API: one request per generation, submit, poll, download.
    // Billed in credits, whose dollar value depends on the account plan, so the
    // per-output price stays unknown rather than invented.
    label: 'Luma video (Ray 3.2)',
    envKey: 'LUMA_AGENTS_API_KEY',
    note: 'Text-to-video with ray-3.2. Billed in Luma credits; the dollar value depends on your account plan.',
    capabilities: [
      { modality: 'video', produces: true, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'], maxWidth: 1920, maxHeight: 1080, durationsSec: [5, 10], durationOptionsSec: [5, 10], unitCostUsd: null }
    ]
  },
  {
    id: 'runway-video',
    // Runway Dev API: POST /v1/text_to_video with gen4.5, then GET /v1/tasks/{id}.
    // Credits are $0.01 each on their published rate, so 12 credits a second is
    // a real published price and can be shown, unlike Luma's plan-dependent one.
    label: 'Runway video (Gen-4.5)',
    envKey: 'RUNWAY_API_KEY',
    note: 'Text-to-video with gen4.5. Billed in Runway credits at $0.01 each; 12 credits per second of output.',
    capabilities: [
      { modality: 'video', produces: true, aspectRatios: ['16:9', '9:16'], maxWidth: 1280, maxHeight: 1280, durationsSec: [2, 10], unitCostUsd: null, perSecondUsd: 0.12 }
    ]
  },
  {
    id: 'higgsfield-image',
    // Higgsfield: POST /higgsfield-ai/soul/standard, then poll /requests/{id}/status.
    // Publishes no per-image dollar rate, so the price stays unknown.
    label: 'Higgsfield images (SOUL)',
    envKey: 'HIGGSFIELD_API_KEY',
    note: 'Text-to-image with SOUL. Billed in Higgsfield credits; no per-image rate is published for this endpoint.',
    capabilities: [
      { modality: 'image', produces: true, aspectRatios: ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'], maxWidth: 1920, maxHeight: 1080, durationsSec: null, unitCostUsd: null }
    ]
  },
  {
    id: 'higgsfield-video',
    // Higgsfield: POST /bytedance/seedance-2.5/text-to-video, same status poll.
    label: 'Higgsfield video (Seedance 2.5)',
    envKey: 'HIGGSFIELD_API_KEY',
    note: 'Text-to-video with Seedance 2.5. Billed in Higgsfield credits; the per-second rate is not published on the endpoint.',
    capabilities: [
      { modality: 'video', produces: true, aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'], maxWidth: 1920, maxHeight: 1080, durationsSec: [4, 30], unitCostUsd: null }
    ]
  },
  {
    id: 'meshy-3d',
    // Meshy Text-to-3D: POST /openapi/v2/text-to-3d with mode=preview, poll, then
    // mode=refine on that task id, poll again, then download the GLB. Two passes
    // because Meshy textures only a finished preview.
    label: 'Meshy 3D (text to GLB)',
    envKey: 'MESHY_API_KEY',
    note: 'Text-to-3D with meshy-7.1: an untextured preview, then a textured refine, then the GLB. Billed in Meshy credits; no per-model dollar rate is published.',
    capabilities: [
      {
        modality: '3d',
        produces: true,
        aspectRatios: [],
        maxWidth: null,
        maxHeight: null,
        durationsSec: null,
        unitCostUsd: null,
        // Meshy answers 400 above 800 characters rather than trimming.
        maxPromptChars: 800
      }
    ]
  }
]

export interface MediaJobRequest {
  /** Project-relative target, e.g. `public/hero.png`. Must stay inside the project. */
  path: string
  modality: MediaModality
  width: number
  height: number
  durationSec: number | null
  aspectRatio: string
  /** What to produce. */
  prompt: string
  /** The project's visual direction the asset must fit: palette, mood, brand. */
  style: string
}

export interface MediaRefusal {
  adapter: string
  reason: string
}

export interface MediaCheck {
  ok: boolean
  /** The adapter that will do the job; null when it is refused. */
  adapter: string | null
  /** Every adapter considered, with the reason it was passed over. */
  tried: MediaRefusal[]
  /** Environment variables that would make a refused job possible. */
  needsKey: string[]
  /** USD when the chosen adapter publishes a price; null when it does not. */
  estimatedUsd: number | null
}

const ASPECTS = ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16']

/** The ratio a size really is, so a job that asks for 1600x900 as 1:1 is refused. */
export function aspectOf(width: number, height: number): string {
  const ratio = width / height
  let best = ASPECTS[0]
  let gap = Infinity
  for (const a of ASPECTS) {
    const [w, h] = a.split(':').map(Number)
    const d = Math.abs(w / h - ratio)
    if (d < gap) { gap = d; best = a }
  }
  return best
}

function refusal(job: Pick<MediaJobRequest, 'modality' | 'width' | 'height' | 'durationSec' | 'aspectRatio' | 'prompt' | 'style'>, cap: MediaCapability): string | null {
  if (!cap.produces) return `cannot ${job.modality} yet`
  if (!Number.isInteger(job.width) || !Number.isInteger(job.height) || job.width <= 0 || job.height <= 0) return 'no valid size was given'
  if (cap.aspectRatios.length && !cap.aspectRatios.includes(job.aspectRatio)) return `does not do ${job.aspectRatio} (it offers ${cap.aspectRatios.join(', ')})`
  if (cap.maxWidth && job.width > cap.maxWidth) return `is limited to ${cap.maxWidth}px wide`
  if (cap.maxHeight && job.height > cap.maxHeight) return `is limited to ${cap.maxHeight}px tall`
  // The style is appended to the prompt by every adapter, so the limit applies to
  // what is actually sent. Cutting it would send a different brief than the one shown.
  if (cap.maxPromptChars) {
    const sent = job.style?.trim() ? `${job.prompt}\n\nVisual direction: ${job.style.trim()}` : job.prompt
    if (sent.length > cap.maxPromptChars) return `accepts at most ${cap.maxPromptChars} characters of prompt (this one is ${sent.length})`
  }
  if (cap.durationsSec) {
    const [min, max] = cap.durationsSec
    if (job.durationSec === null || job.durationSec < min || job.durationSec > max) return `needs ${min}-${max}s of footage`
    // Every timed provider here takes whole seconds; silently rounding would
    // deliver a shorter clip than the owner asked for.
    if (!Number.isInteger(job.durationSec)) return `needs a whole number of seconds, not ${job.durationSec}s`
  }
  if (cap.durationOptionsSec && !cap.durationOptionsSec.includes(Number(job.durationSec))) {
    return `only makes ${cap.durationOptionsSec.map((d) => `${d}s`).join(' or ')} clips, not ${job.durationSec ?? 'no'}s`
  }
  return null
}

/** What the chosen adapter would charge: a published per-output price, else its per-second rate. */
export function mediaPriceUsd(cap: MediaCapability, durationSec: number | null): number | null {
  if (cap.unitCostUsd !== null) return cap.unitCostUsd
  if (cap.perSecondUsd === undefined || durationSec === null || !Number.isFinite(durationSec) || durationSec <= 0) return null
  return Math.round(cap.perSecondUsd * durationSec * 100) / 100
}

/**
 * Pick the first adapter that can do the job and has its key. Deterministic and
 * network-free: the caller prints every reason, so a refusal is never a mystery.
 */
export function checkMediaJob(
  job: Pick<MediaJobRequest, 'modality' | 'width' | 'height' | 'durationSec' | 'aspectRatio' | 'prompt' | 'style'>,
  env: Record<string, string | undefined>,
  adapters: MediaAdapter[] = MEDIA_ADAPTERS
): MediaCheck {
  const tried: MediaRefusal[] = []
  const needsKey: string[] = []
  for (const adapter of adapters) {
    const cap = adapter.capabilities.find((c) => c.modality === job.modality)
    if (!cap) {
      tried.push({ adapter: adapter.id, reason: `does not produce ${job.modality}` })
      continue
    }
    const reason = refusal(job, cap)
    if (reason) {
      tried.push({ adapter: adapter.id, reason })
      continue
    }
    if (adapter.envKey && !env[adapter.envKey]?.trim()) {
      tried.push({ adapter: adapter.id, reason: `needs ${adapter.envKey}, which is not configured` })
      if (!needsKey.includes(adapter.envKey)) needsKey.push(adapter.envKey)
      continue
    }
    return { ok: true, adapter: adapter.id, tried, needsKey, estimatedUsd: mediaPriceUsd(cap, job.durationSec) }
  }
  return { ok: false, adapter: null, tried, needsKey, estimatedUsd: null }
}

const money = (usd: number) => `$${usd.toFixed(2)}`

/**
 * What is being produced and why, in the words the owner and the provider both
 * need. Always produced, dry run or not, so a refused job still explains itself.
 */
export function mediaBrief(job: MediaJobRequest, adapter: MediaAdapter | null, check: MediaCheck): string {
  const size = job.durationSec === null
    ? `${job.width}x${job.height}px, ${job.aspectRatio}`
    : `${job.width}x${job.height}px, ${job.aspectRatio}, ${job.durationSec}s`
  const lines = [
    '## Media brief',
    `Output: ${job.modality} to ${job.path} (${size})`,
    `Provider: ${adapter ? adapter.label : 'none yet'}`,
    `Cost: ${check.estimatedUsd === null ? 'unknown, the provider does not publish a per-output price' : `${money(check.estimatedUsd)} per output`}`,
    '',
    '### What to produce',
    job.prompt.trim() || 'No subject was given, so nothing will be generated.',
    '',
    '### Visual direction',
    job.style.trim() || 'No visual direction recorded for this project.',
    ''
  ]
  if (!check.ok) {
    lines.push('### Why it is not being generated')
    for (const t of check.tried) lines.push(`- ${t.adapter}: ${t.reason}`)
    if (check.needsKey.length) lines.push(`Connect a provider key first: ${check.needsKey.join(', ')}.`)
  }
  return lines.join('\n')
}

export interface MediaJobResult {
  ok: boolean
  /** True when only the brief and decision were produced: no network call, no file. */
  dryRun: boolean
  adapter: string | null
  check: MediaCheck
  brief: string
  /** The project-relative file written; null on a dry run or a refusal. */
  path: string | null
  /** What the provider reported it charged, in its own unit; null when it did not say. */
  cost?: string | null
  error?: string
}

export interface MediaProviderInfo {
  id: string
  label: string
  note: string | null
  /** The variable a key is read from; null when none is needed. Never the value. */
  envKey: string | null
  configured: boolean
  capabilities: MediaCapability[]
}

/** What can be produced right now, for the owner and for the planner. No secrets, no network. */
export function mediaProviders(env: Record<string, string | undefined>, adapters: MediaAdapter[] = MEDIA_ADAPTERS): MediaProviderInfo[] {
  return adapters.map((a) => ({
    id: a.id,
    label: a.label,
    note: a.note ?? null,
    envKey: a.envKey ?? null,
    configured: a.envKey ? Boolean(env[a.envKey]?.trim()) : true,
    capabilities: a.capabilities
  }))
}

/** The requested path with the extension the produced media actually has. */
export function withExtension(path: string, mime: string): string {
  const ext = /png/.test(mime) ? '.png'
    : /jpe?g/.test(mime) ? '.jpg'
      : /webp/.test(mime) ? '.webp'
        : /mp4/.test(mime) ? '.mp4'
          : /webm/.test(mime) ? '.webm'
            : /glb|gltf/.test(mime) ? '.glb'
              : ''
  if (!ext) return path
  const base = path.replace(/\.[a-z0-9]+$/i, '')
  return `${base}${ext}`
}
