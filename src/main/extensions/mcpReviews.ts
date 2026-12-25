import type { McpReview } from '../../shared/types'

/** The owner's MCP server ratings, one kv entry. The registry publishes no reviews. */
const KEY = 'mcpReviews'
type Kv = { kvGet(key: string): string | null | undefined; kvSet(key: string, value: string): void }

export function readReviews(kv: Kv): Record<string, McpReview> {
  try {
    const parsed = JSON.parse(kv.kvGet(KEY) ?? '{}') as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, McpReview>) : {}
  } catch {
    return {}
  }
}

/** 1 to 5 stars sets a rating, 0 removes it. Names and notes from the renderer are checked. */
export function saveReview(kv: Kv, name: unknown, stars: unknown, note: unknown, now = Date.now()): Record<string, McpReview> {
  if (typeof name !== 'string' || !name.trim() || name.length > 200) throw new Error('Unknown MCP server')
  const n = Number(stars)
  if (!Number.isInteger(n) || n < 0 || n > 5) throw new Error('Give 1 to 5 stars, or 0 to remove the rating')
  const all = readReviews(kv)
  if (n === 0) delete all[name]
  else all[name] = { stars: n, note: typeof note === 'string' ? note.trim().slice(0, 500) : '', at: now }
  kv.kvSet(KEY, JSON.stringify(all))
  return all
}
