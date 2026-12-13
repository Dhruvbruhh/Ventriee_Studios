import { describe, expect, it } from 'vitest'
import { forecastPlan, type BudgetHeadroom, type RoleCostStat } from '../src/main/orchestration/costEstimate'

const task = (role: string) => ({ role })

const stats: RoleCostStat[] = [
  { role: 'frontend', avgCostUsd: 0.4, samples: 6 },
  { role: 'reviewer', avgCostUsd: 0.1, samples: 3 }
]

const budget = (patch: Partial<BudgetHeadroom> = {}): BudgetHeadroom => ({
  dailyBudgetUsd: 0,
  projectBudgetUsd: 0,
  spentTodayUsd: 0,
  spentTodayProjectUsd: 0,
  ...patch
})

describe('forecastPlan arithmetic', () => {
  it('sums each task at its role average', () => {
    const f = forecastPlan([task('frontend'), task('frontend'), task('reviewer')], stats)
    expect(f.estimatedUsd).toBeCloseTo(0.9)
    expect(f.samples).toBe(9)
    expect(f.text).toContain('~$0.90')
    expect(f.unknownRoles).toEqual([])
    expect(f.refusal).toBeNull()
  })

  it('counts each task once, not each role once', () => {
    const f = forecastPlan([task('frontend'), task('frontend')], stats)
    expect(f.estimatedUsd).toBeCloseTo(0.8)
  })
})

describe('forecastPlan unknown prices', () => {
  it('leaves unmeasured roles out of the total and names them', () => {
    const f = forecastPlan([task('frontend'), task('designer'), task('designer')], stats)
    expect(f.estimatedUsd).toBeCloseTo(0.4)
    expect(f.unknownRoles).toEqual(['designer'])
    expect(f.text).toContain('unknown, not zero')
  })

  it('reports an unknown total, never $0.00, when nothing is measured', () => {
    const f = forecastPlan([task('designer')], [])
    expect(f.estimatedUsd).toBeNull()
    expect(f.text).toContain('unknown, not zero')
    expect(f.text).not.toContain('$0.00')
  })

  it('ignores a role average with no samples', () => {
    const f = forecastPlan([task('designer')], [{ role: 'designer', avgCostUsd: 2, samples: 0 }])
    expect(f.estimatedUsd).toBeNull()
    expect(f.unknownRoles).toEqual(['designer'])
  })

  it('has no forecast for an empty plan', () => {
    const f = forecastPlan([], stats, budget({ dailyBudgetUsd: 1 }))
    expect(f.estimatedUsd).toBeNull()
    expect(f.refusal).toBeNull()
  })
})

describe('forecastPlan cap refusal', () => {
  it('refuses a plan that exceeds the room left today', () => {
    const f = forecastPlan([task('frontend'), task('frontend'), task('frontend')], stats, budget({ dailyBudgetUsd: 5, spentTodayUsd: 4.2 }))
    expect(f.refusal).toMatch(/Run not started: the plan is forecast at ~\$1\.20, but only \$0\.80 of today's limit \(\$5\.00\) is left/)
    expect(f.text).toContain('Run not started')
  })

  it('allows a plan that spends exactly what is left', () => {
    const f = forecastPlan([task('frontend'), task('frontend')], stats, budget({ dailyBudgetUsd: 5, spentTodayUsd: 4.2 }))
    expect(f.refusal).toBeNull()
  })

  it("refuses on the project's own daily cap, not just the global one", () => {
    const f = forecastPlan(
      [task('frontend'), task('reviewer')], // $0.50
      stats,
      budget({ dailyBudgetUsd: 50, spentTodayUsd: 0, projectBudgetUsd: 5, spentTodayProjectUsd: 4.9 })
    )
    expect(f.refusal).toContain("only $0.10 of this project's daily limit ($5.00) is left")
  })

  it('ignores caps set to 0, which mean off', () => {
    const f = forecastPlan([task('frontend')], stats, budget({ dailyBudgetUsd: 0, spentTodayUsd: 999 }))
    expect(f.refusal).toBeNull()
  })

  it('cannot refuse an unknown total, since unknown tasks are not proven spend', () => {
    const f = forecastPlan([task('designer')], [], budget({ dailyBudgetUsd: 1, spentTodayUsd: 0.99 }))
    expect(f.estimatedUsd).toBeNull()
    expect(f.refusal).toBeNull()
    expect(f.text).toContain("today's limit of $1.00")
  })
})
