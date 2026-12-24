import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanOutput } from '../orchestration/squeeze'
import { ownEnv } from './cli'

/**
 * Freebuff (free coding agent) has no prompt flag and ignores piped input: it only runs as a
 * terminal app. So a worker run opens it in a pseudo-terminal, writes the full brief to a file
 * in the project, types one short line that points at that file, and waits until Freebuff has
 * been quiet at its prompt again. The brief file is removed afterwards and kept out of git.
 * Checked live with Freebuff on Windows: it created the file the brief asked for.
 */

export interface PtyLike {
  onData(cb: (data: string) => void): void
  onExit(cb: (e: { exitCode: number }) => void): void
  write(data: string): void
  kill(): void
}
export type SpawnPty = (file: string, args: string[], opts: { cwd: string; cols: number; rows: number; env: NodeJS.ProcessEnv }) => PtyLike

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07|\x1b[()][A-Z0-9]/g
/** Freebuff's idle prompt line, shown at start and again when a task is finished. */
const READY = /Enter a coding task|Add to the current task/i
/** Each run gets its own brief file: two runs in one folder once overwrote each other's brief. */
const BRIEF_GLOB = '.ventriee/freebuff-task-*'
let runs = 0
/** One Freebuff session at a time: two at once on one login both hung until the time limit. */
let queue: Promise<unknown> = Promise.resolve()
/** Shown while Freebuff thinks or uses a tool. */
const BUSY = /thinking|working|\bthinkin|\bthinkig|\bthnking/i

/**
 * Freebuff can go minutes without a busy mark while it writes a long file, and real runs were cut
 * off there. So without its answer file it is asked to carry on, and only silence after that ends it.
 */
const NO_ANSWER_WAIT = 10
const MAX_NUDGES = 2

export interface FreebuffRun {
  prompt: string
  cwd: string
  timeoutMs: number
  signal?: AbortSignal
  onChunk?: (text: string) => void
  /** Quiet time at the prompt that counts as finished. */
  settleMs?: number
}

export function runFreebuff(run: FreebuffRun, given?: SpawnPty): Promise<{ ok: boolean; text: string; error?: string }> {
  const next = queue.then(() => runOne(run, given))
  queue = next.catch(() => undefined)
  return next
}

async function runOne(run: FreebuffRun, given?: SpawnPty): Promise<{ ok: boolean; text: string; error?: string }> {
  if (run.signal?.aborted) return { ok: false, text: '', error: 'Stopped' }
  const BRIEF = `.ventriee/freebuff-task-${process.pid}-${++runs}.md`
  // The screen only redraws what changed, so text read from it misses letters. The answer comes from a file.
  const ANSWER = BRIEF.replace(/md$/, 'answer.md')
  let spawn: SpawnPty
  try { spawn = given ?? await defaultSpawn() } catch (error) { return { ok: false, text: '', error: `Terminal support is unavailable: ${(error as Error).message}` } }
  const brief = join(run.cwd, BRIEF)
  mkdirSync(join(run.cwd, '.ventriee'), { recursive: true })
  writeFileSync(brief, run.prompt, 'utf8')
  excludeFromGit(run.cwd)
  const settle = run.settleMs ?? 12_000
  const win = process.platform === 'win32'
  const p = spawn(win ? 'cmd.exe' : 'freebuff', win ? ['/c', 'freebuff', '--cwd', run.cwd, '--trust-agents'] : ['--cwd', run.cwd, '--trust-agents'], { cwd: run.cwd, cols: 160, rows: 50, env: ownEnv() })
  let raw = ''
  let after = ''
  let last = Date.now()
  let sent = false
  // The status line redraws a session timer, so output never goes quiet; busy marks do.
  let lastBusy = 0
  let nudges = 0
  let exited = false
  p.onData((d) => {
    raw += d
    last = Date.now()
    if (sent) {
      after += d
      const plain = d.replace(ANSI, '')
      if (BUSY.test(plain)) lastBusy = Date.now()
      run.onChunk?.(plain)
    }
  })
  p.onExit(() => { exited = true })
  const result = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
    const started = Date.now()
    const stop = (r: { ok: boolean; error?: string }) => { clearInterval(tick); resolve(r) }
    const tick = setInterval(() => {
      if (run.signal?.aborted) return stop({ ok: false, error: 'Stopped' })
      if (exited) return stop(sent && existsSync(join(run.cwd, ANSWER)) ? { ok: true } : { ok: false, error: lastLines(raw) || 'Freebuff closed before finishing the task (is it signed in? run `freebuff login`)' })
      if (Date.now() - started > run.timeoutMs) return stop({ ok: false, error: `Freebuff did not finish within ${Math.round(run.timeoutMs / 60_000)} minutes` })
      const quiet = Date.now() - last
      if (!sent && READY.test(raw.replace(ANSI, '')) && quiet > 2_000) {
        sent = true
        p.write(`Read the file ${BRIEF} in this folder and do everything it asks. When you are done, write your complete final answer (what you changed, how you checked it, and any block the brief asks for) to ${ANSWER}, then stop.`)
        setTimeout(() => p.write('\r'), 400)
        last = Date.now()
      } else if (!sent && Date.now() - started > 90_000) {
        return stop({ ok: false, error: lastLines(raw) || 'Freebuff did not show its prompt (is it signed in? run `freebuff login`)' })
      } else if (sent && lastBusy && READY.test(after.replace(ANSI, ''))) {
        // The prompt counts anywhere since the task was sent: a long final answer is redrawn after it and pushed it out of any tail.
        const idle = Date.now() - lastBusy
        const answered = existsSync(join(run.cwd, ANSWER))
        if (answered ? idle > settle : nudges >= MAX_NUDGES && idle > settle * NO_ANSWER_WAIT) return stop({ ok: true })
        if (!answered && idle > settle * NO_ANSWER_WAIT) {
          nudges++
          lastBusy = Date.now()
          p.write(`Carry on until everything in the brief is done. Then write your complete final answer to ${ANSWER} and stop.`)
          setTimeout(() => p.write('\r'), 400)
        }
      }
    }, 500)
  })
  try { p.kill() } catch { /* already gone */ }
  rmSync(brief, { force: true })
  const answer = join(run.cwd, ANSWER)
  let written = ''
  try { written = readFileSync(answer, 'utf8').trim(); rmSync(answer, { force: true }) } catch { /* not written: the screen text has to do */ }
  // Drop the terminal frame (box lines), spinner words and its own prompt line.
  const text = written || cleanOutput(after.replace(ANSI, '').replace(/[\u2500-\u257F\u2580-\u259F\u2190-\u21FF\u25A0-\u25FF\u2398\u2022]+/g, ' ')).map((l) => l.replace(/\b(thinking|working)\.*|\bthi?n?k?i?n?g?\.\.+/gi, ' ').replace(/\s+/g, ' ').trim()).filter((l) => l && !READY.test(l)).join('\n').trim()
  if (result.ok && !text) return { ok: false, text: '', error: 'Freebuff stopped without an answer' }
  return result.ok ? { ok: true, text: text.slice(-8000) } : { ok: false, text: text.slice(-4000), error: result.error }
}

function lastLines(raw: string) {
  return cleanOutput(raw.replace(ANSI, '')).filter(Boolean).slice(-3).join(' ').slice(0, 300)
}

function excludeFromGit(cwd: string) {
  const info = join(cwd, '.git', 'info')
  if (!existsSync(info)) return
  const file = join(info, 'exclude')
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  if (!text.split(/\r?\n/).includes(BRIEF_GLOB)) appendFileSync(file, `${text && !text.endsWith('\n') ? '\n' : ''}${BRIEF_GLOB}\n`)
}

/** node-pty is the native module the terminal panel already uses; loaded only when Freebuff runs. */
async function defaultSpawn(): Promise<SpawnPty> {
  const pty = await import('node-pty')
  return (file, args, opts) => pty.spawn(file, args, opts) as unknown as PtyLike
}
