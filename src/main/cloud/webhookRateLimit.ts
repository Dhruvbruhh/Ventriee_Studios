/** Sliding-window per-key rate limiter for the webhook server, pure and testable. */
export interface RateLimiter {
  /** True while the key stays under the limit; prunes stale entries on every call. */
  allow(key: string, now?: number): boolean
}

export function createRateLimiter(limit = 30, windowMs = 60_000): RateLimiter {
  const hits = new Map<string, number[]>()
  return {
    allow(key: string, now = Date.now()): boolean {
      const cutoff = now - windowMs
      const recent = (hits.get(key) ?? []).filter((t) => t >= cutoff)
      if (recent.length >= limit) {
        hits.set(key, recent)
        return false
      }
      recent.push(now)
      hits.set(key, recent)
      return true
    }
  }
}
