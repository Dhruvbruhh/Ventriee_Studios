const JEV_URL = 'https://api.typesafe.ai/v1/systemone'
const JEV_MODEL = 'jev-latest'
const DEFAULT_TIMEOUT_MS = 4000
const MAX_TEXT = 2000

export interface JevDoc {
  title: string
  body: string
}

export interface JevOptions {
  fetch?: typeof fetch
  timeoutMs?: number
}

function clip(s: string): string {
  return s.length <= MAX_TEXT ? s : s.slice(0, MAX_TEXT)
}

/**
 * Ask Jev, per doc, the probability that the doc helps do the task. The reply is
 * one noul (0..1) per doc, in the same order. A missing, non-finite or
 * out-of-range noul becomes null. Any failure rejects with an Error whose text
 * never contains the key or the memory content.
 */
export async function jevRelevance(
  key: string,
  task: string,
  docs: JevDoc[],
  opts: JevOptions = {}
): Promise<(number | null)[]> {
  if (!docs.length) return []
  const doFetch = opts.fetch ?? fetch
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS

  const state: Record<string, { title: string; body: string }> = {}
  const questions: Record<string, { type: 'noul'; instructions: string }> = {}
  docs.forEach((d, i) => {
    const name = `m${i}`
    state[name] = { title: clip(d.title), body: clip(d.body) }
    questions[name] = { type: 'noul', instructions: `Does the memory \`${name}\` help with the work described in \`task\`?` }
  })

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let res: Response
    try {
      res = await doFetch(JEV_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: JEV_MODEL, state: { task: clip(task), memories: state }, questions }),
        signal: controller.signal
      })
    } catch {
      throw new Error('jev: request failed')
    }
    if (!res.ok) throw new Error(`jev: HTTP ${res.status}`)
    let data: unknown
    try {
      data = await res.json()
    } catch {
      throw new Error('jev: invalid response')
    }
    const answers = (data as { answers?: Record<string, { noul?: unknown }> }).answers ?? {}
    return docs.map((_, i) => {
      const noul = answers[`m${i}`]?.noul
      if (typeof noul !== 'number' || !Number.isFinite(noul) || noul < 0 || noul > 1) return null
      return noul
    })
  } finally {
    clearTimeout(timer)
  }
}
