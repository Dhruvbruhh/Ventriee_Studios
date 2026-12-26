import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { git } from './fixtures/git'
import { execCaptureTool, runChecks, type CheckExec } from '../src/main/checks/checkGate'
import { ensurePackages, missingPackages } from '../src/main/checks/dependencies'
import { visualQa } from '../src/main/checks/visualQa'
import { codexSteps, runEngine } from '../src/main/engines/engines'
import { stopStrays, straysIn } from '../src/main/orchestration/strays'
import { WorktreeService } from '../src/main/orchestration/worktrees'
import { openForReview } from '../src/main/preview/preview'
import type { Credentials } from '../src/main/core/credentials'
import type { EngineKind } from '../src/shared/types'

const dir = () => mkdtempSync(join(tmpdir(), 'ventriee-upkeep-'))
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }

/** A project whose build needs a tool that is declared but not installed, as after a merge. No network. */
function needsTool() {
  const root = dir()
  mkdirSync(join(root, 'tool'))
  writeFileSync(join(root, 'tool/package.json'), JSON.stringify({ name: 'tool', version: '1.0.0', bin: { 'build-it': 'cli.js' } }))
  writeFileSync(join(root, 'tool/cli.js'), '#!/usr/bin/env node\nconsole.log("built")\n')
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'app', scripts: { build: 'build-it' }, devDependencies: { tool: 'file:./tool' } }))
  return root
}

describe('declared packages', { timeout: 60_000 }, () => {
  it('are installed before the checks, without touching the manifest or adding a lock file', async () => {
    const root = needsTool()
    const manifest = readFileSync(join(root, 'package.json'), 'utf8')
    expect(missingPackages(root)).toEqual(['tool'])
    expect(await runChecks(root)).toMatchObject({ ran: true, ok: true, reason: 'npm run build passed' })
    expect(readFileSync(join(root, 'package.json'), 'utf8')).toBe(manifest)
    expect(existsSync(join(root, 'package-lock.json'))).toBe(false)
    expect(await ensurePackages(root, execCaptureTool)).toBeNull()
  })

  it('report a failed install by name instead of a confusing build error, and install once for callers at the same time', async () => {
    const root = needsTool()
    const calls: string[] = []
    const exec: CheckExec = async (command, args) => { calls.push([command, ...args].join(' ')); return { ok: false, out: '404 Not Found' } }
    const both = await Promise.all([ensurePackages(root, exec), ensurePackages(root, exec)])
    expect(calls).toEqual(['npm install --no-save --no-audit --no-fund'])
    expect(both[1]).toMatchObject({ label: 'npm install', ok: false })
    expect(await runChecks(root, exec)).toMatchObject({ ran: true, ok: false, reason: 'npm install failed' })
    writeFileSync(join(root, 'pnpm-lock.yaml'), '')
    await ensurePackages(root, exec)
    expect(calls.at(-1)).toBe('pnpm install --frozen-lockfile')
  })
})

describe('what agents leave running', { timeout: 60_000 }, () => {
  it('is matched by folder, whatever way the path is written, and nothing else is', () => {
    const at = 'C:\\Data\\worktrees\\p\\tsk_1'
    const row = (pid: number, name: string, command: string, path = '') => ({ pid, name, command, path })
    const rows = [
      row(1, 'node.exe', '"node" "C:\\Data\\worktrees\\p\\tsk_1\\node_modules\\.bin\\\\..\\tsx\\cli.mjs" server.ts'),
      row(2, 'node.exe', 'node --import file:///C:/Data/worktrees/p/tsk_1/loader.mjs'),
      row(3, 'node.exe', 'node /c/Data/worktrees/p/tsk_1/server.js'),
      row(4, 'esbuild.exe', 'esbuild --service', 'C:\\Data\\worktrees\\p\\tsk_1\\node_modules\\esbuild.exe'),
      row(5, 'node.exe', 'node C:\\Data\\worktrees\\p\\tsk_10\\server.js'),
      row(6, 'Code.exe', 'Code.exe C:\\Data\\worktrees\\p\\tsk_1\\app.ts'),
      row(7, 'node.exe', 'node server.js'),
      { ...row(8, 'node.exe', 'node server.js'), cwd: `${at}\\` },
      { ...row(9, 'node.exe', 'node server.js'), cwd: `${at}0\\` },
      { ...row(10, 'pwsh.exe', 'pwsh'), cwd: `${at}\\` }
    ]
    expect(straysIn(rows, at).map((r) => r.pid)).toEqual([1, 2, 3, 4, 8])
  })

  it('is looked for again, with more time, when the first look fails', async () => {
    const limits: number[] = []
    const slow = async (ms: number) => { limits.push(ms); if (limits.length === 1) throw new Error('timed out'); return [] }
    expect(await stopStrays(dir(), slow)).toEqual([])
    expect(limits).toEqual([20_000, 60_000])
  })

  // Three looks at the processes, each of which may need its second try on a busy machine.
  it('is stopped, so the worktree can be removed', { timeout: 240_000 }, async () => {
    const root = dir()
    git(root, 'init', '--quiet'); writeFileSync(join(root, 'server.js'), 'setInterval(() => {}, 1000)\n')
    git(root, 'add', '-A'); git(root, 'commit', '--quiet', '-m', 'init')
    const service = new WorktreeService(dir())
    const wt = await service.create('p', root, 'tsk_1')
    const start = () => spawn(process.execPath, ['server.js'], { cwd: wt.path, stdio: 'ignore', detached: true, windowsHide: true })
    const bystander = spawn(process.execPath, ['server.js'], { cwd: root, stdio: 'ignore', windowsHide: true })
    try {
      const first = start()
      await new Promise((done) => setTimeout(done, 300))
      expect((await stopStrays(wt.path)).join()).toContain(String(first.pid))
      const second = start()
      await new Promise((done) => setTimeout(done, 300))
      await service.remove(root, wt)
      expect(existsSync(wt.path)).toBe(false)
      if (process.platform === 'win32') expect(alive(second.pid!)).toBe(false)
      else second.kill('SIGKILL')
      expect(alive(bystander.pid!)).toBe(true)
    } finally { bystander.kill('SIGKILL') }
  })
})

describe('the app during a review', { timeout: 60_000 }, () => {
  const app = (server: string, extra: object = {}) => {
    const root = dir()
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { start: 'node server.js' }, ...extra }))
    writeFileSync(join(root, 'server.js'), server)
    return root
  }

  it('runs until it is closed', async () => {
    const opened = await openForReview(app('require("http").createServer((q, r) => r.end("hello")).listen(process.env.PORT)'))
    if (typeof opened === 'string' || 'crash' in opened) throw new Error(JSON.stringify(opened))
    expect(await (await fetch(opened.url)).text()).toBe('hello')
    await opened.close()
    await expect(fetch(opened.url)).rejects.toThrow()
  })

  it('loads the demo data first, so a check can sign in', async () => {
    const root = app('const users = require("fs").existsSync("users.txt") ? require("fs").readFileSync("users.txt", "utf8") : "nobody"; require("http").createServer((q, r) => r.end(users)).listen(process.env.PORT)',
      { scripts: { start: 'node server.js', seed: 'node seed.js' } })
    writeFileSync(join(root, 'seed.js'), 'require("fs").writeFileSync("users.txt", "nurse")')
    const opened = await openForReview(root)
    if (typeof opened === 'string' || 'crash' in opened) throw new Error(JSON.stringify(opened))
    expect(await (await fetch(opened.url)).text()).toBe('nurse')
    await opened.close()
  })

  it('says why when it cannot be shown', async () => {
    expect(await openForReview(app('throw new Error("no database")'))).toEqual({ crash: expect.stringMatching(/stopped by itself.*no database/s) })
    expect(await openForReview(app('console.log("all done")'))).toMatch(/stopped by itself.*all done/s)
    expect(await openForReview(app('', { devDependencies: { electron: '1' } }))).toContain('own window')
    expect(await openForReview(dir())).toContain('no page')
  })

  it('is not failed for the 401 a signed-out page gets, but is for a real error', async () => {
    const browser = (text: string) => ({
      run: async () => ({ ok: true, results: [{ ok: true, output: 'Sign in to the hospital staff app' }] }),
      logs: () => ({ url: '', console: [{ at: 0, level: 'error', text }] })
    })
    const load = (status: string) => `Failed to load resource: the server responded with a status of ${status}`
    expect((await visualQa(browser(load('401 (Unauthorized)')), 'http://localhost:1', '')).ok).toBe(true)
    expect((await visualQa(browser(load('500 (Internal Server Error)')), 'http://localhost:1', '')).ok).toBe(false)
  })
})

it('counts finished Codex tool steps, not messages or half a line', () => {
  const item = (type: string, event = 'item.completed') => JSON.stringify({ type: event, item: { type } })
  expect(codexSteps([item('reasoning'), item('command_execution', 'item.started'), item('command_execution'), item('file_change'), item('agent_message'), item('mcp_tool_call').slice(0, 30)].join('\n'))).toBe(2)
})

it.each([
  ['codex', `let n = 0; setInterval(() => console.log(JSON.stringify({ type: 'item.completed', item: { type: 'command_execution', id: ++n } })), 100)`],
  // Claude Code stops itself; it answers with this result and exit code 1.
  ['claude', `const at = process.argv.indexOf('--max-turns'); console.log(JSON.stringify({ type: 'result', subtype: at > 0 && process.argv[at + 1] === '3' ? 'error_max_turns' : 'success', is_error: true, num_turns: 3 })); process.exitCode = 1`]
])('stops a %s run at its step limit', { timeout: 30_000 }, async (name, code) => {
  const bin = dir()
  writeFileSync(join(bin, 'fake.js'), code)
  writeFileSync(join(bin, `${name}.cmd`), `@"${process.execPath}" "%~dp0fake.js" %*\r\n`)
  writeFileSync(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, 'fake.js')}" "$@"\n`); chmodSync(join(bin, name), 0o755)
  const path = process.env.PATH
  // Only the stand-in and the system folders: a real codex.exe elsewhere on PATH would win and spend the owner's plan.
  process.env.PATH = [bin, ...(process.platform === 'win32' ? [join(process.env.SystemRoot!, 'System32')] : ['/bin', '/usr/bin'])].join(delimiter)
  try {
    const result = await runEngine({ engine: `cli-${name}` as EngineKind, model: '', endpoint: '', system: '', prompt: 'x', cwd: dir(), maxTokens: 1, timeoutMs: 20_000, maxSteps: 3, writes: true }, {} as Credentials)
    expect(result).toMatchObject({ ok: false, error: 'Session reached its 3 step limit' })
  } finally { process.env.PATH = path }
})
