import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Store } from '../src/main/core/store'
import { retryAfterSeconds, runEngine } from '../src/main/engines/engines'
import { failureScope, routeModels } from '../src/shared/routing'
import type { Credentials } from '../src/main/core/credentials'
import type { ModelOption, Task } from '../src/shared/types'

// Found by a real Groq run: each of these stopped or slowed a one-line typo fix.
describe('Groq run fixes', () => {
  it('updateTask treats an undefined field as unchanged (node:sqlite cannot bind undefined)', () => {
    const s = new Store(join(mkdtempSync(join(tmpdir(), 'vent-groq-')), 'ventriee.db'))
    const p = s.createProject({ name: 'p', path: 'C:/tmp/p', description: '' })
    const task: Task = { id: 'tsk_1', projectId: p.id, parentId: null, title: 't', description: '', acceptance: '',
      role: 'frontend', agentId: null, status: 'todo', dependsOn: [], output: '', review: 'kept',
      attempts: 0, phase: 'build', createdAt: Date.now(), updatedAt: Date.now() }
    s.insertTask(task)
    s.updateTask('tsk_1', { status: 'review', review: undefined })
    expect(s.task('tsk_1')).toMatchObject({ status: 'review', review: 'kept' })
  })

  it('learns how far a failure reaches instead of listing model names', () => {
    expect(failureScope('The provider rejected the API key (HTTP 401): Token is invalid or expired.')).toBe('provider')
    expect(failureScope('Exit code 1: API Error: Connection refused (ECONNREFUSED)')).toBe('provider')
    expect(failureScope('HTTP 400: The model `canopylabs/orpheus-v1-english` requires terms acceptance.')).toBe('model')
    expect(failureScope('HTTP 404: model_not_found')).toBe('model')
    // Seen in a real run: six of OpenCode's free models said this while two others still worked, so it is per model.
    expect(failureScope('Exit code 1: Error: Free usage limit reached. Connect a provider or switch models.')).toBe('model')
    expect(failureScope('Exit code 1: Error: Usage limit reached for this model.')).toBe('model')
    expect(failureScope('Rate limit or quota reached (HTTP 429): try again in 6s')).toBe(null)
    expect(failureScope('The provider had a server error (HTTP 503)')).toBe(null)
  })

  it('retries once at the max_tokens cap the provider names', async () => {
    const sent: number[] = []
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const max = JSON.parse(String(init?.body)).max_tokens as number
      sent.push(max)
      if (max > 4096) return new Response('{"error":{"message":"`max_tokens` must be less than or equal to `4096`"}}', { status: 400 })
      return new Response('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
    })
    try {
      const r = await runEngine({ engine: 'api-custom', model: 'allam-2-7b', endpoint: 'http://localhost:1234',
        system: '', prompt: 'hi', cwd: '.', maxTokens: 16000, timeoutMs: 5000 }, { get: () => null } as unknown as Credentials)
      expect(sent).toEqual([16000, 4096])
      expect(r.ok).toBe(true)
      expect(r.text).toBe('ok')
    } finally { fetchMock.mockRestore() }
  })

  it('reads how long a 429 asks to wait', () => {
    expect(retryAfterSeconds(null, 'Please try again in 6.2s. Need more tokens?')).toBe(6.2)
    expect(retryAfterSeconds(null, 'Please try again in 1m30.5s')).toBe(90.5)
    expect(retryAfterSeconds(null, 'try again in 450ms')).toBe(0.45)
    expect(retryAfterSeconds('3', '')).toBe(3)
    expect(retryAfterSeconds(null, 'quota exhausted')).toBe(null)
  })

  it('waits out a short per-minute limit once instead of failing', async () => {
    let calls = 0
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls++
      if (calls === 1) return new Response('{"error":{"message":"Rate limit reached. Please try again in 0.1s."}}', { status: 429 })
      return new Response('data: {"choices":[{"delta":{"content":"plan"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
    })
    try {
      const r = await runEngine({ engine: 'api-custom', model: 'm', endpoint: 'http://localhost:1234',
        system: '', prompt: 'hi', cwd: '.', maxTokens: 100, timeoutMs: 5000 }, { get: () => null } as unknown as Credentials)
      expect(calls).toBe(2)
      expect(r.text).toBe('plan')
    } finally { fetchMock.mockRestore() }
  })

  it('drops a model that keeps failing this kind of task, but never empties the chain', () => {
    const opt = (model: string): ModelOption => ({ provider: 'api-groq', providerLabel: 'Groq', model, configured: true } as ModelOption)
    const outcomes = [{ model: 'allam-2-7b', role: 'frontend', difficulty: 'low' as const, samples: 6, passed: 0, rework: 0, failed: 6 }]
    const both = routeModels({ role: 'frontend', difficulty: 'low', costPreference: 'balanced', models: [opt('allam-2-7b'), opt('openai/gpt-oss-20b')], outcomes } as never)
    expect(both.map((c) => c.option.model)).toEqual(['openai/gpt-oss-20b'])
    const only = routeModels({ role: 'frontend', difficulty: 'low', costPreference: 'balanced', models: [opt('allam-2-7b')], outcomes } as never)
    expect(only.map((c) => c.option.model)).toEqual(['allam-2-7b'])
  })
})
