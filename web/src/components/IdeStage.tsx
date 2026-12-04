import { useEffect, useRef, useState } from 'react'

/*
 * Hero visual for app.ventriee.in: a code-drawn IDE that plays a short, looping
 * "agents build a site" run. Pure DOM + CSS, no images. Static final frame under
 * prefers-reduced-motion.
 */

const PROMPT = 'Build a booking site for a yoga studio'
const CODE: Array<Array<[string, string]>> = [
  [['c1', 'export default'], ['', ' function '], ['c2', 'Hero'], ['', '() {']],
  [['', '  '], ['c1', 'return'], ['', ' <'], ['c2', 'section'], ['', ' className='], ['c3', '"hero"'], ['', '>']],
  [['', '    <'], ['c2', 'h1'], ['', '>'], ['c4', 'Breathe. Move. Belong.'], ['', '</'], ['c2', 'h1'], ['', '>']],
  [['', '    <'], ['c2', 'BookingButton'], ['', ' slots={'], ['c3', 'slots'], ['', '} />']],
  [['', '  </'], ['c2', 'section'], ['', '>']],
  [['', '}']],
]
const TERM = ['$ npm run dev', '  VITE ready in 312 ms', '➜ local: http://localhost:5173']
const AGENTS = ['Planner', 'Coder', 'Reviewer']

// Timeline (ms from loop start).
const T_PROMPT_END = 1900
const T_REPLY = 2300
const T_CODE = 3000
const T_TERM = T_CODE + CODE.length * 260 + 200
const T_PREVIEW = T_TERM + TERM.length * 320 + 150
const T_DONE = T_PREVIEW + 6 * 180 + 400
const LOOP = T_DONE + 3200

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function IdeStage() {
  const reduce = reducedMotion()
  const [t, setT] = useState(reduce ? LOOP - 1 : 0)
  const tiltRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (reduce) return
    const start = performance.now()
    let raf = 0
    let last = -1
    const tick = (now: number) => {
      const v = Math.floor((now - start) % LOOP)
      // ~30 updates per second is plenty for this.
      if (Math.abs(v - last) > 33 || v < last) { last = v; setT(v) }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [reduce])

  useEffect(() => {
    if (reduce) return
    const el = tiltRef.current
    if (!el) return
    const onMove = (e: PointerEvent) => {
      const x = (e.clientX / window.innerWidth) * 2 - 1
      const y = (e.clientY / window.innerHeight) * 2 - 1
      el.style.setProperty('--ry', `${(x * 6).toFixed(2)}deg`)
      el.style.setProperty('--rx', `${(-y * 4).toFixed(2)}deg`)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [reduce])

  const typed = PROMPT.slice(0, Math.max(0, Math.min(PROMPT.length, Math.floor((t / T_PROMPT_END) * PROMPT.length))))
  const codeLines = t < T_CODE ? 0 : Math.min(CODE.length, Math.floor((t - T_CODE) / 260) + 1)
  const termLines = t < T_TERM ? 0 : Math.min(TERM.length, Math.floor((t - T_TERM) / 320) + 1)
  const blocks = t < T_PREVIEW ? 0 : Math.min(6, Math.floor((t - T_PREVIEW) / 180) + 1)
  const done = t >= T_DONE
  const agentState = (i: number) => {
    const startAt = [T_REPLY, T_CODE, T_PREVIEW][i]
    const endAt = [T_CODE, T_PREVIEW, T_DONE][i]
    return t >= endAt ? 'done' : t >= startAt ? 'active' : 'idle'
  }

  return (
    <div className="stage" aria-hidden="true">
      <div className="stage-glow" />
      <div className="stage-floor" />
      <div className="stage-tilt" ref={tiltRef}>
        <div className="stage-win">
          <div className="stage-bar">
            <span className="dot" /><span className="dot" /><span className="dot" />
            <span className="stage-title">yoga-studio — Ventriee</span>
            <span className={`stage-status ${done ? 'ok' : t >= T_REPLY ? 'run' : ''}`}>
              {done ? 'Shipped' : t >= T_REPLY ? 'Agents working' : 'Idle'}
            </span>
          </div>
          <div className="stage-body">
            <div className="stage-side">
              {['Explorer', 'Search', 'Git', 'Agents'].map((s, i) => (
                <div key={s} className={i === 3 ? 'stage-nav on' : 'stage-nav'}>{s}</div>
              ))}
              <div className="stage-agents">
                {AGENTS.map((a, i) => (
                  <div key={a} className={`stage-agent ${agentState(i)}`}>
                    <span className="pip" />{a}
                  </div>
                ))}
              </div>
            </div>

            <div className="stage-main">
              <div className="stage-chat">
                <div className="stage-msg user">
                  {typed}
                  {t < T_PROMPT_END && <span className="caret" />}
                </div>
                {t >= T_REPLY && (
                  <div className="stage-msg agent">Planning 3 tasks: hero, booking, schedule. Starting the coder.</div>
                )}
              </div>
              <div className="stage-split">
                <div className="stage-editor">
                  <div className="stage-file">Hero.tsx</div>
                  {CODE.slice(0, codeLines).map((line, i) => (
                    <div key={i} className="stage-code">
                      <span className="ln">{i + 1}</span>
                      {line.map(([cls, txt], j) => <span key={j} className={cls}>{txt}</span>)}
                    </div>
                  ))}
                </div>
                <div className="stage-term">
                  {TERM.slice(0, termLines).map((l, i) => <div key={i} className={i === 2 ? 'ok' : ''}>{l}</div>)}
                </div>
              </div>
            </div>

            <div className="stage-preview">
              <div className="stage-url">localhost:5173</div>
              <div className="stage-page">
                <div className={`pv nav ${blocks > 0 ? 'in' : ''}`}><i /><b /><b /><b /></div>
                <div className={`pv hero ${blocks > 1 ? 'in' : ''}`}>
                  <span className="t1" /><span className="t2" />
                  <span className={`cta ${blocks > 2 ? 'in' : ''}`} />
                </div>
                <div className="pv-cards">
                  {[3, 4, 5].map((n) => <div key={n} className={`pv card ${blocks > n ? 'in' : ''}`} />)}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className={`stage-toast ${done ? 'in' : ''}`}>
          <span className="pip" /> Reviewer approved · preview ready
        </div>
      </div>
    </div>
  )
}
