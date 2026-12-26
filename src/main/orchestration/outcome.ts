/** Owner-facing outcome report when a run finishes (W49). Pure text, easy to test. */

export interface OutcomeTask {
  title: string
  status: string
  /** Marked for a second model's review, and what came of it. */
  verify?: boolean
  review?: string
}

export interface OutcomeInput {
  ended: 'done' | 'paused' | 'stopped'
  failed: OutcomeTask[]
  done: OutcomeTask[]
  skipped: string[]
  /** What only the owner can supply before the result fully works. */
  needs?: string[]
  /** Where the owner can see the result: a preview URL or the project folder. */
  where: string
  /** R11: forecast against what the run actually cost, so the estimate is checkable. */
  forecast?: string | null
  /** R18: what the post-delivery check-and-repair pass found. */
  repair?: string | null
  /** Checks that fail after every repair round. A run with any of these is not called complete. */
  stillFailing?: string[]
  /** False when the last check of the finished project found something that blocks it. */
  ready?: boolean
  /** R21: the read-only background checks, summarised for the chat rather than a new screen. */
  checks?: string | null
}

const CAP = 6

/** The "OWNER MUST:" lines in workers' answers, once each. The prompt's own example is not one. */
export function ownerNeeds(text: string): string[] {
  const found = [...text.matchAll(/^[\s>*_-]*OWNER MUST:[*_\s]*([^\s<].{5,})$/gm)].map((m) => m[1].replace(/[\s*_]+$/, '').slice(0, 500))
  return [...new Set(found)].slice(0, 10)
}

/**
 * A task that asks for a check, not a change. Finding nothing to fix is a result, so no changed
 * files must not fail it: it once did, and the retry left a security report among a site's public pages.
 */
export function onlyChecks(task: { title: string; description: string }): boolean {
  return /^\W*(re-?)?(review|verify|audit|check|inspect|validate)\b/i.test(task.title) || /\bwithout (changing|editing|modifying) (any |the )?(files?|code)\b/i.test(task.description)
}

/** One dense message: what was built, how to see it, what needs attention. */
export function outcomeReport(input: OutcomeInput): string {
  const lines: string[] = []
  if (input.failed.length) {
    lines.push(`Run finished with ${input.failed.length} unfinished task${input.failed.length === 1 ? '' : 's'}: ${input.failed.map((t) => t.title).join('; ')}`)
  } else if (input.ended === 'stopped') {
    lines.push('Run stopped before every task was done.')
  } else if (input.ended === 'paused') {
    lines.push('Run paused: every remaining task belongs to a paused worker.')
  } else if (input.stillFailing?.length) {
    lines.push(`Every task was done, but the finished project still fails ${input.stillFailing.length} check${input.stillFailing.length === 1 ? '' : 's'}, so it is not finished.`)
  } else if (input.ready === false) {
    lines.push('Every task was done, but the last check of the finished project found a problem. It is named at the end.')
  } else {
    lines.push('Run complete. Every task passed its evidence check.')
  }

  if (input.done.length) {
    const titles = input.done.slice(0, CAP).map((t) => t.title).join('; ')
    lines.push(`\nWhat was built (${input.done.length}): ${titles}${input.done.length > CAP ? `; +${input.done.length - CAP} more` : ''}`)
  }
  const unread = input.done.filter((t) => t.verify && /^Evidence pass only/.test(t.review ?? ''))
  if (unread.length) lines.push(`\nNot reviewed by a second model, because the review could not run: ${unread.map((t) => t.title).join('; ')}. The automatic checks passed. Ask me to review ${unread.length === 1 ? 'it' : 'them'} again before real use.`)
  if (input.where) lines.push(`\nSee it: ${input.where}`)
  if (input.needs?.length) lines.push(`\nNeeds you before it fully works:\n${input.needs.map((need) => `- ${need}`).join('\n')}`)
  if (input.skipped.length) lines.push(`\nSkipped: ${input.skipped.join('; ')}`)
  if (input.forecast) lines.push(`\n${input.forecast}`)
  if (input.repair) lines.push(`\n${input.repair}`)
  if (input.checks) lines.push(`\n${input.checks}`)
  return lines.join('\n')
}
