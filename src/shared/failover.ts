/**
 * Model failover: when a routed model hard-fails, say why, and hand the next model
 * the work the failed one already finished instead of starting the task over.
 *
 * Pure functions so the orchestrator and tests share one definition.
 */

export type FailureKind =
  | 'rate_limit'
  | 'quota'
  | 'context'
  | 'auth'
  | 'model_missing'
  | 'outage'
  | 'timeout'
  | 'unknown'

export interface Failure {
  kind: FailureKind
  /** One plain sentence for logs and the owner. */
  label: string
}

/** Said of a free allowance or a plan that comes back by itself. */
export const LIMIT_REACHED = 'it reached its limit for now'

// Order matters: a 429 body often mentions "quota", and quota wins only when it is not a rate limit.
const RULES: Array<[FailureKind, RegExp, string]> = [
  ['quota', /usage limit|hit your limit/i, LIMIT_REACHED],
  ['context', /context (length|window)|maximum context|prompt is too long|too many tokens|reduce the length|context_length_exceeded/i, 'the prompt was larger than its context window'],
  ['quota', /insufficient_quota|quota|credit|billing|payment required|\b402\b|exceeded your current/i, 'its account is out of quota or credit'],
  ['rate_limit', /\b429\b|rate.?limit|too many requests|slow down/i, 'it was rate limited'],
  ['auth', /\b401\b|\b403\b|unauthori[sz]ed|forbidden|invalid.{0,12}(api.?key|token)|authentication/i, 'its key was rejected'],
  ['model_missing', /model.{0,40}(not found|does not exist|not available|unknown)|no such model|\b404\b/i, 'the model is not available on this provider'],
  ['outage', /\b5\d\d\b|overloaded|service unavailable|bad gateway|internal server error|ECONNREFUSED|ENOTFOUND|ECONNRESET|fetch failed|network/i, 'the provider is down or unreachable'],
  ['timeout', /time(d)? ?out|timeout|stalled|went silent|ETIMEDOUT/i, 'it timed out']
]

export function classifyFailure(error: string | undefined | null): Failure {
  const text = error ?? ''
  // A quota message that is really a per-minute limit is a rate limit, not an empty account.
  if (/\b429\b|rate.?limit|too many requests/i.test(text) && !/insufficient_quota|billing|credit/i.test(text)) {
    return { kind: 'rate_limit', label: 'it was rate limited' }
  }
  for (const [kind, re, label] of RULES) if (re.test(text)) return { kind, label }
  return { kind: 'unknown', label: 'the engine reported an error' }
}

const PLAIN: Record<Exclude<FailureKind, 'unknown'>, string> = {
  quota: 'The AI has reached its limit for now. Wait about 30 minutes, then try again.',
  rate_limit: 'The AI is getting too many requests right now. Wait a few minutes, then try again.',
  auth: 'The AI service did not accept your key. Open the setup guide and paste a new one.',
  outage: 'I could not reach the AI. Check your internet, then try again.',
  timeout: 'The AI took too long to answer. Try again.',
  context: 'That was too much for the AI to read at once. Try again with a shorter message.',
  model_missing: 'The AI model you were using is not available any more. Pick another one in Settings.'
}

/** What went wrong and what to do next, for someone who has never seen an error code. An unknown error keeps its own words. */
export function plainFailure(error: string | undefined | null): string {
  const { kind } = classifyFailure(error)
  return kind === 'unknown' ? `Something went wrong: ${(error ?? '').trim() || 'no reason was given'}` : PLAIN[kind]
}

/** Complete `=== FILE: path === ... === END FILE ===` blocks in a (possibly cut off) answer. */
export function finishedFileBlocks(text: string): Array<{ path: string; block: string }> {
  const out: Array<{ path: string; block: string }> = []
  const re = /^=+\s*FILE:\s*(.+?)\s*=+\s*\n[\s\S]*?^=+\s*END FILE\s*=*\s*$/gim
  for (const m of text.matchAll(re)) out.push({ path: m[1]!.trim(), block: m[0] })
  return out
}

/**
 * The prompt for the next model after a hard failure, plus the finished work to keep.
 * `carry` is prepended to the next model's answer so finished files are delivered once.
 */
export function handoff(
  base: string,
  from: { model: string; error?: string | null; partial: string }
): { prompt: string; carry: string; failure: Failure } {
  const failure = classifyFailure(from.error)
  const done = finishedFileBlocks(from.partial)
  const carry = done.map((d) => d.block).join('\n\n')
  const doneList = done.length
    ? `It had already finished these files, which the studio keeps: ${done.map((d) => d.path).join(', ')}. Do not send them again; send only the files still missing, then finish the task.`
    : 'It had not finished any file, so do the whole task.'
  const prompt = `${base}

## Handoff from another model

You are taking over this task. The previous model (${from.model}) stopped because ${failure.label}. ${doneList}`
  return { prompt, carry, failure }
}
