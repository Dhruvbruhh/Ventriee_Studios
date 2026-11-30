/**
 * R14: every task prompt the orchestrator dispatches goes through one improvement
 * step. The owner's requirement is never rewritten: it stays in the prompt
 * verbatim, and an improved instruction set is added beside it, capped by a token
 * budget. A rewrite that quietly drops an obligation ("never", "only", a path, a
 * count) gets that obligation put back, because that is the one thing prompt
 * improvement must not do.
 *
 * The rewrite is optional. With no optimizer model configured the deterministic
 * pass still surfaces the obligations, so every dispatch is improved without a
 * paid call.
 */

export const IMPROVE_SYSTEM = `You are tightening one task instruction for an engineering worker.

Rewrite the task so it is unambiguous and complete:
- Turn vague instructions into testable ones.
- Put the work in a sensible order.
- Add edge cases, error handling and verification where this kind of work needs them.
- Keep every constraint the original states: negations, limits, exact paths, names and versions.
- Do not add scope the owner did not ask for. Do not restate the requirement; the worker already gets it.

Output the improved instruction only, no preamble, no headings, no commentary.`

/** Tokens allowed for the improved instruction, not counting the verbatim requirement. */
export const DEFAULT_IMPROVE_BUDGET = 700

/** Rough tokens for a string. Four characters per token is the usual English ratio. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.replace(/\s+/g, ' ').trim().length / 4)
}

export interface Obligation {
  /** The clause as the original wrote it. */
  text: string
  /** Literal values (paths, numbers, sizes) that must survive a rewrite exactly. */
  literals: string[]
  /** Significant words, used to tell a paraphrase from a dropped rule. */
  words: string[]
}

const MODALITY = /\b(must not|must|never|always|only|do not|don't|cannot|can't|required?|shall|at most|at least|no more than|exactly)\b/i
const NUMBER_WORD = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|once|twice)\b/gi
const LITERAL = /`[^`\n]{1,80}`|\b\d+(?:[.,]\d+)?(?:px|rem|em|ms|s|kb|mb|gb|%|x)?\b/gi
const STOP = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'of', 'in', 'on', 'for', 'it', 'is', 'be', 'this', 'that', 'with',
  'must', 'not', 'never', 'always', 'only', 'do', 'does', 'cannot', 'can', 'required', 'shall', 'at', 'most',
  'least', 'more', 'than', 'exactly', 'your', 'their', 'any', 'all', 'from', 'as'
])

/** Clauses in the text that state an obligation, deduplicated, with what a rewrite must carry. */
export function hardConstraints(text: string): Obligation[] {
  const out: Obligation[] = []
  const seen = new Set<string>()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').replace(/\s+/g, ' ').trim()
    if (!line) continue
    for (const clause of line.split(/(?<=[.!?])\s+/)) {
      const said = clause.trim()
      if (said.length < 8 || said.length > 240 || !MODALITY.test(said)) continue
      const literals = [...new Set([...(said.match(LITERAL) ?? []), ...(said.match(NUMBER_WORD) ?? [])].map((t) => t.toLowerCase()))]
      const words = [...new Set(said.toLowerCase().match(/[a-z][a-z'-]{2,}/g) ?? [])].filter((w) => !STOP.has(w))
      const key = said.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ text: said, literals, words })
      if (out.length >= 12) return out
    }
  }
  return out
}

/**
 * The obligations a rewrite no longer carries. A rewrite that keeps the substance
 * may drop the word "must", so the comparison is on what the rule is about: every
 * literal must appear, and most of the rule's own words must still be there.
 */
export function lostObligations(kept: Obligation[], rewrite: string): Obligation[] {
  const low = rewrite.toLowerCase()
  return kept.filter((o) => {
    if (o.literals.some((t) => !low.includes(t))) return true
    if (!o.words.length) return false
    const keptWords = o.words.filter((w) => low.includes(w)).length
    return keptWords / o.words.length < 0.6
  })
}

/** Keep whole lines inside the budget, stopping at the first line that does not fit so the instruction keeps its order. */
export function trimToBudget(text: string, maxTokens: number): { text: string; dropped: number } {
  if (estimateTokens(text) <= maxTokens) return { text: text.trim(), dropped: 0 }
  const lines = text.split('\n')
  const kept: string[] = []
  let used = 0
  for (const line of lines) {
    const cost = estimateTokens(line) + (kept.length ? 1 : 0)
    if (used + cost > maxTokens) {
      if (kept.length) return { text: kept.join('\n').trim(), dropped: lines.length - kept.length }
      // A single paragraph over budget: cut it at a word boundary rather than
      // throwing away the whole rewrite.
      let cut = ''
      for (const word of line.split(/\s+/).filter(Boolean)) {
        if (estimateTokens(`${cut} ${word}`) > maxTokens) break
        cut = cut ? `${cut} ${word}` : word
      }
      return { text: cut.trim(), dropped: lines.length }
    }
    kept.push(line)
    used += cost
  }
  return { text: kept.join('\n').trim(), dropped: 0 }
}

export interface ImproveInput {
  title: string
  /** The owner's requirement, kept verbatim in the result. */
  description: string
  /** The acceptance criteria, also kept verbatim. */
  acceptance: string
  /** The model's rewrite, or null when none was produced. */
  improved?: string | null
  /** Why no rewrite came back, so the prompt and the log can say so. */
  note?: string
  maxTokens?: number
}

export interface ImproveResult {
  /** The requirement block to place in the task prompt. */
  text: string
  source: 'model' | 'local'
  tokens: number
  budget: number
  /** Obligations found in the original. */
  constraints: Obligation[]
  /** Obligations the rewrite dropped and this step put back. */
  restored: Obligation[]
  /** Lines over budget that were left out of the rewrite. */
  dropped: number
  /** One line the run log can carry: what the hop actually did. */
  summary: string
}

function cleanRewrite(raw: string): string {
  return raw
    .replace(/^```[a-z]*\n?/i, '')
    .replace(/```\s*$/i, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Build the requirement block. The original text is always present verbatim, so a
 * bad or missing rewrite can only add instruction, never remove a requirement.
 */
export function improveRequirement(input: ImproveInput): ImproveResult {
  const requested = input.maxTokens ?? DEFAULT_IMPROVE_BUDGET
  // A hand-edited or missing setting must not disable the cap.
  const budget = Math.max(80, Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : DEFAULT_IMPROVE_BUDGET)
  const description = input.description.trim()
  const acceptance = input.acceptance.trim()
  const constraints = hardConstraints(`${description}\n${acceptance}`)
  const rewrite = input.improved ? cleanRewrite(input.improved) : ''

  let refined = ''
  let restored: Obligation[] = []
  let dropped = 0
  let source: ImproveResult['source'] = 'local'
  let note = input.note ?? (input.improved === null || input.improved === undefined ? 'no rewrite was requested' : '')

  if (rewrite) {
    restored = lostObligations(constraints, rewrite)
    const carried = restored.length
      ? `\n\nConstraints carried from the original (keep them exactly):\n${restored.map((o) => `- ${o.text}`).join('\n')}`
      : ''
    // Judge the rewrite on its own: a restored constraint must not make a
    // one-word "rewrite" look substantial.
    const trimmed = trimToBudget(rewrite, budget)
    dropped = trimmed.dropped
    if (trimmed.text.length >= 20) {
      refined = carried ? `${trimmed.text}${carried}` : trimmed.text
      source = 'model'
    } else {
      note = 'the rewrite was too thin to use'
    }
  }

  if (!refined) {
    // Deterministic pass: name the obligations so the worker sees them as rules,
    // not as one more paragraph it may skim.
    const body = constraints.length
      ? constraints.map((o) => `- ${o.text}`).join('\n')
      : ''
    refined = body
      ? `Check each of these before you finish. The requirement above is the owner's own text; do not drop any of it:\n${body}`
      : ''
    if (!body) note = note || 'the requirement states no obligations to restate'
  }

  const text = [
    '## Requirement (verbatim: the owner\'s words, do not reinterpret or trim them)',
    description || '(the owner gave no description)',
    '',
    '## Acceptance criteria (verbatim)',
    acceptance || '(none stated)',
    refined ? `\n## Improved instructions\n${refined}` : ''
  ]
    .filter((part, i, all) => part !== '' || all[i - 1] !== '')
    .join('\n')
    .trim()

  const tokens = estimateTokens(text)
  const summary = [
    `Improved prompt for "${input.title}": ${source === 'model' ? 'model rewrite' : 'local constraint pass'}`,
    `${tokens} token requirement block, ${budget}-token rewrite budget`,
    `${constraints.length} obligation${constraints.length === 1 ? '' : 's'} kept`,
    restored.length ? `${restored.length} put back after the rewrite dropped them` : '',
    dropped ? `${dropped} line${dropped === 1 ? '' : 's'} over budget left out` : '',
    note ? `(${note})` : ''
  ]
    .filter(Boolean)
    .join(', ')

  return { text, source, tokens, budget, constraints, restored, dropped, summary }
}
