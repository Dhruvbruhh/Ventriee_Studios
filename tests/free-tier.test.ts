import { describe, expect, it } from 'vitest'
import { freeHint } from '../src/main/orchestration/planning'
import { deriveProfile } from '../src/shared/routing'

describe('free model tier', () => {
  it('marks Groq and NVIDIA NIM models free, OpenRouter only with :free', () => {
    expect(freeHint('llama-3.3-70b-versatile', undefined, 'api-groq')).toBe(true)
    expect(freeHint('meta/llama-3.1-8b-instruct', undefined, 'api-nvidia')).toBe(true)
    expect(freeHint('qwen/qwen3-coder:free', undefined, 'api-openrouter')).toBe(true)
    expect(freeHint('anthropic/claude-sonnet-5', undefined, 'api-openrouter')).toBe(false)
    expect(freeHint('gpt-5', undefined, 'api-openai')).toBeNull()
  })

  it('routes a free model into the free cost tier', () => {
    const p = deriveProfile({ provider: 'api-nvidia', providerLabel: 'NVIDIA NIM', model: 'meta/llama-3.1-8b-instruct', free: true, configured: true })
    expect(p.costTier).toBe('free')
  })
})
