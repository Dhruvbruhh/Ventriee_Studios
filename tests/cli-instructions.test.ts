import { expect, it } from 'vitest'
import { runCli } from '../src/main/engines/cli'
import { buildCliInvocation, openCodeLine, withoutBanner, type EngineRunInput } from '../src/main/engines/engines'

const run = { model: 'm', endpoint: '', system: 'You are the database engineer.', prompt: 'Add a table.', cwd: '.', maxTokens: 1, timeoutMs: 1 }

it('gives every CLI agent its instructions ahead of the task', () => {
  for (const engine of ['cli-opencode', 'cli-claude', 'cli-codex', 'cli-gemini', 'cli-ollama'] as const) {
    expect(buildCliInvocation({ ...run, engine } as EngineRunInput).stdin, engine).toBe('You are the database engineer.\n\nAdd a table.')
  }
  expect(buildCliInvocation({ ...run, engine: 'cli-custom', endpoint: 'tool --ask "{prompt}"' } as EngineRunInput).args.join(' ')).toContain('database engineer')
  expect(buildCliInvocation({ ...run, engine: 'cli-codex', system: '' } as EngineRunInput).stdin).toBe('Add a table.')
})

it('drops the line OpenCode prints before its answer, and nothing else', () => {
  expect(withoutBanner('\x1b[0m\r\n> plan · muse-ember-1.1-free\r\n\x1b[0m\r\n## Objective\n> a · quote')).toBe('## Objective\n> a · quote')
  expect(withoutBanner('## Objective\n> plan · x')).toBe('## Objective\n> plan · x')
})

it('reads an OpenCode worker as plain text and counts its tokens', () => {
  const used = { input: 0, output: 0 }
  const line = (ev: object) => openCodeLine(JSON.stringify(ev), used)
  expect(line({ type: 'tool_use', part: { tool: 'write', state: { input: { path: 'index.html', content: 'Continue? (y/N)' } } } })).toBe('> write index.html\n')
  expect(line({ type: 'step_finish', part: { tokens: { input: 100, output: 7, reasoning: 3, cache: { read: 50, write: 0 } } } })).toBe('')
  expect(line({ type: 'text', part: { text: 'Done.' } })).toBe('Done.\n\n')
  expect(line({ type: 'error', error: { message: 'Model unavailable: x' } })).toBe('Error: Model unavailable: x\n')
  expect(openCodeLine('plain log', used)).toBe('plain log\n')
  expect(used).toEqual({ input: 150, output: 10 })
})

it('maps whole lines only, including a last one without a line end', async () => {
  const code = `process.stdout.write('on'); setTimeout(() => process.stdout.write('e\\ntwo'), 200)`
  const seen: string[] = []
  const r = await runCli({ executable: process.execPath, args: ['-e', code], cwd: '.', timeoutMs: 20_000, mapLine: (l) => { seen.push(l); return `[${l}]` } })
  expect(seen).toEqual(['one', 'two'])
  expect(r.output).toBe('[one][two]')
})
