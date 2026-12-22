import type { PlannedTask } from './planner'

/**
 * §8/R11 pre-run cost forecast. Two jobs:
 *
 * 1. Price the plan from what this studio's past tasks actually cost per role.
 *    Nothing is invented: a role with no recorded history is named as unknown,
 *    never priced, and with no history at all there is no estimate. Providers
 *    here publish a free flag but no rate card, so an unpriced task reads as
 *    unknown, never as $0.
 * 2. Compare that forecast with what is left of today's daily and project
 *    budgets before dispatch, and refuse the run when the priced part alone
 *    already exceeds the room left. Unknown tasks count as 0, so they can never
 *    *prove* an overshoot; the per-task cap check in the run loop still stops them.
 */

export interface RoleCostStat {
  role: string
  avgCostUsd: number
  samples: number
}

/** What may still be spent today; a cap of 0 is off. */
export interface BudgetHeadroom {
  dailyBudgetUsd: number
  projectBudgetUsd: number
  spentTodayUsd: number
  spentTodayProjectUsd: number
}

export interface PlanForecast {
  /** Sum of the priced tasks; null when not one could be priced. */
  estimatedUsd: number | null
  samples: number
  unknownRoles: string[]
  /** Owner-facing text for the plan card and the run note. */
  text: string
  /** Why the plan must not start, or null. */
  refusal: string | null
}

const money = (n: number) => `$${n.toFixed(2)}`
/** Money is cents: averages sum to sub-cent noise that must not decide a refusal. */
const cents = (n: number) => Math.round(n * 100) / 100
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

export function forecastPlan(
  tasks: ReadonlyArray<{ role: string }>,
  stats: RoleCostStat[],
  budget?: BudgetHeadroom
): PlanForecast {
  const byRole = new Map(stats.map((s) => [s.role, s]))
  let estimatedUsd: number | null = null
  const unknownRoles: string[] = []
  for (const task of tasks) {
    const stat = byRole.get(task.role)
    if (stat && stat.samples > 0) estimatedUsd = cents((estimatedUsd ?? 0) + stat.avgCostUsd)
    else if (!unknownRoles.includes(task.role)) unknownRoles.push(task.role)
  }
  const samples = stats.reduce((n, s) => n + s.samples, 0)
  const refusal = estimatedUsd === null || !tasks.length ? null : refusalFor(estimatedUsd, budget)
  return {
    estimatedUsd,
    samples,
    unknownRoles,
    text: forecastText({ estimatedUsd, samples, unknownRoles, budget, refusal }),
    refusal
  }
}

function forecastText(a: {
  estimatedUsd: number | null
  samples: number
  unknownRoles: string[]
  budget?: BudgetHeadroom
  refusal: string | null
}): string {
  const parts: string[] = []
  if (a.estimatedUsd === null) {
    parts.push(`Cost of this plan is unknown, not zero: nothing has been priced for ${a.unknownRoles.join(', ') || 'it'} yet.`)
    const guard = capPhrase(a.budget)
    if (guard) parts.push(`The run will still stop when ${guard} is reached.`)
    return parts.join(' ')
  }
  const unknown = a.unknownRoles.length ? `; ${a.unknownRoles.join(', ')} have no recorded cost yet` : ''
  parts.push(`Cost estimate from ${plural(a.samples, 'past task')}: ~${money(a.estimatedUsd)}${unknown}.`)
  if (a.unknownRoles.length) parts.push('That part of the forecast is unknown, not zero.')
  parts.push(a.refusal ?? 'Real spend appears in Analytics when the run finishes.')
  return parts.join(' ')
}

/** Caps that are on, each with the room left today. */
function openCaps(budget?: BudgetHeadroom) {
  const caps: Array<{ name: string; cap: number; left: number }> = []
  if (!budget) return caps
  if (budget.dailyBudgetUsd > 0) {
    caps.push({ name: "today's limit", cap: budget.dailyBudgetUsd, left: cents(Math.max(0, budget.dailyBudgetUsd - budget.spentTodayUsd)) })
  }
  if (budget.projectBudgetUsd > 0) {
    caps.push({
      name: "this project's daily limit",
      cap: budget.projectBudgetUsd,
      left: cents(Math.max(0, budget.projectBudgetUsd - budget.spentTodayProjectUsd))
    })
  }
  return caps
}

const tightest = <T extends { left: number }>(caps: T[]): T => caps.reduce((a, b) => (b.left < a.left ? b : a))

/** The tighter cap, worded for a sentence, or null when no cap is on. */
function capPhrase(budget?: BudgetHeadroom): string | null {
  const caps = openCaps(budget)
  return caps.length ? `${tightest(caps).name} of ${money(tightest(caps).cap)}` : null
}

/** Why the plan cannot start, or null. Spending exactly what is left is allowed. */
function refusalFor(estimatedUsd: number, budget?: BudgetHeadroom): string | null {
  const over = openCaps(budget).filter((c) => estimatedUsd > c.left)
  if (!over.length) return null
  const tight = tightest(over)
  return `Run not started: the plan is forecast at ~${money(estimatedUsd)}, but only ${money(tight.left)} of ${tight.name} (${money(tight.cap)}) is left. Raise the limit in Settings, or plan less work.`
}

/** The one-line estimate the run log and older callers use; '' when nothing is priced. */
export interface CostEstimate {
  /** One-line text for the plan note and run log; '' when there is no basis. */
  text: string
  estimatedUsd: number | null
  samples: number
  unknownRoles: string[]
}

export function estimatePlanCost(tasks: PlannedTask[], stats: RoleCostStat[]): CostEstimate {
  const forecast = forecastPlan(tasks, stats)
  if (forecast.estimatedUsd === null) return { text: '', estimatedUsd: null, samples: 0, unknownRoles: [] }
  return {
    text: forecast.text,
    estimatedUsd: forecast.estimatedUsd,
    samples: forecast.samples,
    unknownRoles: forecast.unknownRoles
  }
}
