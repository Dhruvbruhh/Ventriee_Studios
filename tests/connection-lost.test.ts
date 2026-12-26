import { beforeEach, expect, it, vi } from 'vitest'

const runs: Array<{ ok: boolean; output: string }> = [], asked: string[] = [], lookups: boolean[] = []
vi.mock('../src/main/engines/cli', () => ({
  runCli: async (input: { args: string[]; input?: string }) => {
    if (input.args.includes('--help')) return { ok: true, code: 0, output: '' }
    asked.push(input.input ?? '')
    const next = runs.shift()!
    return { ok: next.ok, code: next.ok ? 0 : 1, output: next.output }
  }
}))
vi.mock('node:dns/promises', () => ({ lookup: async () => { if (!lookups.shift()) throw new Error('ENOTFOUND') } }))
vi.mock('node:timers/promises', () => ({ setTimeout: async () => undefined }))

import { lostHost, runEngine, type EngineRunInput } from '../src/main/engines/engines'
import type { Credentials } from '../src/main/core/credentials'

const base = { engine: 'cli-opencode', model: 'opencode/big-pickle', endpoint: '', system: '', prompt: 'build', cwd: '.', maxTokens: 1, timeoutMs: 1000 } as EngineRunInput
const down = { ok: false, output: 'reading files\n> plan · big-pickle\nError: getaddrinfo ENOTFOUND opencode.ai' }
const run = (input = base) => runEngine(input, {} as Credentials)
beforeEach(() => { runs.length = asked.length = lookups.length = 0 })

it('waits for the connection and runs the same model again', async () => {
  runs.push(down, { ok: true, output: 'done' }); lookups.push(false, false, true)
  expect(await run()).toMatchObject({ ok: true, text: 'done' })
  expect(asked).toHaveLength(2)
  expect(lookups).toHaveLength(0)
})

it('does not wait for other failures, a stopped run or a mistyped custom endpoint', async () => {
  runs.push({ ok: false, output: 'Error: Free usage limit reached' }, down, down)
  expect((await run()).ok).toBe(false)
  const stopped = new AbortController(); stopped.abort()
  expect((await run({ ...base, signal: stopped.signal })).ok).toBe(false)
  expect((await run({ ...base, engine: 'cli-custom', endpoint: 'my-tool' })).ok).toBe(false)
  expect(asked).toHaveLength(3)
})

it('gives up after two more tries', async () => {
  runs.push(down, down, down); lookups.push(true, true)
  expect(lostHost((await run()).error)).toBe('opencode.ai')
  expect(asked).toHaveLength(3)
})
