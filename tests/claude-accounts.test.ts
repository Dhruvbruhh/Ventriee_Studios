import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

const calls: Array<string | undefined> = []
const stalls: number[] = []
vi.mock('node:os', async (orig) => ({ ...(await orig<typeof import('node:os')>()), homedir: () => home }))
vi.mock('../src/main/engines/cli', () => ({
  runCli: async (o: { env?: Record<string, string>; stallMs?: number }) => {
    stalls.push(o.stallMs ?? 0)
    const dir = o.env?.CLAUDE_CONFIG_DIR
    calls.push(dir)
    // The first account is spent; the second answers.
    return dir
      ? { ok: true, code: 0, timedOut: false, output: '{"result":"done","is_error":false}' }
      : { ok: false, code: 1, timedOut: false, output: '{"result":"Claude AI usage limit reached|1767000000","is_error":true}' }
  }
}))

const home = mkdtempSync(join(tmpdir(), 'claude-home-'))
const { claudeAccountDir, claudeAccounts, claudeAccountSpent, runEngine } = await import('../src/main/engines/engines')
const creds = { get: () => '', getKey: () => '' } as never
const run = () => runEngine({ engine: 'cli-claude', model: '', endpoint: '', system: '', prompt: 'hi', cwd: home, maxTokens: 100, timeoutMs: 5000 }, creds)

beforeAll(() => mkdirSync(claudeAccountDir(2)))
afterAll(() => vi.restoreAllMocks())

it('lists the normal login plus each signed-in extra account', () => {
  expect(claudeAccounts()).toEqual(['', join(home, '.claude-account-2')])
})

it('moves a task to the second account when the first hits its limit, and stays there', async () => {
  const first = await run()
  expect(first.ok).toBe(true)
  expect(first.text).toBe('done')
  expect(calls).toEqual([undefined, join(home, '.claude-account-2')])
  calls.length = 0
  await run()
  expect(calls).toEqual([join(home, '.claude-account-2')])
})

it('only switches for a spent or signed-out account', () => {
  expect(claudeAccountSpent("You've hit your limit · resets 3pm")).toBe(true)
  expect(claudeAccountSpent('Not logged in · Please run /login')).toBe(true)
  expect(claudeAccountSpent('TypeError: x is undefined')).toBe(false)
})

it('never fails Claude for silence, since its JSON mode prints only at the end', async () => {
  stalls.length = 0
  await runEngine({ engine: 'cli-claude', model: '', endpoint: '', system: '', prompt: 'hi', cwd: home, maxTokens: 100, timeoutMs: 600_000, stallMs: 120_000 }, creds)
  expect(stalls[0]).toBe(600_000)
})
