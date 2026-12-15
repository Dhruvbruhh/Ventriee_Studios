export interface Verdict {
  verdict: 'pass' | 'fail' | null
  reasoning: string
  blockers: string[]
  /** Code problems a review task found, each to be fixed by a coder. Empty for code tasks. */
  fixes: string[]
  /** The reviewer's own 0-1 certainty, when it gave one. Null means it did not say. */
  confidence: number | null
}

/** A stated certainty, from a number or a numeric string; null when absent or out of range. */
function confidenceOf(parsed: { confidence?: unknown } | null, raw: string): number | null {
  const value = Number(parsed?.confidence ?? /"confidence"\s*:\s*"?([0-9.]+)"?/.exec(raw)?.[1])
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : null
}

/** Pulls one string field out of JSON a reviewer mangled (unescaped quotes, truncation). */
function field(raw: string, name: string): string {
  const match = new RegExp(`"${name}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(raw)
  return match ? match[1].replace(/\\(.)/g, '$1').trim() : ''
}

/**
 * Reviewers answer with one JSON object, but a CLI reviewer wraps it in its own
 * transcript. Store the verdict's reasoning, never the transcript head: the owner
 * reads this to decide what to fix.
 */
export function parseVerdict(raw: string): Verdict {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  let parsed: { verdict?: unknown; reasoning?: unknown; blockers?: unknown; fixes?: unknown; confidence?: unknown } | null = null
  if (start !== -1 && end > start) {
    try {
      parsed = JSON.parse(raw.slice(start, end + 1))
    } catch {
      parsed = null
    }
  }
  const word = String(parsed?.verdict ?? /"verdict"\s*:\s*"(pass|fail)"/i.exec(raw)?.[1] ?? '').toLowerCase()
  // A mangled object still carries the reviewer's own words. Recovering them by
  // field beats storing "Reviewer Vera: fail — " with nothing the owner can act on.
  const reasoning = String(parsed?.reasoning ?? field(raw, 'reasoning')).trim()
  const list = (name: 'blockers' | 'fixes') => {
    const value = parsed?.[name]
    if (Array.isArray(value)) return value.map(String).filter((v) => v.trim()).slice(0, 8)
    const listed = new RegExp(`"${name}"\\s*:\\s*\\[((?:[^\\]\\\\]|\\\\.)*)\\]`).exec(raw)
    return (listed?.[1].match(/"(?:[^"\\\\]|\\\\.)*"/g) ?? []).map((b) => b.slice(1, -1)).slice(0, 8)
  }
  return {
    verdict: word === 'pass' || word === 'fail' ? word : null,
    reasoning,
    blockers: list('blockers'),
    fixes: list('fixes'),
    confidence: confidenceOf(parsed, raw)
  }
}
