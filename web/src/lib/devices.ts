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

/** The project a device reports as open, or a dash when the server does not send it. */
export function currentProjectLabel(device: { current_project?: string }): string {
  return device.current_project?.trim() || '—'
}

/** Name of the device that ran a task, or a dash when the run has no device. */
export function runnerName(devices: Array<{ id: string; name: string }>, deviceId: string | null | undefined): string {
  if (!deviceId) return '—'
  return devices.find((d) => d.id === deviceId)?.name ?? '—'
}
