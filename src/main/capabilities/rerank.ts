/**
 * Optional, cheap model rerank of a short capability list. Runs once per brief on a
 * free engine and only ever narrows a deterministic shortlist: the model only drops
 * candidates that do not fit and orders the rest. On any failure the deterministic
 * shortlist is returned unchanged.
 */

export interface RerankCandidate { id: string; description: string }

/** Sends one prompt to a model and resolves to its raw text answer. Throws or rejects on failure. */
export type AskModel = (prompt: string) => Promise<string>

export const RERANK_MAX = 8

export function rerankPrompt(brief: string, candidates: RerankCandidate[]): string {
  const cutBrief = brief.slice(0, 600)
  const lines = candidates
    .slice(0, RERANK_MAX)
    .map((c) => `- ${c.id}: ${c.description.slice(0, 120)}`)
    .join('\n')
  return `Brief: ${cutBrief}\n\nCandidate capabilities:\n${lines}\n\nReturn a JSON array of the ids that clearly help with this brief, best first. Drop any that only share a word (for example an email-sending skill for a login form that asks for an email and password). Return [] if none fit. JSON only.`
}

export function parseRerank(raw: string, candidates: RerankCandidate[]): string[] | null {
  const start = raw.indexOf('[')
  const end = raw.lastIndexOf(']')
  if (start === -1 || end === -1 || end < start) return null
  let parsed: unknown
  try { parsed = JSON.parse(raw.slice(start, end + 1)) } catch { return null }
  if (!Array.isArray(parsed)) return null
  const ids = new Set(candidates.map((c) => c.id))
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of parsed) {
    if (typeof item !== 'string' || !ids.has(item) || seen.has(item)) continue
    seen.add(item)
    out.push(item)
  }
  return out
}

export async function rerankShortlist<T extends RerankCandidate>(brief: string, shortlist: T[], ask: AskModel | null, timeoutMs?: number): Promise<{ picked: T[]; by: 'model' | 'deterministic' }> {
  if (!ask || shortlist.length <= 1) return { picked: shortlist, by: 'deterministic' }
  const timeout = timeoutMs ?? 20000
  const candidateList = shortlist.slice(0, RERANK_MAX)
  let raw: string
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    raw = await Promise.race([
      ask(rerankPrompt(brief, candidateList)),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeout) })
    ])
  } catch {
    return { picked: shortlist, by: 'deterministic' }
  } finally {
    clearTimeout(timer)
  }
  const ids = parseRerank(raw, candidateList)
  if (!ids) return { picked: shortlist, by: 'deterministic' }
  const byId = new Map(shortlist.map((c) => [c.id, c]))
  const picked = ids.map((id) => byId.get(id)).filter((c): c is T => !!c)
  return { picked, by: 'model' }
}
