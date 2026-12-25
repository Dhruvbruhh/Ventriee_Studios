import { expect, it } from 'vitest'
import { buildCliInvocation, type EngineRunInput } from '../src/main/engines/engines'

const run = { model: 'm', endpoint: '', system: 'You are the database engineer.', prompt: 'Add a table.', cwd: '.', maxTokens: 1, timeoutMs: 1 }

it('gives every CLI agent its instructions ahead of the task', () => {
  for (const engine of ['cli-opencode', 'cli-claude', 'cli-codex', 'cli-gemini', 'cli-ollama'] as const) {
    expect(buildCliInvocation({ ...run, engine } as EngineRunInput).stdin, engine).toBe('You are the database engineer.\n\nAdd a table.')
  }
  expect(buildCliInvocation({ ...run, engine: 'cli-custom', endpoint: 'tool --ask "{prompt}"' } as EngineRunInput).args.join(' ')).toContain('database engineer')
  expect(buildCliInvocation({ ...run, engine: 'cli-codex', system: '' } as EngineRunInput).stdin).toBe('Add a table.')
})
