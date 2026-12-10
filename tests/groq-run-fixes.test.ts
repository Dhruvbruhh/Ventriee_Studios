import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Store } from '../src/main/store'
import { retryAfterSeconds, runEngine } from '../src/main/engines'
import { routeModels } from '../src/shared/routing'
import type { Credentials } from '../src/main/credentials'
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

  it('never routes text-to-speech models', () => {
    const opt = (model: string): ModelOption => ({ provider: 'api-groq', providerLabel: 'Groq', model, configured: true } as ModelOption)
    const chain = routeModels({ role: 'frontend', difficulty: 'low', costPreference: 'balanced', models: [opt('canopylabs/orpheus-v1-english'), opt('openai/gpt-oss-20b')] })
    expect(chain.map((c) => c.option.model)).toEqual(['openai/gpt-oss-20b'])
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
})
