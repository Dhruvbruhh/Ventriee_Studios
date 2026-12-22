import { describe, expect, it } from 'vitest'
import { officeFor, placeWorkers, route } from '../src/renderer/src/office/layout'
import type { Agent } from '../src/shared/types'

const crew = (n: number, status: Agent['status'] = 'idle') => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, role: i ? 'qa' : 'orchestrator', desk: i, status, enabled: true }) as Agent)

describe('office layout', () => {
  it('has a desk inside the room for every worker, whatever the team size', () => {
    for (const n of [0, 1, 6, 7, 15, 16, 40]) {
      const office = officeFor(n)
      expect(office.desks.length).toBeGreaterThanOrEqual(n)
      for (const s of [...office.desks, ...office.spots, ...office.help, office.boss]) expect(s.x > 0 && s.x < office.width && s.y > 0 && s.y < office.height).toBe(true)
    }
  })

  it('never puts two workers in one place, and idle ones do get up', () => {
    const agents = crew(16), office = officeFor(15)
    let strolled = 0
    for (let turn = 0; turn < 80; turn += 1) {
      const places = [...placeWorkers(agents, office, turn).values()]
      expect(new Set(places).size).toBe(16)
      strolled += places.filter((p) => office.spots.includes(p)).length
    }
    expect(strolled).toBeGreaterThan(0)
    expect([...placeWorkers(agents, office, 0).values()].some((p) => office.spots.includes(p))).toBe(false)
  })

  it('keeps busy workers at their desks and brings failed ones to the front', () => {
    const office = officeFor(3)
    for (let turn = 0; turn < 20; turn += 1) expect([...placeWorkers(crew(4, 'working'), office, turn).values()].every((p) => office.desks.includes(p) || p === office.boss)).toBe(true)
    expect(office.help).toContain(placeWorkers(crew(4, 'error'), office, 1).get('a1'))
    const full = officeFor(15)
    expect(new Set(placeWorkers(crew(16, 'error'), full, 1).values()).size).toBe(16)
  })

  it('walks along aisles and the corridor, ending at the target', () => {
    const office = officeFor(6), path = route(office.desks[0], office.spots[0], office.corridor)
    expect(path.at(-1)).toEqual({ x: office.spots[0].x, y: office.spots[0].y })
    expect(path.filter((p) => p.x === office.corridor)).toHaveLength(2)
  })
})
