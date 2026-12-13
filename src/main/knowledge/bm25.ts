/**
 * BM25 lexical ranking in one place: the project index (intelligence/index.ts) and
 * skill matching (skillMatch.ts) score with the same maths, so a fix or a tuning
 * change reaches both instead of drifting into two copies.
 *
 * Pure: no store, no disk, no clock.
 */

/**
 * Light suffix stemmer so "staging" matches "stage"/"staged" and "commits" matches
 * "commit". A recall boost, not linguistics: suffixes are only stripped above a
 * length floor, so short tokens and the index/query sides always stem the same way.
 */
export function stemToken(token: string): string {
  let t = token
  if (t.length > 5 && t.endsWith('ing')) t = t.slice(0, -3)
  else if (t.length > 4 && t.endsWith('ed')) t = t.slice(0, -2)
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1)
  if (t.length > 3 && t.endsWith('e')) t = t.slice(0, -1)
  if (t.length > 3 && /(.)\1$/.test(t) && !/(ll|ss)$/.test(t)) t = t.slice(0, -1) // running -> runn -> run
  return t
}

export interface Bm25Doc {
  /** Token -> term frequency. A caller that wants a field weighted boosts it here. */
  t: Record<string, number>
  /** Document length in tokens, for length normalisation. */
  len: number
}

/** Count tokens into the shape BM25 needs. Duplicates are the frequency. */
export function docOf(tokens: Iterable<string>): Bm25Doc {
  const t: Record<string, number> = {}
  let len = 0
  for (const token of tokens) {
    t[token] = (t[token] ?? 0) + 1
    len++
  }
  return { t, len }
}

export interface Bm25Options {
  /** Term-frequency saturation. */
  k1?: number
  /** Length-normalisation strength, 0 = off, 1 = full. */
  b?: number
}

/**
 * One score per document, in the order given. A term no document contains
 * contributes nothing; a term every document contains is nearly worthless, which
 * is the point of idf. A repeated query term counts once, so a task that says
 * "test test" is not twice as much about tests.
 */
export function bm25(query: readonly string[], docs: readonly Bm25Doc[], options: Bm25Options = {}): number[] {
  if (!docs.length) return []
  const terms = [...new Set(query)]
  if (!terms.length) return docs.map(() => 0)
  const k1 = options.k1 ?? 1.5
  const b = options.b ?? 0.75
  const n = docs.length
  const avgdl = docs.reduce((sum, doc) => sum + doc.len, 0) / n || 1

  const df = new Map<string, number>()
  for (const term of terms) df.set(term, docs.reduce((count, doc) => count + (doc.t[term] ? 1 : 0), 0))

  return docs.map((doc) => {
    let score = 0
    for (const term of terms) {
      const tf = doc.t[term]
      if (!tf) continue
      const freq = df.get(term) ?? 0
      const idf = Math.log(1 + (n - freq + 0.5) / (freq + 0.5))
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * doc.len) / avgdl)))
    }
    return score
  })
}
