/**
 * R20 + R26: relevant skills only, ranked. A worker is offered the skills that
 * actually match its task, not every skill bound to its role. Ranking is BM25 over
 * the skill's name and description (the same maths as the project index), so a
 * match on a rare word beats a match on a word every skill uses, and a long
 * description cannot win by sheer volume.
 *
 * The scorer is an interface: a different ranker (a decision model, say) can be
 * passed in without touching the gate, the cap, or the caller.
 *
 * Pure, so the decision is testable without a store or a model.
 */

import type { SkillRecord } from '../../shared/types'
import { bm25, docOf, stemToken } from '../knowledge/bm25'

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
 * Spellings and names people use for the same thing. Without this a skill called
 * `threejs-webgl` never matches a task that says "three.js", because one token
 * is `threejs` and the other is `three`. Small and explicit on purpose: a
 * synonym list that grows quietly starts matching things nobody meant.
 */
const ALIASES: Record<string, string> = {
  threejs: 'three',
  navbar: 'navigation',
  nav: 'navigation',
  auth: 'authentication',
  a11y: 'accessibility'
}

/** Query-side words: lowercased, aliased, stemmed, function words and short ones dropped. */
function queryTokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .map((w) => ALIASES[w] ?? w)
    .filter((w) => w.length >= 4 && !STOP.has(w))
    .map(stemToken)
}

/** The same treatment for skill text, so both sides always stem alike. */
function docTokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .map((w) => ALIASES[w] ?? w)
    .filter((w) => w.length >= 2 && !STOP.has(w))
    .map(stemToken)
}

/** Longer than this, a description word is specific enough to stand on its own. */
const DISTINCTIVE_WORD = 6
/** How much a name token is worth against a description token, as repeated terms. */
const NAME_WEIGHT = 3

export interface SkillCandidate {
  id: string
  name: string
  description: string
}

/**
 * What a scorer sees: the task text and every candidate, in one call so it can weigh
 * the set. A score of 0 means "this skill does not fit", which is why the scorer owns
 * relevance as well as order: a ranker that knows synonyms can match where BM25
 * cannot.
 */
export interface SkillScorer {
  /** For the run log: which ranker decided. */
  id: string
  /** One score per candidate, same order. Higher is a better fit; equal scores are a tie. */
  score(task: string, skills: readonly SkillCandidate[]): number[]
}

/**
 * BM25 over each skill's name and description. A name token counts three times, so a
 * skill named for the thing still outranks one that merely mentions it. A skill that
 * fails `fits` scores 0, because BM25 alone would attach a playbook on one common word.
 */
export const bm25SkillScorer: SkillScorer = {
  id: 'bm25',
  score(task, skills) {
    const query = queryTokens(task)
    if (!query.length) return skills.map(() => 0)
    const appliable = skills.map((s) => fits(task, s))
    const docs = skills.map((s, i) => {
      if (!appliable[i]) return docOf([])
      const tokens = docTokens(s.description)
      for (let n = 0; n < NAME_WEIGHT; n++) tokens.push(...docTokens(`${s.id} ${s.name}`))
      return docOf(tokens)
    })
    const scores = bm25(query, docs)
    return appliable.map((ok, i) => (ok ? scores[i] : 0))
  }
}

/**
 * How well one skill fits: its BM25 score against the task on its own. Kept for the
 * single-skill question; `matchSkills` ranks the whole set together, which is where
 * idf can do its job.
 */
export function skillScore(taskText: string, skill: SkillCandidate, scorer: SkillScorer = bm25SkillScorer): number {
  return scorer.score(taskText, [skill])[0] ?? 0
}

/** Raw task words before stemming, so distinctiveness is judged on what was written. */
function taskWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).map((w) => ALIASES[w] ?? w).filter((w) => w.length >= 4 && !STOP.has(w))
}

/** Description stems that came from a six-letter-or-longer word. */
function distinctiveStems(description: string): Set<string> {
  const stems = new Set<string>()
  for (const raw of description.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    const word = ALIASES[raw] ?? raw
    if (word.length >= DISTINCTIVE_WORD && !STOP.has(word)) stems.add(stemToken(word))
  }
  return stems
}

/**
 * Whether a skill has earned its place, as opposed to merely sharing a word. A name
 * hit always counts. A description hit needs a distinctive (six-letter) word, so a
 * generic "page" or "test" in a playbook blurb cannot attach it to every task.
 * Length is measured before stemming: "spacing" is distinctive even though it stems
 * to "spac".
 */
function fits(taskText: string, skill: SkillCandidate): boolean {
  const task = taskWords(taskText)
  if (!task.length) return false
  const name = new Set(docTokens(`${skill.id} ${skill.name}`))
  const distinctive = distinctiveStems(skill.description)
  for (const word of task) {
    const token = stemToken(word)
    if (name.has(token)) return true
    if (word.length >= DISTINCTIVE_WORD && distinctive.has(token)) return true
  }
  return false
}

export interface SkillMatchInput {
  /** The task as the worker sees it: title, description and acceptance. */
  task: string
  /** The task's title. It says what the work is; a long description adds procedure words
   * ("read", "fix", "docs") that match unrelated skills, so the title weighs most. */
  title?: string
  /** Every installed skill. Blocked ones are filtered here, never by the caller. */
  skills: SkillRecord[]
  /** Ids forced onto every worker (MANDATORY_SKILLS). Not scored, not dropped. */
  mandatory?: readonly string[]
  /** Ids the owner or the role template bound to this worker. */
  bound?: Iterable<string>
  /**
   * The planner's own pick for this task, best first; it read the brief, so it decides and
   * nothing is scored. Empty when it did not say: the scorer decides then.
   */
  chosen?: readonly string[]
  /** The planner said that no installed skill fits this task. */
  noneFit?: boolean
  limit?: number
  /** The ranker. Defaults to BM25. */
  scorer?: SkillScorer
}

export interface SkillMatch {
  /** Best first: mandatory, then the rest by score. */
  picked: SkillRecord[]
  /** Enabled, unblocked skills the task did not match, by name. */
  unmatched: string[]
  /** Enabled skills refused by the scan or the owner, by name. */
  blocked: string[]
  /** Which ranker decided, for the run log. */
  scorer: string
}

/**
 * Choose the skills for one task. A mandatory skill is always in. A bound skill
 * must still fit: an owner binding says "this worker may use it", not "use it on
 * every task"; it only breaks a tie. Skills come back best first so the token
 * budget keeps the best one when it has to cut.
 */
/** A skill scoring under this share of the best match is noise, not a fit. */
export const RELATIVE_FLOOR = 0.4

/** Share of a skill's score that comes from the title once both are scaled to their best match. */
export const TITLE_WEIGHT = 0.65

function blendTitle(title: number[], full: number[]): number[] {
  const best = (xs: number[]) => Math.max(0, ...xs.filter(Number.isFinite))
  const t = best(title)
  const f = best(full)
  // A title that matches nothing says nothing: keep the full-text ranking as it was.
  if (!t) return full
  return full.map((v, i) => {
    const fi = Number.isFinite(v) && v > 0 && f ? v / f : 0
    const ti = Number.isFinite(title[i]) && title[i] > 0 ? title[i] / t : 0
    return TITLE_WEIGHT * ti + (1 - TITLE_WEIGHT) * fi
  })
}

export function matchSkills(input: SkillMatchInput): SkillMatch {
  const mandatory = new Set(input.mandatory ?? [])
  const bound = new Set(input.bound ?? [])
  const limit = Number.isFinite(input.limit) && (input.limit as number) > 0 ? Math.floor(input.limit as number) : MAX_TASK_SKILLS
  const asked = input.scorer ?? bm25SkillScorer

  const always: SkillRecord[] = []
  const candidates: SkillRecord[] = []
  const blocked: string[] = []

  for (const skill of input.skills) {
    if (mandatory.has(skill.id)) {
      always.push(skill)
      continue
    }
    if (skillBlocked(skill)) {
      blocked.push(skill.name)
      continue
    }
    candidates.push(skill)
  }

  const chosen = (input.chosen ?? []).flatMap((id) => candidates.filter((s) => s.id === id))
  if (chosen.length || input.noneFit) return { picked: [...always, ...chosen].slice(0, limit), unmatched: [], blocked, scorer: 'the planner' }

  // The scorer decides both relevance (a score above 0) and order, so a ranker that
  // knows synonyms can match where BM25 cannot. A ranker that throws must not cost
  // the worker its skills, so the default scores instead and the log says so.
  let scorer = asked
  const scoreWith = (text: string) => {
    try {
      return scorer.score(text, candidates)
    } catch {
      scorer = bm25SkillScorer
      return bm25SkillScorer.score(text, candidates)
    }
  }
  let scores = scoreWith(input.task)
  if (input.title?.trim()) scores = blendTitle(scoreWith(input.title), scores)

  const unmatched: string[] = []
  const ranked: Array<{ skill: SkillRecord; score: number; bound: boolean }> = []
  candidates.forEach((skill, i) => {
    const score = Number.isFinite(scores[i]) && scores[i] > 0 ? scores[i] : 0
    if (score > 0) ranked.push({ skill, score, bound: bound.has(skill.id) })
    else unmatched.push(skill.name)
  })
  ranked.sort((a, b) => b.score - a.score || Number(b.bound) - Number(a.bound) || a.skill.name.localeCompare(b.skill.name))
  // One shared word is enough for a score above 0: a three.js perf task once got
  // netlify-functions and rag-anything. A skill must come near the best match to be offered.
  const floor = (ranked[0]?.score ?? 0) * RELATIVE_FLOOR
  const kept = ranked.filter((r) => r.score >= floor)
  for (const r of ranked) if (r.score < floor) unmatched.push(r.skill.name)

  const picked = [...always, ...kept.map((r) => r.skill)].slice(0, limit)
  return { picked, unmatched, blocked, scorer: scorer.id }
}
