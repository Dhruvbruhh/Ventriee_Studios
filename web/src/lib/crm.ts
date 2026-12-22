// Pure derivations for the CRM (pipeline + follow-ups). Kept separate from the
// components so the counting rules are testable and unambiguous.
import type { Deal, Lead } from './types'

export const DEAL_STAGES = ['new', 'contacted', 'proposal', 'won', 'lost'] as const
export type DealStage = (typeof DEAL_STAGES)[number]
export const DEAL_STAGE_LABELS: Record<DealStage, string> = {
  new: 'New', contacted: 'Contacted', proposal: 'Proposal', won: 'Won', lost: 'Lost',
}
const OPEN_STAGES: DealStage[] = ['new', 'contacted', 'proposal']

export function isDealOpen(stage: string): boolean {
  return (OPEN_STAGES as string[]).includes(stage)
}

export interface PipelineStats {
  /** Sum of open (not won/lost) deal values. */
  pipelineValue: number
  openDeals: number
  /** Deals won since the start of this month. */
  wonThisMonth: number
  wonValueThisMonth: number
}

export function derivePipelineStats(deals: Deal[], now: Date = new Date()): PipelineStats {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  let pipelineValue = 0
  let openDeals = 0
  let wonThisMonth = 0
  let wonValueThisMonth = 0
  for (const d of deals) {
    const v = Number(d.value) || 0
    if (isDealOpen(d.stage)) {
      pipelineValue += v
      openDeals += 1
    } else if (d.stage === 'won' && d.closed_at) {
      const t = new Date(d.closed_at).getTime()
      if (Number.isFinite(t) && t >= monthStart) {
        wonThisMonth += 1
        wonValueThisMonth += v
      }
    }
  }
  return { pipelineValue, openDeals, wonThisMonth, wonValueThisMonth }
}

/** Leads whose next follow-up has already passed. */
export function followUpsDue(leads: Lead[], now: Date = new Date()): number {
  return leads.filter((l) => l.next_follow_up && new Date(l.next_follow_up).getTime() < now.getTime()).length
}
