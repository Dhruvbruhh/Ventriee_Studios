import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { jevRelevance } from '../src/main/engines/jev'

function setupMemory() {
  const userData = mkdtempSync(join(tmpdir(), 'ventriee-jev-'))
  const store = new Store(join(userData, 'ventriee.db'))
  const memory = new MemoryService(store, userData)
  return { store, memory }
}

type Req = { url: string; headers: Record<string, string>; body: any }
type FetchHandler = (req: Req) => { status?: number; json?: unknown; badJson?: boolean; reject?: boolean } | Promise<{ status?: number; json?: unknown; badJson?: boolean; reject?: boolean }>

function installFetch(handler: FetchHandler) {
  const captured: Req[] = []
  const fetchImpl: typeof fetch = async (url: any, init: any) => {
    const req: Req = { url: String(url), headers: init?.headers ?? {}, body: JSON.parse(init?.body ?? '{}') }
    captured.push(req)
    const r = await handler(req)
    if (r.reject) throw new Error('network down')
    if (r.badJson) return { ok: true, status: 200, json: async () => { throw new Error('bad json') } } as unknown as Response
    if (r.status !== undefined && r.status !== 200) {
      return { ok: false, status: r.status, json: async () => ({}) } as unknown as Response
    }
    return { ok: true, status: 200, json: async () => r.json } as unknown as Response
  }
  ;(globalThis as unknown as { fetch: typeof fetch }).fetch = fetchImpl
  return { captured, fetchImpl }
}

const restoreFetch = () => delete (globalThis as unknown as Record<string, unknown>).fetch

describe('jevRelevance', () => {
  it('sends one noul question per doc, clips long text, and returns nouls in order', async () => {
    let captured: Req | null = null
    const longBody = 'x'.repeat(3000)
    const fetchImpl: typeof fetch = async (_url: any, init: any) => {
      captured = { url: String(_url), headers: init.headers, body: JSON.parse(init.body) }
      return {
        ok: true,
        status: 200,
        json: async () => ({ answers: { m0: { type: 'noul', noul: 0.9 }, m1: { type: 'noul', noul: 0.2 } } })
      } as unknown as Response
    }
    const out = await jevRelevance('key123', 'task ' + 'y'.repeat(3000), [{ title: 'a', body: longBody }, { title: 'b', body: 'short' }], { fetch: fetchImpl })
    expect(out).toEqual([0.9, 0.2])
    expect(captured!.headers.Authorization).toBe('Bearer key123')
    expect(captured!.body.model).toBe('jev-latest')
    expect(Object.keys(captured!.body.questions)).toEqual(['m0', 'm1'])
    expect(captured!.body.state.task.length).toBe(2000)
    expect(captured!.body.state.memories.m0.body.length).toBe(2000)
    expect(captured!.body.state.memories.m1.body).toBe('short')
  })

  it('turns missing, non-finite and out-of-range nouls into null', async () => {
    const fetchImpl: typeof fetch = async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          answers: {
            m0: { type: 'noul', noul: 0.5 },
            m1: {},
            m2: { type: 'noul', noul: Infinity },
            m3: { type: 'noul', noul: 1.5 }
          }
        })
      }) as unknown as Response
    const out = await jevRelevance('k', 't', [{ title: 'a', body: 'b' }, { title: 'a', body: 'b' }, { title: 'a', body: 'b' }, { title: 'a', body: 'b' }], { fetch: fetchImpl })
    expect(out).toEqual([0.5, null, null, null])
  })

  it('throws on non-200, bad JSON and network failure, without leaking the key', async () => {
    const key = 'sk_super_secret_zzz'
    const cases = [
      { status: 500 },
      { badJson: true },
      { reject: true }
    ]
    const mem = 'UNIQUEMEMORYCONTENT'
    for (const c of cases) {
      const err = await jevRelevance(key, mem, [{ title: 'a', body: mem }], {
        fetch: installFetch(() => c).fetchImpl
      }).catch((e: Error) => e)
      expect(err).toBeInstanceOf(Error)
      expect(err.message).not.toContain(key)
      expect(err.message).not.toContain(mem)
      restoreFetch()
    }
  })

  it('rejects when the request times out (abort), without leaking the key', async () => {
    const abortFetch = (_url: any, init: any) =>
      new Promise<never>((_, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })
    const err = await jevRelevance('sk_secret', 'task', [{ title: 'a', body: 'b' }], { fetch: abortFetch as unknown as typeof fetch, timeoutMs: 20 }).catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect(err.message).not.toContain('sk_secret')
  })
})

describe('retrieveRanked', () => {
  it('without a key, never calls fetch and matches plain retrieval', async () => {
    const { memory } = setupMemory()
    memory.save({ path: 'projects/p/a.md', title: 'Auth', body: 'login token flow', scope: 'project', projectId: 'p' })
    const spy = vi.fn(async () => { throw new Error('must not be called') })
    installFetch(() => ({ json: { answers: {} } }))
    try {
      ;(globalThis as unknown as { fetch: typeof fetch }).fetch = spy as unknown as typeof fetch
      const got = await memory.retrieveRanked('p', 'login', 5, {})
      const plain = memory.retrieve('p', 'login', 5)
      expect(got.map((m) => m.id)).toEqual(plain.map((m) => m.id))
      expect(spy).not.toHaveBeenCalled()
    } finally {
      restoreFetch()
    }
  })

  it('drops low scores, keeps pinned, orders pinned first then high-to-low, and keeps null', async () => {
    const { memory } = setupMemory()
    memory.save({ path: 'projects/p/high.md', title: 'High', body: 'high relevance blueprint', scope: 'project', projectId: 'p' })
    memory.save({ path: 'projects/p/mid.md', title: 'Mid', body: 'mid relevance data model', scope: 'project', projectId: 'p' })
    memory.save({ path: 'projects/p/low.md', title: 'Low', body: 'low relevance leftover', scope: 'project', projectId: 'p' })
    memory.save({ path: 'projects/p/null.md', title: 'Null', body: 'null relevance odd doc', scope: 'project', projectId: 'p' })
    memory.save({ path: 'projects/p/pin.md', title: 'Pinned', body: 'pinned keeper', pinned: true, scope: 'project', projectId: 'p' })

    const byTitle: Record<string, number | null> = { High: 0.99, Mid: 0.6, Low: 0.1, Null: null, Pinned: 0.1 }
    installFetch((req) => {
      const answers: Record<string, { type: 'noul'; noul: number | null }> = {}
      for (const name of Object.keys(req.body.questions)) {
        const title = req.body.state.memories[name].title
        answers[name] = { type: 'noul', noul: byTitle[title] ?? null }
      }
      return { json: { answers } }
    })
    try {
      const result = await memory.retrieveRanked('p', 'relevance', 10, { key: 'k' })
      expect(result.map((d) => d.title)).toEqual(['Pinned', 'High', 'Mid', 'Null'])
      expect(result.map((d) => d.title)).not.toContain('Low')
    } finally {
      restoreFetch()
    }
  })

  it.each([
    ['HTTP 500', { status: 500 }],
    ['bad JSON', { badJson: true }],
    ['timeout (abort)', 'abort']
  ])('%s falls back to keyword results and calls onError', async (_label, scenario) => {
    const { memory } = setupMemory()
    memory.save({ path: 'projects/p/a.md', title: 'Auth', body: 'login token flow', scope: 'project', projectId: 'p' })
    if (scenario === 'abort') {
      ;(globalThis as unknown as { fetch: typeof fetch }).fetch = ((_url: any, init: any) =>
        new Promise<never>((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))) as unknown as typeof fetch
    } else {
      installFetch(() => scenario as { status?: number; badJson?: boolean })
    }
    try {
      let msg = ''
      const result = await memory.retrieveRanked('p', 'login', 5, {
        key: 'sk_secret_key_x',
        onError: (m) => { msg = m }
      })
      const plain = memory.retrieve('p', 'login', 5)
      expect(result.map((m) => m.id)).toEqual(plain.map((m) => m.id))
      expect(msg.length).toBeGreaterThan(0)
      expect(msg).not.toContain('sk_secret_key_x')
    } finally {
      restoreFetch()
    }
  }, 10000)

  it('redacts secrets in the request body and query', async () => {
    const { memory } = setupMemory()
    const SECRET = 'sk_live_SUPERSECRET123'
    memory.save({ path: 'projects/p/s.md', title: 'Secret', body: `config token ${SECRET}`, scope: 'project', projectId: 'p' })
    const { captured } = installFetch(() => ({ json: { answers: {} } }))
    try {
      await memory.retrieveRanked('p', `use ${SECRET}`, 5, {
        key: 'k',
        redact: (s) => s.replaceAll(SECRET, '[REDACTED]')
      })
      const raw = JSON.stringify(captured[0].body)
      expect(raw).not.toContain(SECRET)
      expect(raw).toContain('[REDACTED]')
    } finally {
      restoreFetch()
    }
  })
})
