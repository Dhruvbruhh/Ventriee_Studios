/**
 * R15: the context compiler. Before a model call, everything a worker could use is
 * assembled once, cut to one token budget, and handed over as a single package:
 * decisions already made, project memory, the skills that fit, and the code the
 * index judged relevant. The task itself is counted but never trimmed, because it
 * is the owner's own text (R14 keeps it verbatim elsewhere in the prompt).
 *
 * The compiler is pure: it takes prepared parts and returns text plus what it had
 * to leave out. A model switch reuses the same package, so the new model does not
 * reread the project.
 */

import { estimateTokens, trimToBudget } from './promptImprove'
import type { MemoryDoc } from '../../shared/types'

/** Roughly 24k characters of supporting context. The task text is counted inside it. */
export const DEFAULT_CONTEXT_BUDGET = 6000

/** Files whose whole point is a settled decision, so they outrank ordinary memory. */
const DECISION = /(?:^|\/)(?:decisions|architecture)\.md$/i

/** A doc or code block smaller than this is not worth a partial cut. */
const MIN_KEPT_TOKENS = 60

const SKILL_DESCRIPTION_CHARS = 240

export interface ContextSkill {
  name: string
  description: string
  path: string
}

export interface ContextCode {
  path: string
  score: number
  text: string
}

export interface CompileInput {
  /** The dispatched work. Counted against the budget, never trimmed. */
  task: string
  /** Already ranked by MemoryService.retrieve. */
  memory?: MemoryDoc[]
  skills?: ContextSkill[]
  code?: ContextCode[]
  budget?: number
}

export interface ContextPackage {
  /** The supporting blocks, ready to place in a prompt. Empty when nothing was retrieved. */
  text: string
  /** The skills that fit the budget; a dropped skill is named in `dropped`. */
  skills: ContextSkill[]
  tokens: number
  budget: number
  /** Tokens per section after trimming. `task` is the requirement, counted not stored. */
  sections: { task: number; decisions: number; memory: number; skills: number; code: number }
  /** Files and skills left out for budget, by name, so the run log can say so. */
  dropped: string[]
  /** True when the task alone does not fit: the package then carries nothing else. */
  overBudget: boolean
}

function usableBudget(budget: number | undefined): number {
  // A missing, zero, negative or non-finite budget must not mean "no cap".
  return Number.isFinite(budget) && (budget as number) > 0 ? Math.round(budget as number) : DEFAULT_CONTEXT_BUDGET
}

const memoryBlock = (doc: MemoryDoc) =>
  `<memory path="${doc.path}" confidence="${doc.confidence.toFixed(2)}">\n${doc.body.trim()}\n</memory>`

const codeBlock = (file: ContextCode) => `// ${file.path}  (relevance ${file.score})\n${file.text.trim()}\n`

const skillLine = (skill: ContextSkill) =>
  `- ${skill.name}: ${skill.description.slice(0, SKILL_DESCRIPTION_CHARS)} (${skill.path})`

/** Share of the context general memory may fill when the task has code to show. */
export const MEMORY_SHARE = 0.4

export function compileContext(input: CompileInput): ContextPackage {
  const budget = usableBudget(input.budget)
  const sections = { task: 0, decisions: 0, memory: 0, skills: 0, code: 0 }
  const dropped: string[] = []
  sections.task = estimateTokens(input.task)
  let left = budget - sections.task
  const overBudget = left <= 0

  // Decisions first: a new model must not re-litigate what is already settled.
  const memory = input.memory ?? []
  const groups: Array<[MemoryDoc[], 'decisions' | 'memory']> = [
    [memory.filter((doc) => DECISION.test(doc.path)), 'decisions'],
    [memory.filter((doc) => !DECISION.test(doc.path)), 'memory']
  ]

  // Skills are one short line each and were matched to this task; memory is general.
  // Held back before memory is packed, so a long memory can no longer push them out.
  const skillReserve = Math.min(Math.max(0, left), (input.skills ?? []).reduce((n, skill) => n + estimateTokens(skillLine(skill)), 0))
  left -= skillReserve

  const decisionBlocks: string[] = []
  const memoryBlocks: string[] = []
  // General memory may take at most MEMORY_SHARE of what is left when there is code to show:
  // a worker that never sees the file it edits does worse than one missing an old note.
  const memoryCap = input.code?.length ? Math.floor(left * MEMORY_SHARE) : left
  for (const [docs, bucket] of groups) {
    for (const doc of docs) {
      const room = bucket === 'memory' ? Math.min(left, memoryCap - sections.memory) : left
      if (room <= 0) {
        dropped.push(doc.path)
        continue
      }
      const block = memoryBlock(doc)
      const cost = estimateTokens(block)
      let kept = block
      if (cost > room) {
        if (room < MIN_KEPT_TOKENS) {
          dropped.push(doc.path)
          continue
        }
        kept = trimToBudget(block, room).text
      }
      const spent = estimateTokens(kept)
      if (!kept.trim() || spent > room) {
        dropped.push(doc.path)
        continue
      }
      left -= spent
      sections[bucket] += spent
      // A cut doc says so, so the worker never takes half a note as the whole of it.
      const rendered = kept === block ? kept : `${kept}\n[trimmed to fit the context budget; read ${doc.path} in full if it matters]`
      if (bucket === 'decisions') decisionBlocks.push(rendered)
      else memoryBlocks.push(rendered)
    }
  }

  left += skillReserve
  const keptSkills: ContextSkill[] = []
  for (const skill of input.skills ?? []) {
    const cost = estimateTokens(skillLine(skill))
    if (cost > left) {
      dropped.push(skill.path)
      continue
    }
    left -= cost
    sections.skills += cost
    keptSkills.push(skill)
  }

  const codeBlocks: string[] = []
  for (const file of input.code ?? []) {
    if (left <= 0) {
      dropped.push(file.path)
      continue
    }
    const block = codeBlock(file)
    const cost = estimateTokens(block)
    let kept = block
    if (cost > left) {
      if (left < MIN_KEPT_TOKENS) {
        dropped.push(file.path)
        continue
      }
      kept = trimToBudget(block, left).text
    }
    const spent = estimateTokens(kept)
    if (!kept.trim() || spent > left) {
      dropped.push(file.path)
      continue
    }
    left -= spent
    sections.code += spent
    codeBlocks.push(kept)
  }

  const parts = [
    decisionBlocks.length ? `### Decisions already made\n${decisionBlocks.join('\n\n')}` : '',
    memoryBlocks.length ? `### Project memory\n${memoryBlocks.join('\n\n')}` : '',
    codeBlocks.length ? `### Relevant code in the workspace\n${codeBlocks.join('\n')}` : ''
  ].filter(Boolean)

  return {
    text: parts.join('\n\n'),
    skills: keptSkills,
    tokens: sections.task + sections.decisions + sections.memory + sections.skills + sections.code,
    budget,
    sections,
    dropped,
    overBudget
  }
}

/** One run-log line: what the package holds, and what it had to leave out. */
export function contextLine(pkg: ContextPackage): string {
  const counts = `task ${pkg.sections.task}, decisions ${pkg.sections.decisions}, memory ${pkg.sections.memory}, skills ${pkg.sections.skills}, code ${pkg.sections.code}`
  if (pkg.overBudget) {
    return `Context over budget: the task alone is ${pkg.sections.task} of ${pkg.budget} tokens, so no memory, skills or code were added.`
  }
  const dropped = pkg.dropped.length ? `; left out for budget: ${pkg.dropped.slice(0, 6).join(', ')}${pkg.dropped.length > 6 ? ` and ${pkg.dropped.length - 6} more` : ''}` : ''
  return `Context: ${pkg.tokens} of ${pkg.budget} tokens (${counts})${dropped}`
}
