import { expect, it } from 'vitest'
import { buildCliInvocation, withoutBanner, type EngineRunInput } from '../src/main/engines/engines'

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
