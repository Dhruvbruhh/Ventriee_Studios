// Pure derivations for client-site analytics: visitor traffic and uptime.
// Kept separate from the components so the counting rules are testable.
import type { SiteEvent, UptimeCheck } from './types'

/** A company row with the optional `kind` grouping flag (migration 0013). */
export function splitCompanies<T extends { kind?: string | null }>(list: T[]): {
  clients: T[]
  privateProjects: T[]
  internal: T[]
} {
  const clients: T[] = []
  const privateProjects: T[] = []
  const internal: T[] = []
  for (const c of list) {
    if (c.kind === 'private_project') privateProjects.push(c)
    else if (c.kind === 'internal') internal.push(c)
    else clients.push(c)
  }
  return { clients, privateProjects, internal }
}

const DAY_MS = 86_400_000

/** Start of the UTC day for a Date, as a YYYY-MM-DD string. */
function dayKey(t: number): string {
  const d = new Date(t)
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(d.getUTCDate()).padStart(2, '0')
  return `${d.getUTCFullYear()}-${mm}-${dd}`
}

export interface Visitors {
  total: number
  /** One entry per day in the window, ascending, zero-filled. */
  byDay: Array<{ date: string; count: number }>
  topPages: Array<{ label: string; count: number }>
  referrers: Array<{ label: string; count: number }>
  countries: Array<{ label: string; count: number }>
  devices: Array<{ label: string; count: number }>
}

export function deriveVisitors(events: SiteEvent[], days = 30, now: Date = new Date()): Visitors {
  const start = now.getTime() - (days - 1) * DAY_MS
  const recent = events.filter((e) => new Date(e.created_at).getTime() >= start)

  const counts = new Map<string, number>()
  for (const e of recent) {
    const k = dayKey(new Date(e.created_at).getTime())
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const byDay: Visitors['byDay'] = []
  for (let i = days - 1; i >= 0; i--) {
    const t = now.getTime() - i * DAY_MS
    const k = dayKey(t)
    byDay.push({ date: k, count: counts.get(k) ?? 0 })
  }

  const tally = (pick: (e: SiteEvent) => string, fallback: string, top: number) => {
    const m = new Map<string, number>()
    for (const e of recent) {
      const label = pick(e) || fallback
      m.set(label, (m.get(label) ?? 0) + 1)
    }
    return [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, top)
      .map(([label, count]) => ({ label, count }))
  }

  return {
    total: recent.length,
    byDay,
    topPages: tally((e) => e.path, '(root)', 8),
    referrers: tally((e) => e.ref_domain, 'direct', 6),
    countries: tally((e) => e.country, 'unknown', 6),
    devices: tally((e) => e.device_type, 'unknown', 4),
  }
}

/** Uptime percentage over the window (0–100). null when no checks exist. */
export function uptimePercent(checks: UptimeCheck[], days = 30, now: Date = new Date()): number | null {
  const start = now.getTime() - days * DAY_MS
  const recent = checks.filter((c) => new Date(c.checked_at).getTime() >= start)
  if (recent.length === 0) return null
  const ok = recent.filter((c) => c.ok).length
  return Math.round((ok / recent.length) * 1000) / 10
}

export interface Uptime {
  percent: number | null
  checkCount: number
  downCount: number
  avgMs: number | null
  /** Consecutive-failure runs: real incidents, latest first. */
  incidents: Array<{ start: string; end: string | null; durationMs: number; ongoing: boolean }>
}

export function deriveUptime(checks: UptimeCheck[], days = 30, now: Date = new Date()): Uptime {
  const start = now.getTime() - days * DAY_MS
  const recent = checks
    .filter((c) => new Date(c.checked_at).getTime() >= start)
    .sort((a, b) => a.checked_at.localeCompare(b.checked_at))
  const downCount = recent.filter((c) => !c.ok).length
  const sum = recent.reduce((s, c) => s + c.response_ms, 0)

  const incidents: Uptime['incidents'] = []
  let runStart: UptimeCheck | null = null
  for (const c of recent) {
    if (!c.ok) {
      if (!runStart) runStart = c
    } else if (runStart) {
      incidents.push({
        start: runStart.checked_at,
        end: c.checked_at,
        durationMs: new Date(c.checked_at).getTime() - new Date(runStart.checked_at).getTime(),
        ongoing: false,
      })
      runStart = null
    }
  }
  if (runStart) {
    incidents.push({
      start: runStart.checked_at,
      end: null,
      durationMs: now.getTime() - new Date(runStart.checked_at).getTime(),
      ongoing: true,
    })
  }
  incidents.sort((a, b) => b.start.localeCompare(a.start))

  return {
    percent: uptimePercent(recent, days, now),
    checkCount: recent.length,
    downCount,
    avgMs: recent.length ? Math.round(sum / recent.length) : null,
    incidents,
  }
}
