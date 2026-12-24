import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { leadCandidates, workerPool } from '../src/shared/team'
import { runFreebuff, type PtyLike, type SpawnPty } from '../src/main/engines/freebuff'
import { runEngine } from '../src/main/engines/engines'
import type { EngineKind, ModelOption } from '../src/shared/types'

const m = (provider: string, model = ''): ModelOption => ({ provider, providerLabel: provider, model, free: true, configured: true })

describe('frontier lead', () => {
  const have = (...e: EngineKind[]) => (x: EngineKind) => e.includes(x)

  it('auto picks frontier CLIs first, best first, and frontier APIs only with paid models on', () => {
    expect(leadCandidates({ lead: undefined, leadModel: '', allowPaid: false, available: have('cli-claude', 'cli-codex', 'api-anthropic') }).map((c) => c.engine)).toEqual(['cli-codex', 'cli-claude'])
    expect(leadCandidates({ lead: 'auto', leadModel: '', allowPaid: true, available: have('api-anthropic') }).map((c) => c.engine)).toEqual(['api-anthropic'])
  })

  it('uses the engine and model the owner picked, and nothing when off', () => {
    expect(leadCandidates({ lead: 'cli-claude', leadModel: ' opus ', allowPaid: false, available: have('cli-claude') })).toEqual([{ engine: 'cli-claude', model: 'opus' }])
    expect(leadCandidates({ lead: 'cli-claude', leadModel: '', allowPaid: false, available: have() })).toEqual([])
    expect(leadCandidates({ lead: 'off', leadModel: '', allowPaid: true, available: have('cli-codex') })).toEqual([])
  })
})

describe('worker pool', () => {
  const models = [m('cli-codex'), m('cli-opencode', 'opencode/deepseek-free'), m('cli-freebuff'), m('api-ollama', 'qwen2.5-coder:14b'), m('api-groq', 'llama')]

  it('sends build tasks to OpenCode, Freebuff and local models by default', () => {
    expect(workerPool(models, undefined, true).map((x) => x.provider)).toEqual(['cli-opencode', 'cli-freebuff', 'api-ollama'])
  })

  it('keeps Freebuff out of read-only work, and falls back to every model when no worker is there', () => {
    expect(workerPool(models, undefined, false).map((x) => x.provider)).toEqual(['cli-opencode', 'api-ollama'])
    expect(workerPool([m('cli-codex'), m('api-groq', 'x')], undefined, true).map((x) => x.provider)).toEqual(['cli-codex', 'api-groq'])
    expect(workerPool(models, [], true)).toHaveLength(5)
  })
})

/** A fake Freebuff: shows its prompt, then on the typed line "works" and shows the prompt again. */
function fakeFreebuff(opts: { signedIn?: boolean; work?: (cwd: string) => void; redraw?: string } = {}) {
  const typed: string[] = []
  const spawn: SpawnPty = (_file, _args, o) => {
    let data: (d: string) => void = () => undefined
    let exit: (e: { exitCode: number }) => void = () => undefined
    let worked = false
    const pty: PtyLike = {
      onData: (cb) => { data = cb },
      onExit: (cb) => { exit = cb },
      write: (d) => {
        typed.push(d)
        // It works once; being asked to carry on changes nothing.
        if (d !== '\r' || worked) return
        worked = true
        setTimeout(() => data('\x1b[2mthinking...\x1b[0m'), 50)
        setTimeout(() => { opts.work?.(o.cwd); data('working... Created hello.txt\n') }, 150)
        // the session timer keeps redrawing after the work is done
        for (let i = 1; i < 8; i++) setTimeout(() => data(`\x1b[22;1H 1h 2m left \u2502 ${i}s`), 200 + i * 100)
        setTimeout(() => data('\n\u256d\u2500\u2500\u256e Enter a coding task or / for commands'), 300)
        if (opts.redraw) setTimeout(() => data(opts.redraw!), 320)
      },
      kill: () => undefined
    }
    setTimeout(() => (opts.signedIn === false ? exit({ exitCode: 1 }) : data('\u256d\u2500\u256e Enter a coding task or / for commands')), 20)
    return pty
  }
  return { spawn, typed }
}

describe('Freebuff worker', { timeout: 20_000 }, () => {
  const dir = () => { const d = mkdtempSync(join(tmpdir(), 'ventriee-fb-')); mkdirSync(join(d, '.git', 'info'), { recursive: true }); return d }

  it('hands over the brief through a file, waits through the timer redraws, and cleans up', async () => {
    const cwd = dir()
    let briefSeen = ''
    const fb = fakeFreebuff({ work: (c) => { const f = readdirSync(join(c, '.ventriee')).find((n) => n.startsWith('freebuff-task-')); briefSeen = f ? readFileSync(join(c, '.ventriee', f), 'utf8') : '' } })
    const r = await runFreebuff({ prompt: 'Build the pricing page', cwd, timeoutMs: 10_000, settleMs: 100 }, fb.spawn)
    expect(r.ok).toBe(true)
    expect(briefSeen).toBe('Build the pricing page')
    expect(fb.typed[0]).toMatch(/\.ventriee\/freebuff-task-\d+-\d+\.md/)
    expect(r.text).toContain('Created hello.txt')
    expect(r.text).not.toMatch(/[\u2500-\u257F]|Enter a coding task/)
    expect(readdirSync(join(cwd, '.ventriee'))).toEqual([])
    expect(readFileSync(join(cwd, '.git', 'info', 'exclude'), 'utf8')).toContain('.ventriee/freebuff-task-*')
  })

  it('finishes when a long answer is redrawn after the prompt, and takes the answer from its file', async () => {
    const cwd = dir()
    const fb = fakeFreebuff({ redraw: 'x'.repeat(5000) })
    const spawn: SpawnPty = (f, a, o) => {
      const pty = fb.spawn(f, a, o)
      return { ...pty, write: (d) => { const at = /to (\S+answer\.md)/.exec(d)?.[1]; if (at) writeFileSync(join(cwd, at), 'Every letter is here.\n'); pty.write(d) } }
    }
    const started = Date.now()
    const r = await runFreebuff({ prompt: 'x', cwd, timeoutMs: 15_000, settleMs: 300 }, spawn)
    expect(r).toMatchObject({ ok: true, text: 'Every letter is here.' })
    expect(Date.now() - started).toBeLessThan(10_000)
    expect(readdirSync(join(cwd, '.ventriee'))).toEqual([])
  })

  it('waits through a pause for thought until the answer file is there', async () => {
    const cwd = dir()
    let show = (_: string) => {}
    let close = () => {}
    const spawn: SpawnPty = () => {
      setTimeout(() => show('Enter a coding task'), 10)
      return {
        onData: (cb) => { show = cb }, onExit: (cb) => { close = () => cb({ exitCode: 0 }) }, kill: () => close(),
        write: (d) => {
          const file = /\.ventriee\/freebuff-task-[\d-]+\.answer\.md/.exec(d)?.[0]
          if (!file) return
          show('thinking... Add to the current task')
          setTimeout(() => { writeFileSync(join(cwd, file), 'Built the app.'); show('working Add to the current task') }, 1500)
        }
      }
    }
    expect(await runFreebuff({ prompt: 'x', cwd, timeoutMs: 15_000, settleMs: 300 }, spawn)).toEqual({ ok: true, text: 'Built the app.' })
  })

  it('asks a silent Freebuff to carry on instead of taking half the work', async () => {
    const cwd = dir()
    const typed: string[] = []
    let show = (_: string) => {}
    const spawn: SpawnPty = () => {
      setTimeout(() => show('Enter a coding task'), 10)
      return {
        onData: (cb) => { show = cb }, onExit: () => undefined, kill: () => undefined,
        write: (d) => {
          if (d === '\r') return
          typed.push(d)
          if (typed.length === 1) return show('thinking... Add to the current task')
          writeFileSync(join(cwd, /\.ventriee\/freebuff-task-[\d-]+\.answer\.md/.exec(d)![0]), 'Finished the rest.')
        }
      }
    }
    expect(await runFreebuff({ prompt: 'x', cwd, timeoutMs: 15_000, settleMs: 100 }, spawn)).toEqual({ ok: true, text: 'Finished the rest.' })
    expect(typed[1]).toMatch(/^Carry on/)
  })

  it('runs two Freebuff jobs in one folder one after the other, each with its own brief', async () => {
    const cwd = dir()
    const seen: string[] = []
    const fb = fakeFreebuff({ work: (c) => { for (const f of readdirSync(join(c, '.ventriee'))) seen.push(readFileSync(join(c, '.ventriee', f), 'utf8')) } })
    const [a, b] = await Promise.all([
      runFreebuff({ prompt: 'task A', cwd, timeoutMs: 10_000, settleMs: 100 }, fb.spawn),
      runFreebuff({ prompt: 'task B', cwd, timeoutMs: 10_000, settleMs: 100 }, fb.spawn)
    ])
    expect(a.ok && b.ok).toBe(true)
    expect(seen).toEqual(['task A', 'task B'])
  })

  it('does not hand a host Claude Code session to Freebuff', async () => {
    vi.stubEnv('CLAUDECODE', '1')
    vi.stubEnv('CLAUDE_CODE_TEST_TOKEN', 'x')
    vi.stubEnv('VENTRIEE_TEST_KEEP', 'yes')
    let env: NodeJS.ProcessEnv = {}
    const fb = fakeFreebuff({ signedIn: false })
    try {
      await runFreebuff({ prompt: 'x', cwd: dir(), timeoutMs: 5_000 }, (file, args, o) => { env = o.env; return fb.spawn(file, args, o) })
    } finally { vi.unstubAllEnvs() }
    expect(env.VENTRIEE_TEST_KEEP).toBe('yes')
    expect(env.CLAUDECODE).toBeUndefined()
    expect(env.CLAUDE_CODE_TEST_TOKEN).toBeUndefined()
  })

  it('reports a Freebuff that closes before taking the task', async () => {
    const r = await runFreebuff({ prompt: 'x', cwd: dir(), timeoutMs: 5_000 }, fakeFreebuff({ signedIn: false }).spawn)
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/freebuff login/)
  })

  it('refuses planning and review prompts, which Freebuff cannot answer', async () => {
    const r = await runEngine({ engine: 'cli-freebuff', model: '', endpoint: '', system: '', prompt: 'plan', cwd: dir(), writes: false, maxTokens: 10, timeoutMs: 1000 } as never, {} as never)
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/only takes build tasks/)
  })
})
