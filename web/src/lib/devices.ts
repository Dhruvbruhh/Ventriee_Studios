// Pure helpers for the IDE-monitor surface: device online/offline and run status.
/** A device is online if it heartbeated within the TTL. Default 90s. */
export function isOnline(lastSeenAt: string | null, now: Date = new Date(), ttlMs = 90_000): boolean {
  if (!lastSeenAt) return false
  const t = new Date(lastSeenAt).getTime()
  return Number.isFinite(t) && now.getTime() - t <= ttlMs
}

export const COMMAND_STATUS_LABELS: Record<string, string> = {
  queued: 'Queued', claimed: 'Claimed', running: 'Running', done: 'Done', failed: 'Failed', expired: 'Expired',
}
export function commandStatusLabel(status: string): string {
  return COMMAND_STATUS_LABELS[status] ?? status
}

/** True when a task's run columns indicate a live/queued agent run. */
export function isRunActive(runStatus: string | undefined): boolean {
  const s = (runStatus ?? '').toLowerCase()
  return s === 'queued' || s === 'running' || s === 'starting' || s === 'claimed'
}
/** True when a run ended in failure. */
export function isRunFailed(runStatus: string | undefined): boolean {
  return (runStatus ?? '').toLowerCase() === 'failed'
}
