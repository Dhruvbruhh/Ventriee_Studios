/**
 * R20: relevant skills only. A worker is offered the skills that actually match its
 * task, not every skill bound to its role. Matching is by name and description
 * against the task text; a blocked or switched-off skill is never a candidate, and
 * the result is capped so one huge task cannot attach the whole registry. The
 * context compiler still owns the token budget.
 *
 * Pure, so the decision is testable without a store or a model.
 */

import type { SkillRecord } from '../shared/types'

/** Hard ceiling on skills per task, whatever the task text says. */
export const MAX_TASK_SKILLS = 6

/**
 * A skill the scan refused, or that the owner switched off, is never offered.
 * Reads the stored report rather than trusting the `enabled` flag alone, because a
 * report can land after the flag was last written.
 */
export function skillBlocked(skill: Pick<SkillRecord, 'enabled' | 'scan'>): boolean {
  if (!skill.enabled) return true
  const scan = skill.scan
  return !!scan && (scan.recommendation === 'DO NOT INSTALL' || scan.severity === 'CRITICAL')
}

/** Function words only: they would make every skill look relevant to every task. */
const STOP = new Set([
  'and', 'are', 'but', 'can', 'did', 'does', 'for', 'from', 'has', 'have', 'into', 'its',
  'not', 'our', 'out', 'own', 'per', 'the', 'their', 'them', 'then', 'there', 'these',
  'they', 'this', 'that', 'than', 'via', 'was', 'were', 'what', 'when', 'where', 'which',
  'who', 'why', 'will', 'with', 'you', 'your', 'use', 'using', 'used', 'only', 'also',
  'must', 'should', 'would', 'could', 'each', 'any', 'all', 'one', 'two', 'more', 'most',
  'some', 'such', 'very', 'just', 'like', 'about', 'shall', 'may', 'been', 'being',
  'add', 'adds', 'make', 'makes', 'need', 'needs', 'want', 'wants', 'able', 'same'
])

/**
 * Spellings people use for the same thing. Without this a skill called
 * `threejs-webgl` never matches a task that says "three.js", because one token
 * is `threejs` and the other is `three`. Small and explicit on purpose: a
 * synonym list that grows quietly starts matching things nobody meant.
 */
const ALIASES: Record<string, string> = { threejs: 'three' }

/** Words of four or more characters, lowercased, aliased, split on anything not a letter or digit. */
function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .map((w) => ALIASES[w] ?? w)
    .filter((w) => w.length >= 4 && !STOP.has(w))
}

/** tests/test, pages/page: one trailing plural s is not a different word. */
const stem = (w: string) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w)

/**
 * How well a skill fits: a task word in the skill's name is worth 3, in its
 * description 1. A name hit alone is enough. A description hit only counts for a
 * long word (six characters or more), so a generic "page" or "test" in a playbook
 * blurb cannot attach it to every task.
 * shortcut: word overlap and length, no embeddings; upgrade if picks turn noisy.
 */
export function skillScore(taskText: string, skill: { id: string; name: string; description: string }): number {
  return skillFit(taskText, skill).score
}

/** Longer than this, a description word is specific enough to stand on its own. */
const DISTINCTIVE_WORD = 6

function skillFit(taskText: string, skill: { id: string; name: string; description: string }): { score: number; fits: boolean } {
  const set = (text: string) => new Set(words(text).map(stem))
  const task = set(taskText)
  if (!task.size) return { score: 0, fits: false }
  const name = set(`${skill.id} ${skill.name}`)
  const description = set(skill.description)
  let score = 0
  let fits = false
  for (const word of task) {
    if (name.has(word)) {
      score += 3
      fits = true
    } else if (description.has(word)) {
      score += 1
      if (word.length >= DISTINCTIVE_WORD) fits = true
    }
  }
  return { score, fits }
}

export interface SkillMatchInput {
  /** The task as the worker sees it: title, description and acceptance. */
  task: string
  /** Every installed skill. Blocked ones are filtered here, never by the caller. */
  skills: SkillRecord[]
  /** Ids forced onto every worker (MANDATORY_SKILLS). Not scored, not dropped. */
  mandatory?: readonly string[]
  /** Ids the owner bound to this worker or the planner named for this task. */
  bound?: Iterable<string>
  limit?: number
}

export interface SkillMatch {
  /** Best first: bound skills, then the rest by score. */
  picked: SkillRecord[]
  /** Enabled, unblocked skills the task did not match, by name. */
  unmatched: string[]
  /** Enabled skills refused by the scan or the owner, by name. */
  blocked: string[]
}

/**
 * Choose the skills for one task. A mandatory skill is always in. A bound skill
 * must still match: an owner binding says "this worker may use it", not "use it on
 * every task". Skills come back best first so the token budget keeps the best one
 * when it has to cut.
 */
export function matchSkills(input: SkillMatchInput): SkillMatch {
  const mandatory = new Set(input.mandatory ?? [])
  const bound = new Set(input.bound ?? [])
  const limit = Number.isFinite(input.limit) && (input.limit as number) > 0 ? Math.floor(input.limit as number) : MAX_TASK_SKILLS

  const scored: Array<{ skill: SkillRecord; score: number; bound: boolean; mandatory: boolean }> = []
  const unmatched: string[] = []
  const blocked: string[] = []

  for (const skill of input.skills) {
    if (mandatory.has(skill.id)) {
      scored.push({ skill, score: Number.MAX_SAFE_INTEGER, bound: true, mandatory: true })
      continue
    }
    if (skillBlocked(skill)) {
      blocked.push(skill.name)
      continue
    }
    const isBound = bound.has(skill.id)
    const fit = skillFit(input.task, skill)
    if (!fit.fits) {
      unmatched.push(skill.name)
      continue
    }
    // A binding breaks a tie but never beats a real name hit from an unbound skill.
    scored.push({ skill, score: fit.score + (isBound ? 1 : 0), bound: isBound, mandatory: false })
  }

  scored.sort((a, b) => b.score - a.score || Number(b.bound) - Number(a.bound) || a.skill.name.localeCompare(b.skill.name))
  return { picked: scored.slice(0, limit).map((s) => s.skill), unmatched, blocked }
}
