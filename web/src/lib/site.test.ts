import { describe, expect, it } from 'vitest'
import { deriveUptime, deriveVisitors, splitCompanies, uptimePercent } from './site'
import type { SiteEvent, UptimeCheck } from './types'

const NOW = new Date('2026-12-01T12:00:00Z').getTime()

function ev(at: number, patch: Partial<SiteEvent> = {}): SiteEvent {
  return {
    id: String(at), org_id: 'o', company_id: 'c', path: '/',
    ref_domain: '', country: 'us', device_type: 'desktop',
    created_at: new Date(at).toISOString(), ...patch,
  }
}

describe('deriveVisitors', () => {
  it('counts only events within the window, zero-filling days', () => {
    const events = [
      ev(NOW), ev(NOW - 60_000), ev(NOW - 3_600_000),        // today
      ev(NOW - 2 * 86_400_000),                                 // 2 days ago
      ev(NOW - 31 * 86_400_000),                                // outside window
    ]
    const v = deriveVisitors(events, 30, new Date(NOW))
    expect(v.total).toBe(4)
    expect(v.byDay).toHaveLength(30)
    expect(v.byDay[29].date).toBe('2026-12-01')
    expect(v.byDay[29].count).toBe(3)
    expect(v.byDay[27].count).toBe(1)
    expect(v.byDay[0].count).toBe(0)
  })

  it('aggregates top pages, referrers, countries and devices', () => {
    const events = [
      ev(NOW, { path: '/pricing', ref_domain: 'news.example', country: 'in', device_type: 'mobile' }),
      ev(NOW - 1000, { path: '/pricing', ref_domain: 'news.example', country: 'in', device_type: 'mobile' }),
      ev(NOW - 2000, { path: '/', ref_domain: '', device_type: 'desktop' }),
    ]
    const v = deriveVisitors(events, 30, new Date(NOW))
    expect(v.topPages[0]).toEqual({ label: '/pricing', count: 2 })
    expect(v.referrers[0]).toEqual({ label: 'news.example', count: 2 })
    expect(v.referrers[1]).toEqual({ label: 'direct', count: 1 })
    expect(v.countries[0]).toEqual({ label: 'in', count: 2 })
    expect(v.devices[0]).toEqual({ label: 'mobile', count: 2 })
  })
})

function chk(at: number, ok: boolean, ms = 200): UptimeCheck {
  return { id: String(at), org_id: 'o', company_id: 'c', ok, response_ms: ms, checked_at: new Date(at).toISOString() }
}

describe('uptime', () => {
  it('uptimePercent returns null with no checks and the right percentage otherwise', () => {
    expect(uptimePercent([], 30, new Date(NOW))).toBeNull()
    const checks = [chk(NOW - 1000, true), chk(NOW - 2000, false), chk(NOW - 3000, true)]
    expect(uptimePercent(checks, 30, new Date(NOW))).toBe(66.7)
  })

  it('groups consecutive failures into incidents and detects an ongoing run', () => {
    // t0..t6: ok, ok, fail, fail, ok, fail (ongoing)
    const t = NOW
    const checks = [
      chk(t - 5 * 60_000, true),
      chk(t - 4 * 60_000, true),
      chk(t - 3 * 60_000, false),
      chk(t - 2.5 * 60_000, false),
      chk(t - 2 * 60_000, true),
      chk(t - 60_000, false),
    ]
    const u = deriveUptime(checks, 30, new Date(NOW))
    expect(u.checkCount).toBe(6)
    expect(u.downCount).toBe(3)
    expect(u.percent).toBe(50)
    expect(u.incidents).toHaveLength(2)
    expect(u.incidents[0].ongoing).toBe(true)      // latest first
    expect(u.incidents[1].ongoing).toBe(false)
    // incident 1 spans the two consecutive fails until the recovery check: 60s
    expect(u.incidents[1].durationMs).toBe(60_000)
  })
})

describe('splitCompanies', () => {
  it('groups by kind, defaulting missing kind to client', () => {
    const list = [
      { kind: 'client' }, { kind: 'private_project' }, { kind: 'internal' },
      { kind: undefined }, { kind: 'private_project' },
    ]
    const g = splitCompanies(list)
    expect(g.clients).toHaveLength(2)
    expect(g.privateProjects).toHaveLength(2)
    expect(g.internal).toHaveLength(1)
  })
})
