import type { Agent } from '../../../shared/types'
import type { Mood } from './faces'

// The office floor plan, in scene pixels. A worker stands with their feet at (x, y); larger y is
// nearer the viewer and is also the stacking order. `aisle` is the clear line a worker steps to first.

export interface Spot { x: number; y: number; aisle: number; mood?: Mood; prop?: 'mug' | 'can'; sit?: boolean }
export interface Office { width: number; height: number; corridor: number; lounge: number; desks: Spot[]; boss: Spot; spots: Spot[]; help: Spot[]; lastRow: number }

const LEFT = 30, PITCH = 190, ROW = 262
/** How far behind the front edge of a desk its worker sits. */
export const SEAT_BACK = 34

/** A floor with room for `count` workers besides the orchestrator, who has a room of their own. */
export function officeFor(count: number): Office {
  const cols = count <= 6 ? 3 : count <= 12 ? 4 : 5
  const rows = Math.max(2, Math.ceil(count / cols))
  const lounge = LEFT + cols * PITCH + 70
  const lastRow = 340 + (rows - 1) * ROW
  const height = lastRow + 252
  const seat = (x: number, front: number): Spot => ({ x, y: front - SEAT_BACK, aisle: front - 68 })
  const desks = Array.from({ length: cols * rows }, (_, i) => seat(LEFT + PITCH * (i % cols + 0.5), 340 + Math.floor(i / cols) * ROW))
  const relax = (x: number, y: number, mood: Mood, prop?: Spot['prop']): Spot => ({ x, y, aisle: 590, mood, prop })
  const helpY = lastRow + 200
  return {
    width: lounge + 360, height, corridor: lounge - 36, lounge, lastRow, desks,
    boss: seat(lounge + 185, 322),
    spots: [
      { ...relax(lounge + 50, 520, 'tired'), sit: true }, relax(lounge + 278, 552, 'smile', 'mug'),
      relax(lounge + 92, height - 84, 'laugh'), relax(lounge + 262, height - 84, 'laugh', 'mug'),
      { ...relax(lounge + 166, 520, 'blush'), sit: true }, { x: lounge - 112, y: helpY, aisle: helpY, mood: 'wink', prop: 'can' }
    ],
    help: Array.from({ length: Math.floor(cols * 1.25) }, (_, i) => ({ x: LEFT + 70 + i * 138, y: helpY, aisle: helpY }))
  }
}

/** Way-points from one spot to another that stay in the aisles instead of crossing desks. */
export function route(from: Spot, to: Spot, corridor: number): Array<{ x: number; y: number }> {
  const end = { x: to.x, y: to.y }
  const points = from.aisle === to.aisle
    ? [{ x: from.x, y: from.aisle }, { x: to.x, y: to.aisle }, end]
    : [{ x: from.x, y: from.aisle }, { x: corridor, y: from.aisle }, { x: corridor, y: to.aisle }, { x: to.x, y: to.aisle }, end]
  return points.filter((p, i) => { const before = points[i - 1] ?? from; return p.x !== before.x || p.y !== before.y })
}

/** Where everyone should be. Busy workers sit at their desk, failed ones come to the front,
 *  and idle ones take turns in the lounge (`turn` counts up slowly; no two share a spot). */
export function placeWorkers(agents: Agent[], office: Office, turn: number): Map<string, Spot> {
  const out = new Map<string, Spot>(), taken = new Set<number>()
  let failed = 0
  crewOf(agents).forEach((agent, i) => {
    // more failures than places at the front: the rest stay at their desk, still marked
    if (agent.status === 'error' && failed < office.help.length) { out.set(agent.id, office.help[failed++]); return }
    // each worker moves on its own beat, so the room never shuffles all at once
    const n = (i * 3 + Math.floor((turn + i) / 4) * 5) % (office.spots.length + 3)
    const relaxing = agent.status === 'idle' && agent.enabled && turn > 0 && n < office.spots.length && !taken.has(n)
    if (relaxing) taken.add(n)
    out.set(agent.id, relaxing ? office.spots[n] : office.desks[i])
  })
  const boss = bossOf(agents)
  if (boss) out.set(boss.id, office.boss)
  return out
}

export const bossOf = (agents: Agent[]) => agents.find((a) => a.role === 'orchestrator')

/** Everyone but the orchestrator, in desk order: the index is the desk. */
export function crewOf(agents: Agent[]): Agent[] {
  const boss = bossOf(agents)
  return agents.filter((a) => a !== boss).sort((a, b) => a.desk - b.desk || a.id.localeCompare(b.id))
}
