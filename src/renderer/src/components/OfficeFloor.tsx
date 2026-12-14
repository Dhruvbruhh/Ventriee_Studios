import { onStaff } from '../../../shared/types'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { moodFor, useFace, type Mood } from '../office/faces'
import { bossOf, crewOf, officeFor, placeWorkers, route, SEAT_BACK, type Office, type Spot } from '../office/layout'
import { useStore } from '../store'
import type { Agent, Message, Snapshot } from '../../../shared/types'
import './office.css'

const WALK_SPEED = 0.15 // scene pixels per ms
const TURN_MS = 5000

interface Point { x: number; y: number }
const at = (x: number, y: number): CSSProperties => ({ left: x, top: y, zIndex: Math.round(y) })

/** The one-line activity shown in the speech bubble above a worker. */
function activity(agent: Agent, snapshot: Snapshot, output: Record<string, string>): string {
  // Errors stay in the inspector: full messages side by side became an unreadable wall.
  if (agent.status === 'error' || agent.status === 'offline') return ''
  const task = agent.currentTaskId ? snapshot.tasks.find((t) => t.id === agent.currentTaskId) : null
  if (task) return task.title
  const tail = (output[agent.id] ?? '').trim().split('\n').filter(Boolean).pop() ?? ''
  if (tail && agent.status === 'working') return tail.replace(/^[>#*\s-]+/, '').slice(0, 64)
  return agent.status === 'waiting' ? 'Waiting on the team' : agent.status === 'paused' ? 'Paused by you' : ''
}

/** The state's mood, with short reactions on a change: surprised by new work, then a laugh and a wink when it is done. */
function useMood(agent: Agent, selected: boolean, resting: Mood): { mood: Mood; cheering: boolean } {
  const [flash, setFlash] = useState<Mood | null>(null)
  const before = useRef(agent.status)
  useEffect(() => {
    const was = before.current
    before.current = agent.status
    const steps: Array<[Mood | null, number]> = agent.status === 'working' && was !== 'working' ? [['surprised', 0], [null, 1500]]
      : agent.status === 'idle' && was === 'working' ? [['laugh', 0], ['wink', 2500], [null, 4500]] : [[null, 0]]
    const timers = steps.map(([mood, ms]) => setTimeout(() => setFlash(mood), ms))
    return () => timers.forEach(clearTimeout)
  }, [agent.status])
  return { mood: flash ?? moodFor(agent.status, selected) ?? resting, cheering: flash === 'laugh' }
}

/** Walk the aisles to `target`: the way-point being walked to now and how long that leg takes (0 = standing). */
function useWalk(target: Spot, corridor: number, still: boolean): Point & { ms: number } {
  const [leg, setLeg] = useState({ x: target.x, y: target.y, ms: 0 })
  const here = useRef<Spot>(target)
  const { x, y, aisle } = target
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const path = still ? [] : route(here.current, { x, y, aisle }, corridor)
    const next = () => {
      const point = path.shift()
      if (!point) { here.current = { x, y, aisle }; setLeg({ x, y, ms: 0 }); return }
      const ms = Math.hypot(point.x - here.current.x, point.y - here.current.y) / WALK_SPEED
      here.current = { ...point, aisle: point.y }
      setLeg({ ...point, ms })
      timer = setTimeout(next, ms)
    }
    next()
    return () => clearTimeout(timer)
  }, [x, y, aisle, corridor, still])
  return leg
}

const HAIR = ['#3b3350', '#7a4b3a', '#e7c47a', '#d9788b', '#5b78b8', '#8fb7a6', '#c9672f', '#b9a9d8']
const INK = '#3a2b35'
const MOUTH: Record<Mood, string> = {
  smile: 'M44 75q6 5 12 0', angry: 'M44 78q6 -5 12 0', cry: 'M43 79q7 -7 14 0', blush: 'M46 76h8',
  surprised: 'M47 77a3 4 0 1 0 6 0a3 4 0 1 0 -6 0', laugh: 'M42 72h16q-2 11 -8 11t-8 -11z', tired: 'M45 77h10', wink: 'M43 74q7 7 14 0'
}

function Eye({ x, mood, shut }: { x: number; mood: Mood; shut: boolean }) {
  if (shut) return <path d={`M${x - 6} 60q6 -7 12 0`} fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
  const wide = mood === 'surprised'
  return <g><ellipse cx={x} cy="59" rx={wide ? 6.5 : 5.5} ry={wide ? 8.5 : 7} fill={INK} /><circle cx={x + 2} cy="56" r="2.2" fill="#fff" />{mood === 'tired' ? <rect x={x - 8} y="50" width="16" height="8" fill="#ffe0cc" /> : null}</g>
}

/** A drawn face, with the same eight moods, for roles no pack gives a picture. */
function DrawnFace({ role, mood }: { role: string; mood: Mood }) {
  const seed = [...role].reduce((n, c) => n + c.charCodeAt(0), 0)
  const hair = HAIR[seed % HAIR.length]
  return <svg className="worker-face" viewBox="0 0 100 100" aria-hidden>
    <path d={seed % 2 ? 'M12 96Q4 10 50 8Q96 10 88 96z' : 'M14 78Q6 10 50 8Q94 10 86 78Q70 90 50 88Q30 90 14 78z'} fill={hair} />
    <path d="M23 50Q23 24 50 24T77 50Q77 76 50 91Q23 76 23 50z" fill="#ffe0cc" />
    {mood === 'blush' || mood === 'laugh' ? <g fill="#ff8f8f" opacity=".55"><ellipse cx="32" cy="70" rx="7" ry="4" /><ellipse cx="68" cy="70" rx="7" ry="4" /></g> : null}
    <Eye x={37} mood={mood} shut={mood === 'laugh'} /><Eye x={63} mood={mood} shut={mood === 'laugh' || mood === 'wink'} />
    {mood === 'angry' ? <path d="M29 47l13 5M71 47l-13 5" stroke={INK} strokeWidth="2.6" strokeLinecap="round" /> : null}
    {mood === 'cry' ? <path d="M33 68v9M67 68v9" stroke="#7cc4f5" strokeWidth="3.5" strokeLinecap="round" /> : null}
    <path d={MOUTH[mood]} fill={mood === 'laugh' ? '#b8434f' : 'none'} stroke="#8a3b44" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d={seed % 3 ? 'M18 54Q16 16 50 15Q84 16 82 54Q74 38 64 30Q60 42 42 43Q50 36 50 30Q30 36 18 54z' : 'M18 52Q18 16 50 15Q82 16 82 52L76 40L68 44L60 38L50 44L40 38L32 44L24 40z'} fill={hair} />
  </svg>
}

function Worker({ agent, spot, corridor, still, selected, says, onSelect, track }: {
  agent: Agent; spot: Spot; corridor: number; still: boolean; selected: boolean; says: string
  onSelect: (id: string) => void; track: (id: string, at: Point) => void
}) {
  const leg = useWalk(spot, corridor, still)
  const walking = leg.ms > 0
  const { mood, cheering } = useMood(agent, selected, walking ? 'smile' : spot.mood ?? 'smile')
  const face = useFace(agent.role, mood)
  useEffect(() => track(agent.id, leg), [agent.id, leg, track])
  const prop = !walking && agent.status === 'idle' ? spot.prop : undefined
  const away = walking || spot.mood || agent.status === 'error'
  // prefixed: the app's stylesheet has global .typing, .working and similar classes
  const state = [agent.status, walking && 'walking', !walking && agent.status === 'working' && 'typing', !walking && spot.sit && 'sitting', cheering && 'cheering', selected && 'selected', !agent.enabled && 'disabled', face && 'pictured', away && 'away'].filter(Boolean).map((s) => `is-${s}`).join(' ')
  return <button
    className={`worker ${state}`}
    style={{ transform: `translate(${leg.x}px, ${leg.y}px)`, zIndex: Math.round(leg.y), transitionDuration: `${leg.ms}ms`, '--who': agent.color } as CSSProperties}
    onClick={() => onSelect(agent.id)}
    aria-label={`${agent.name}, ${agent.status}${says ? `: ${says}` : ''}`}
  >
    <span className="worker-shadow" />
    <span className="worker-figure">
      <svg className="worker-body" viewBox="0 0 80 78" aria-hidden>
        <g className="leg left"><rect x="25" y="46" width="12" height="28" rx="5" /><rect className="shoe" x="22" y="70" width="16" height="8" rx="4" /></g>
        <g className="leg right"><rect x="43" y="46" width="12" height="28" rx="5" /><rect className="shoe" x="42" y="70" width="16" height="8" rx="4" /></g>
        {face ? <path className="hem" d="M4 46h72l-9 15q-27 7 -54 0z" /> : null}
        <path className="top" d="M18 54Q16 14 40 12T62 54Q40 60 18 54z" />
        <path className="collar" d="M30 14l10 12l10 -12z" />
        <g className="arm left"><path d="M21 24Q10 34 15 48" /><circle cx="15" cy="49" r="4.5" /></g>
        <g className="arm right">
          <path d="M59 24Q70 34 65 48" /><circle cx="65" cy="49" r="4.5" />
        </g>
      </svg>
      <span className="worker-head" key={mood}>{face ? <img className="worker-face" src={face} alt="" draggable={false} /> : <DrawnFace role={agent.role} mood={mood} />}</span>
      {prop ? <svg className="worker-prop" viewBox="0 0 34 24" aria-hidden>
        {prop === 'mug' ? <g><rect x="4" y="5" width="15" height="16" rx="3" fill="#fff" /><path d="M19 9q7 4 0 8" fill="none" stroke="#fff" strokeWidth="2.5" /></g>
          : <g><rect x="4" y="7" width="16" height="14" rx="3" fill="#6fb3a2" /><path d="M20 12l11 -6" stroke="#6fb3a2" strokeWidth="3" strokeLinecap="round" /></g>}
        <circle cx="5" cy="15" r="4.5" fill="#ffdcc8" />
      </svg> : null}
    </span>
    {agent.status === 'error' ? <span className="worker-mark">!</span> : null}
    {says && !walking ? <span className={`worker-says${agent.status === 'waiting' ? ' thinking' : ''}`}>{says}</span> : null}
    {/* the aisle runs behind the desks, which would cover half the name */}
    {away && !walking ? <span className="worker-tag">{agent.name}</span> : null}
  </button>
}

/** `away` is a worker's own desk while they are somewhere else: name on it, laptop shut. */
function Desk({ spot, agent, away, big }: { spot: Spot; agent?: Agent; away?: boolean; big?: boolean }) {
  const state = agent && !away ? agent.status : 'empty'
  return <>
    {state !== 'empty' ? <span className="chair" style={at(spot.x, spot.y - 1)} /> : null}
    <div className={`desk is-${state}${big ? ' is-big' : ''}`} style={{ ...at(spot.x, spot.y + SEAT_BACK), '--who': agent?.color ?? 'var(--office-trim)' } as CSSProperties}>
      <span className="desk-top" /><span className="desk-front" />
      <span className="laptop"><i /></span>
      {state === 'working' ? <><span className="hand left" /><span className="hand right" /><span className="desk-code" aria-hidden><b>{'{ }'}</b><b>{'</>'}</b><b>;</b></span></> : null}
      <span className="desk-mug" /><span className="desk-notes" />
      {agent ? <span className="desk-plate"><span className={`legend-dot ${agent.status}`} />{agent.name}</span> : null}
    </div>
  </>
}

function Plant({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  return <svg className="plant" style={{ ...at(x, y), width: 64 * size }} viewBox="0 0 64 92">
    <g className="leaves"><path d="M32 62Q4 54 8 24Q30 32 32 62z" /><path d="M32 62Q60 54 56 20Q34 30 32 62z" /><path d="M32 62Q16 28 33 2Q48 30 32 62z" className="light" /></g>
    <path className="pot" d="M16 60h32l-4 30h-24z" /><path className="rim" d="M13 57h38v8h-38z" />
  </svg>
}

const RANGE = 600
/** The same silhouette repeated far past both edges of the scene. */
const ridge = (d: string) => Array.from({ length: 12 }, (_, i) => `M${(i - 5) * RANGE} 190${d}`).join('')

/** The night outside the veranda: crimson dusk, a low moon, a mountain temple and a gate. */
function Night({ office }: { office: Office }) {
  const gate = office.boss.x, moon = office.corridor * 0.56
  return <svg className="office-night" width={office.width} height="190" viewBox={`0 0 ${office.width} 190`}>
    <defs><radialGradient id="office-halo"><stop offset=".3" stopColor="#ffb59a" stopOpacity=".7" /><stop offset="1" stopColor="#ff4d6d" stopOpacity="0" /></radialGradient></defs>
    <circle cx={moon} cy="84" r="135" fill="url(#office-halo)" /><circle cx={moon} cy="84" r="52" fill="#ffe7d3" />
    <g fill="#f3c9b5"><circle cx={moon - 18} cy="72" r="9" /><circle cx={moon + 17} cy="98" r="12" /><circle cx={moon + 12} cy="60" r="5" /></g>
    <path className="cloud" d={`M${moon - 190} 104h150q22 0 26 -9h60q10 9 34 9h130v6h-400z`} fill="#5b2258" opacity=".75" />
    <path d={ridge('v-58l70 -38l60 30l95 -62l80 54l70 -26l85 44l60 -22l80 20v58z')} fill="#55205a" />
    <path d={ridge('v-26l90 -30l80 22l110 -38l120 40l90 -20l110 26v26z')} fill="#2d1342" />
    <g transform="translate(92 190)" fill="#190a2b">
      <path d="M-5 -158h10v20h-10zM-62 -104q34 -8 46 -32h32q12 24 46 32l-4 8h-116zM-74 -62q38 -8 50 -32h48q12 24 50 32l-5 8h-138zM-86 -18q42 -8 54 -32h64q12 24 54 32l-5 8h-162zM-44 -18h88v18h-88zM-30 -58h60v12h-60zM-24 -98h48v10h-48z" />
      <g className="lit"><path d="M-30 -10h14v10h-14zM-7 -10h14v10h-14zM16 -10h14v10h-14zM-16 -55h10v9h-10zM6 -55h10v9h-10z" /></g>
    </g>
    <g transform={`translate(${gate} 190)`}>
      <path d="M-98 0l8 -138h15l-5 138zM98 0l-8 -138h-15l5 138z" fill="#c22f45" /><path d="M-112 -112h224v13h-224zM-7 -140h14v30h-14z" fill="#a92339" />
      <path d="M-134 -164q134 22 268 0l-6 24q-122 14 -256 0z" fill="#d93a50" /><path d="M-138 -170q138 22 276 0l-2 9q-136 20 -272 0z" fill="#2a1030" />
    </g>
  </svg>
}

/** Straw rope along the eaves, hung with folded paper, ward slips and lanterns. */
function Eaves({ width }: { width: number }) {
  return <>{Array.from({ length: Math.ceil(width / 95) }, (_, i) => i % 4 === 2
    ? <span key={i} className="office-lantern" style={{ left: i * 95 + 30, animationDelay: `${i * -0.7}s` }} />
    : <span key={i} className={i % 2 ? 'office-ward' : 'office-shide'} style={{ left: i * 95 + 40, animationDelay: `${i * -0.9}s` }} />)}</>
}

function Room({ office }: { office: Office }) {
  const { lounge, height, lastRow, corridor } = office
  return <div className="office-room" aria-hidden>
    <div className="office-sky" /><Night office={office} /><div className="office-floorboards" />
    <div className="office-rope" /><Eaves width={office.width} />
    <span className="office-post" style={{ left: corridor - 8 }} />
    <div className="office-seal" style={{ left: lounge + 10, top: 208 }} />
    <div className="rug" style={{ left: lounge - 2, top: 478, width: 225, height: 110 }} />
    <div className="sofa" style={at(lounge + 108, 512)}><i /><i /></div>
    <div className="coffee-bar" style={at(lounge + 292, 506)}><i className="machine" /><i className="steam" /><i className="cups" /></div>
    <div className="round-table" style={at(lounge + 177, height - 60)}><i /></div>
    <div className="help-mat" style={{ left: 34, top: lastRow + 166, width: corridor - 190 }}>Needs you</div>
    <Plant x={lounge - 44} y={height - 36} size={1.1} /><Plant x={lounge + 338} y={height - 44} /><Plant x={lounge + 338} y={272} size={0.8} />
    {Array.from({ length: 10 }, (_, i) => <span key={i} className={`office-wisp${i % 3 ? '' : ' blue'}`} style={{ left: `${(i * 37 + 8) % 100}%`, top: 190 + (i * 173) % (height - 230), animationDelay: `${i * -1.3}s` }} />)}
  </div>
}

interface Plane { id: string; type: Message['type']; from: Point; to: Point }

export function OfficeFloor({ onSelect }: { onSelect: (id: string) => void }) {
  const snapshot = useStore((s) => s.snapshot)!
  const selectedId = useStore((s) => s.selectedAgentId)
  const { messages } = snapshot
  const agents = useMemo(() => snapshot.agents.filter(onStaff), [snapshot.agents])
  const still = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, [])
  const crew = crewOf(agents), boss = bossOf(agents)
  const office = useMemo(() => officeFor(crew.length), [crew.length])

  // Idle workers move, and bubbles pick up streamed output, on this slow beat instead of on every chunk.
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) setTurn((t) => t + 1) }, TURN_MS)
    return () => clearInterval(id)
  }, [])

  const host = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ scale: 0, x: 0, y: 0 })
  useEffect(() => {
    const fit = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      const scale = Math.min(width / office.width, height / office.height)
      setView({ scale, x: (width - office.width * scale) / 2, y: (height - office.height * scale) / 2 })
    })
    fit.observe(host.current!)
    return () => fit.disconnect()
  }, [office])

  const places = placeWorkers(agents, office, still ? 0 : turn)
  const positions = useRef(new Map<string, Point>())
  const track = useMemo(() => (id: string, p: Point) => void positions.current.set(id, p), [])

  // A paper plane for each real message between two workers; the ones already there when the office opens stay put.
  const [planes, setPlanes] = useState<Plane[]>([])
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    const fresh = seen.current ? messages.filter((m) => !seen.current!.has(m.id)) : []
    seen.current = new Set(messages.map((m) => m.id))
    if (still || !fresh.length) return
    const find = (id: string) => positions.current.get(id === 'orchestrator' ? bossOf(agents)?.id ?? '' : id)
    const flying = fresh.flatMap((m): Plane[] => {
      const from = find(m.sender), to = find(m.recipient)
      return from && to && from !== to ? [{ id: m.id, type: m.type, from, to }] : []
    })
    if (flying.length) setPlanes((p) => [...p, ...flying].slice(-12))
  }, [messages, agents, still])

  const output = useStore.getState().output
  return <div className="office-canvas" ref={host} role="group" aria-label="Studio floor: where each worker is and what they are doing">
    <div className="office-scene" style={{ width: office.width, height: office.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
      <Room office={office} />
      {office.desks.map((spot, i) => <Desk key={i} spot={spot} agent={crew[i]} away={crew[i] && places.get(crew[i].id) !== spot} />)}
      <Desk spot={office.boss} agent={boss} big />
      {agents.map((agent) => <Worker key={agent.id} agent={agent} spot={places.get(agent.id)!} corridor={office.corridor} still={still} selected={selectedId === agent.id}
        says={activity(agent, snapshot, output)} onSelect={onSelect} track={track} />)}
      {planes.map((p) => <svg key={p.id} className={`plane ${p.type}`} viewBox="0 0 32 28" aria-hidden onAnimationEnd={() => setPlanes((all) => all.filter((x) => x.id !== p.id))}
        style={{ '--x0': `${p.from.x}px`, '--y0': `${p.from.y - 110}px`, '--x1': `${p.to.x}px`, '--y1': `${p.to.y - 110}px` } as CSSProperties}><path d="M1 12L31 1L20 27L14 17z" /><path className="fold" d="M14 17L31 1L11 15z" /></svg>)}
    </div>
  </div>
}
