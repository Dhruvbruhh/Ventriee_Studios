import { parsePlanAnswer, type Plan } from './planner'
import type { TeamMember } from './team'
import type { Difficulty } from '../../shared/types'

/**
 * The part of an agent's life after the plan: a worker asks for help, or gets stuck, and the
 * Conductor decides whether another agent is worth it. Pure: the orchestrator runs the model
 * and changes the team, these functions only write the question and check the answer.
 */

/** Tasks one run may add on top of its plan. Every one costs a model run. */
export const MAX_ADDED_TASKS = 10
/** An agent added on request may ask too, but not for ever: plan, helper, helper's helper. */
export const MAX_DEPTH = 2
export const MAX_TRIES = 3

/** What each model tier may spend before the Conductor looks at the work again. */
export const TIER_LIMITS: Record<Difficulty, { budgetUsd: number; maxMinutes: number }> = {
  low: { budgetUsd: 1, maxMinutes: 15 },
  medium: { budgetUsd: 3, maxMinutes: 30 },
  high: { budgetUsd: 5, maxMinutes: 60 }
}

export interface AgentRequest { title: string; why: string }

/** How a worker asks. It is part of every worker's prompt, so keep it short. */
export const REQUEST_HELP = `If the work turns out to need a specialist job that is not yours and no teammate covers it, do your own part first, then add this block to your final answer:
=== REQUEST AGENT: <specialist title> ===
What they must deliver, and the facts you found that they need.
=== END REQUEST ===
The Conductor decides whether to create that agent. Never ask for work you can do yourself, for a review, or for something the owner did not ask for. Most tasks need no request.`

/** The requests in a worker's answer. The prompt's own example, echoed back, is not one. */
export function parseAgentRequests(text: string): AgentRequest[] {
  return [...text.matchAll(/=== REQUEST AGENT: ([^=\n]{2,80}?) ===\r?\n([\s\S]*?)=== END REQUEST ===/g)]
    .map((m) => ({ title: m[1].trim(), why: m[2].trim().slice(0, 1500) }))
    .filter((r) => r.why.length >= 20 && !r.title.startsWith('<'))
    .slice(0, 3)
}

export interface DecisionInput {
  brief: string
  /** "role (Title): doing what" lines. */
  team: string
  /** "[status] title (role)" lines. */
  tasks: string
  task: { title: string; description: string; acceptance: string; role: string }
  /** What the worker reported, or why its tries failed. */
  report: string
  requests: AgentRequest[]
  /** How many tasks may still be added to this run. */
  room: number
}

export function decisionPrompt(input: DecisionInput): string {
  const stuck = !input.requests.length
  return `You are the Conductor of a software project that is being built right now. Decide what happens next. Respond with JSON only.

Goal of the project: ${input.brief.slice(0, 1500)}

Agents:
${input.team}

Tasks:
${input.tasks}

${stuck ? `This task used all its tries and failed` : `The agent on this task asks for more agents`}:
Title: ${input.task.title} (${input.task.role})
${input.task.description.slice(0, 1200)}
Acceptance: ${input.task.acceptance}

${stuck ? 'Why it failed' : 'What it reported'}:
${input.report.slice(0, 1500)}
${stuck ? '' : `\nRequested:\n${input.requests.map((r) => `- ${r.title}: ${r.why}`).join('\n')}\n`}
Rules:
- An agent costs a model run. Approve only when the goal cannot be reached well without the work. Decline what is already planned, done, or nice to have.
- Give the work to an agent that already exists when one fits: use its role key. Merge requests that one agent can do.
- Only when none fits, add a specialist to "team", with instructions written for this project, and use its role key in "tasks".
- At most ${input.room} new tasks. Each description is complete on its own: the new agent has not seen this conversation.
- dependsOn only names keys of the new tasks. ${stuck
    ? 'New tasks run before the failed task is tried again; leave "tasks" empty when it only needs another approach. "role" is who tries it again, "instruction" is what to do differently this time. Decline when only the owner can solve it (a missing key, an account, a decision).'
    : 'They start after the requesting task, and tasks that waited for it also wait for them.'}

JSON shape:
{"decision":"approve","reason":"one line for the owner",${stuck ? '"role":"role-key","instruction":"...",' : ''}"team":[{"role":"payments","name":"Pia","title":"Payments Engineer","objective":"...","instructions":"...","tier":"medium","writesCode":true,"skills":[]}],"tasks":[{"key":"t1","title":"...","description":"...","acceptance":"...","role":"payments","phase":"build","difficulty":"medium","verify":false,"dependsOn":[]}]}
To refuse: {"decision":"decline","reason":"one line for the owner"}`
}

export interface Decision {
  approve: boolean
  reason: string
  plan: Plan | null
  team: TeamMember[]
  /** Who tries a failed task again; '' keeps the same agent. */
  role: string
  instruction: string
}

/** Null when the answer is not a decision, so the caller changes nothing. */
export function parseDecision(raw: string, roles: string[], skillIds: string[], tailorable: string[] = []): Decision | null {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const json = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
    if (json.decision !== 'approve' && json.decision !== 'decline') return null
    const approve = json.decision === 'approve'
    // A placeholder task carries the team through the plan parser when there is no new task.
    const hasTasks = Array.isArray(json.tasks) && json.tasks.length > 0
    const plan = approve ? parsePlanAnswer(JSON.stringify(hasTasks ? json : { ...json, tasks: [{ title: '-', role: json.role }] }), roles, skillIds, tailorable) : null
    const team = plan?.team ?? []
    const role = String(json.role ?? '').trim().toLowerCase()
    return {
      approve,
      reason: String(json.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || 'No reason given',
      plan: hasTasks ? plan : null,
      team,
      role: roles.includes(role) || team.some((m) => m.role === role) ? role : '',
      instruction: String(json.instruction ?? '').trim().slice(0, 1500)
    }
  } catch {
    return null
  }
}

/** Created only when a task needs checking and the project has no reviewer of its own. */
export const REVIEWER: TeamMember = {
  role: 'reviewer',
  name: 'Reviewer',
  title: 'Independent Reviewer',
  objective: 'Check finished work that someone else did, before anything builds on it.',
  instructions: 'You check work that another agent did. You did not write it and you do not change it. Open the changed files, compare them with the acceptance criteria one by one, and look for wrong logic, missing cases and security holes. Fail work only for a real problem, and name the file and what is wrong. Never pass something you could not read.',
  skills: [],
  tier: 'high',
  writesCode: false
}
