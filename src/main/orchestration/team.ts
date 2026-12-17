import type { Difficulty, ReasoningEffort } from '../../shared/types'
import { MANDATORY_SKILLS } from './roles'

/**
 * A specialist the planner asked for that this project does not have yet: the
 * roster is decided from the brief, not only from the catalogue. Validated here
 * so an untrusted model answer can never invent a worker with no instructions,
 * an unsafe role key or a skill that is not installed.
 */
export interface TeamMember {
  role: string
  name: string
  title: string
  /** What this agent is here to achieve, in one line. */
  objective?: string
  instructions: string
  skills: string[]
  /** Model tier the planner asked for. The router still picks the concrete model. */
  tier: Difficulty
  writesCode: boolean
  /** Tries per task before the Conductor steps in; absent means the normal three. */
  tries?: number
}

/** More than a handful of new specialists in one plan means the plan is padded. */
export const MAX_NEW_ROLES = 8

const SLUG = /^[a-z][a-z0-9-]{1,39}$/

/** Reasoning effort a member's tier asks for; which model serves it is still routing's job. */
export function reasoningFor(tier: Difficulty): ReasoningEffort {
  return tier === 'low' ? 'low' : tier === 'high' ? 'high' : 'auto'
}

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

/**
 * Keep only usable new roles from a plan's `team` array: valid key, not one the
 * project already has, real instructions, installed skills only. Order and names
 * are preserved; anything doubtful is dropped rather than guessed at.
 */
export function checkTeam(raw: unknown, knownRoles: string[], skillIds: string[]): TeamMember[] {
  if (!Array.isArray(raw)) return []
  const known = new Set(knownRoles)
  const installed = new Set(skillIds)
  const seen = new Set<string>()
  const out: TeamMember[] = []
  for (const entry of raw.slice(0, 12)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const r = entry as Record<string, unknown>
    const role = text(r.role, 40).toLowerCase()
    if (!SLUG.test(role) || role === 'orchestrator' || known.has(role) || seen.has(role)) continue
    const title = text(r.title, 80)
    const instructions = text(r.instructions, 4000)
    if (!title || instructions.length < 20) continue
    const name = text(r.name, 60) || title.split(' ')[0] || role
    const tier = String(r.tier).toLowerCase()
    const picked = Array.isArray(r.skills)
      ? r.skills.filter((s): s is string => typeof s === 'string' && installed.has(s)).slice(0, 3)
      : []
    seen.add(role)
    out.push({
      role,
      name,
      title,
      ...(text(r.objective, 300) ? { objective: text(r.objective, 300) } : {}),
      instructions,
      skills: [...new Set([...MANDATORY_SKILLS, ...picked])],
      tier: tier === 'low' || tier === 'high' ? tier : 'medium',
      writesCode: r.writesCode !== false,
      ...([1, 2].includes(Number(r.tries)) ? { tries: Number(r.tries) } : {})
    })
    if (out.length >= MAX_NEW_ROLES) break
  }
  return out
}
