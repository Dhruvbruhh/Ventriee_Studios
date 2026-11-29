import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  parseJsonObject, parsePlanShape, parseRouteShape, parseRecoverShape, parseCompressShape,
  planDet, routeDet, recoverDet, compressDet, sanitizePlanNeeds, recoverGuard,
  PLAN_SCHEMA, ROUTE_SCHEMA, RECOVER_SCHEMA, COMPRESS_SCHEMA
} from '../src/main/conductor-core'
import { Conductor, IDLE_UNLOAD_MS } from '../src/main/conductor'
import type { ModelOption } from '../src/shared/types'

const options: ModelOption[] = [
  { provider: 'p1', providerLabel: 'Local', model: 'tiny-3b', free: true, configured: true },
  { provider: 'p1', providerLabel: 'Local', model: 'mid-8b', free: true, configured: true },
  { provider: 'p2', providerLabel: 'Hosted', model: 'big-pro', free: false, configured: true }
]

describe('schemas and validators', () => {
  it('accepts a valid plan', () => {
    const plan = { tasks: [{ title: 'Build the landing page', kind: 'build', prompt: 'Build the page', needs: ['research'] }] }
    expect(parseJsonObject(JSON.stringify(plan))).toEqual(plan)
    expect(parsePlanShape(plan)).toEqual(plan)
    expect(PLAN_SCHEMA).toHaveProperty('required')
  })

  it('plan schema requires 3-8 tasks', () => {
    const tasks = (PLAN_SCHEMA.properties as Record<string, any>).tasks
    expect(tasks.minItems).toBe(3)
    expect(tasks.maxItems).toBe(8)
  })

  it('rejects a plan with a bad kind', () => {
    const bad = { tasks: [{ title: 'x', kind: 'not-a-kind', prompt: 'p', needs: [] }] }
    expect(parsePlanShape(bad)).toBeNull()
  })

  it('rejects a plan with a missing field', () => {
    expect(parsePlanShape({ tasks: [{ title: 'x', kind: 'build', prompt: 'p' }] })).toBeNull()
  })

  it('validates a route', () => {
    const route = { engine: 'p1', model: 'tiny-3b', why: 'cheapest fit' }
    expect(parseRouteShape(route)).toEqual(route)
    expect(parseRouteShape({ engine: 'p1', model: 'tiny-3b' })).toBeNull()
  })

  it('validates a recovery decision and rejects unknown actions', () => {
    const rec = { action: 'fallback' as const, engine: 'p2', note: 'move on' }
    expect(parseRecoverShape(rec)).toEqual(rec)
    expect(parseRecoverShape({ action: 'explode', note: 'nope' })).toBeNull()
    expect(parseRecoverShape({ action: 'retry' })).toBeNull()
  })

  it('validates a compression result', () => {
    expect(parseCompressShape({ text: 'short' })).toEqual({ text: 'short' })
    expect(parseCompressShape({})).toBeNull()
    expect(parseCompressShape('not json')).toBeNull()
  })

  it('rejects non-object JSON', () => {
    expect(parseJsonObject('"just a string"')).toBeNull()
    expect(parseJsonObject('not json')).toBeNull()
  })
})

describe('deterministic fallbacks', () => {
  it('planDet returns a runnable task list', () => {
    const { tasks } = planDet('A small website with a contact page')
    expect(tasks.length).toBeGreaterThan(0)
    for (const t of tasks) {
      expect(t.title).toBeTruthy()
      expect(['research', 'design', 'build', 'review', 'qa', 'deploy']).toContain(t.kind)
      expect(t.prompt).toBeTruthy()
      expect(Array.isArray(t.needs)).toBe(true)
    }
  })

  it('routeDet picks the top ranked model', () => {
    const route = routeDet({ title: 't', kind: 'build', prompt: 'p', needs: [] }, options)
    expect(route).not.toBeNull()
    expect(route!.model).toBeTruthy()
    expect(route!.why).toBeTruthy()
  })

  it('routeDet returns null with no engines', () => {
    expect(routeDet({ title: 't', kind: 'build', prompt: 'p', needs: [] }, [])).toBeNull()
  })

  it('recoverDet is a safe ladder: retry, fallback, then wait/ask', () => {
    const task = { title: 'task' }
    expect(recoverDet(task, 'timeout', []).action).toBe('retry')
    expect(recoverDet(task, '500', ['a']).action).toBe('retry')
    expect(recoverDet(task, '500', ['a', 'b']).action).toBe('fallback')
    expect(recoverDet(task, '500', ['a', 'b', 'c']).action).toBe('fallback')
    // Four failures with a transient error -> wait; a permanent one -> ask.
    expect(recoverDet(task, 'rate limited, try later', ['a', 'b', 'c', 'd']).action).toBe('wait')
    expect(recoverDet(task, 'invalid model name', ['a', 'b', 'c', 'd']).action).toBe('ask')
  })

  it('compressDet truncates to budget but keeps head and tail', () => {
    const big = 'a'.repeat(4000)
    const out = compressDet(big, 300)
    expect(out.length).toBeLessThan(big.length)
    expect(out).toContain('compressed')
    expect(out.startsWith('a'.repeat(10))).toBe(true)
    expect(out.endsWith('a'.repeat(10))).toBe(true)
  })

  it('compressDet returns the original when it already fits', () => {
    const small = 'hello world'
    expect(compressDet(small, 1000)).toBe(small)
  })
})

describe('C12: plan sanity guard', () => {
  it('drops needs entries that are not titles of earlier tasks', () => {
    const plan = {
      tasks: [
        { title: 'Research', kind: 'research' as const, prompt: 'p', needs: ['Research'] },
        { title: 'Build', kind: 'build' as const, prompt: 'p', needs: ['We', 'Research', 'X'] },
        { title: 'Deploy', kind: 'deploy' as const, prompt: 'p', needs: ['Build', 'Later', 'Research'] }
      ]
    }
    const out = sanitizePlanNeeds(plan)
    expect(out.tasks[0].needs).toEqual([]) // can't depend on itself
    expect(out.tasks[1].needs).toEqual(['Research'])
    expect(out.tasks[2].needs).toEqual(['Build', 'Research'])
  })
})

describe('C13: recovery decision guard', () => {
  const engines: ModelOption[] = [
    { provider: 'p1', providerLabel: 'Local', model: 'a', free: true, configured: true },
    { provider: 'p2', providerLabel: 'Hosted', model: 'b', free: false, configured: true }
  ]

  it('auth errors always ask the owner, whatever the model said', () => {
    const d = { action: 'retry' as const, note: 'retry' }
    expect(recoverGuard(d, '401 Unauthorized', [], engines).action).toBe('ask')
    expect(recoverGuard(d, '403 forbidden', [], engines).action).toBe('ask')
  })

  it('rate limit / quota / 5xx falls back to an untried engine', () => {
    expect(recoverGuard({ action: 'retry' as const, note: 'x' }, '429 Too Many Requests', [], engines).action).toBe('fallback')
    expect(recoverGuard({ action: 'retry' as const, note: 'x' }, 'quota exceeded', ['a'], engines).action).toBe('fallback')
    expect(recoverGuard({ action: 'retry' as const, note: 'x' }, '502 Bad Gateway', ['a'], engines).action).toBe('fallback')
  })

  it('rate limit with every engine tried waits instead', () => {
    const d = recoverGuard({ action: 'retry' as const, note: 'x' }, '429 rate limit', ['a', 'b'], engines)
    expect(d.action).toBe('wait')
  })

  it('never retries the same engine more than once', () => {
    // One attempt so far: one retry is still within budget.
    expect(recoverGuard({ action: 'retry' as const, note: 'x' }, 'timeout', ['a'], engines).action).toBe('retry')
    // Already retried (two attempts): do not retry again; fall back to b.
    expect(recoverGuard({ action: 'retry' as const, note: 'x' }, 'timeout', ['a', 'c'], engines).action).toBe('fallback')
    // No untried engine left: wait.
    const d2 = recoverGuard({ action: 'retry' as const, note: 'x' }, 'timeout', ['a', 'b'], engines)
    expect(d2.action).toBe('wait')
  })

  it('allows one retry on a fresh transient failure', () => {
    const d = recoverGuard({ action: 'retry' as const, note: 'retry' }, 'timeout', [], engines)
    expect(d.action).toBe('retry')
  })
})

describe('missing model path', () => {
  it('reports unavailable with a reason and never throws into the pipeline', async () => {
    const c = new Conductor({ modelPath: () => join(process.cwd(), 'definitely', 'missing.gguf'), gpu: () => 'off' })
    expect(c.available()).toBe(false)
    const status = c.status()
    expect(status.available).toBe(false)
    expect(status.reason).toContain('conductor.gguf')
    expect(status.loaded).toBe(false)
    // Every job falls back to deterministic code.
    const plan = await c.plan('Build a thing')
    expect(plan.tasks.length).toBeGreaterThan(0)
    const route = await c.route({ title: 't', kind: 'build', prompt: 'p', needs: [] }, options)
    expect(route).not.toBeNull()
    const recover = await c.recover({ title: 't' }, 'boom', [])
    expect(['retry', 'fallback', 'ask', 'wait']).toContain(recover.action)
    expect(typeof await c.compress('hello world', 10)).toBe('string')
  })
})

describe('idle unload timer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('unloads the model after the idle window (fake timers)', async () => {
    const c = new Conductor({ modelPath: () => join(process.cwd(), 'nope.gguf'), gpu: () => 'off', idleMs: 1000 })
    // Stub a successful load so the idle timer is armed.
    ;(c as unknown as { load: () => Promise<boolean> }).load = async () => {
      ;(c as unknown as { loaded: boolean }).loaded = true
      ;(c as unknown as { session: object }).session = { prompt: async () => '{"action":"retry","note":"x"}' }
      return true
    }
    const recover = await c.recover({ title: 't' }, 'err', ['a'])
    expect(recover.action).toBe('retry')
    expect((c as unknown as { loaded: boolean }).loaded).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect((c as unknown as { loaded: boolean }).loaded).toBe(false)
  })

  it('exposes the default idle window constant', () => {
    expect(IDLE_UNLOAD_MS).toBe(90_000)
  })
})

describe('C14: plan must have 3-8 tasks', () => {
  it('falls back to the deterministic planner when the model returns <3 tasks', async () => {
    const c = new Conductor({ modelPath: () => join(process.cwd(), 'nope.gguf'), gpu: () => 'off' })
    // Stub a loaded session whose model answers with a single task (invalid).
    ;(c as unknown as { load: () => Promise<boolean> }).load = async () => {
      ;(c as unknown as { loaded: boolean }).loaded = true
      ;(c as unknown as { session: object }).session = {
        prompt: async () => JSON.stringify({ tasks: [{ title: 'Only Task', kind: 'build', prompt: 'p', needs: [] }] })
      }
      return true
    }
    const intent = 'Build a thing'
    expect(await c.plan(intent)).toEqual(planDet(intent))
  })
})

// Real-model test: only runs when a conductor.gguf is actually present. This is
// the only test that loads the native library, so it is skipped everywhere else.
const modelFile = join(process.cwd(), 'resources', 'models', 'conductor.gguf')
describe.skipIf(!existsSync(modelFile))('real conductor model', () => {
  // CPU-only 0.5B model at ~15 tok/s: loading + four jobs can take a while.
  it('loads, runs every job, and frees RAM on unload', async () => {
    const rssBefore = process.memoryUsage().rss / 1048576
    const c = new Conductor({ modelPath: () => modelFile, gpu: () => 'off' })
    expect(c.available()).toBe(true)

    const plan = await c.plan('Build a landing page for a boutique hotel in Goa with a booking form and a photo gallery')
    expect(plan.tasks.length).toBeGreaterThanOrEqual(3)
    expect(plan.tasks.length).toBeLessThanOrEqual(8)
    const titles = plan.tasks.map((t) => t.title)
    plan.tasks.forEach((t, i) => {
      for (const n of t.needs) expect(titles.slice(0, i)).toContain(n)
    })

    const route = await c.route({ title: 't', kind: 'build', prompt: 'p', needs: [] }, options)
    expect(route).not.toBeNull()

    const recover = await c.recover({ title: 't' }, 'timeout', [])
    expect(['retry', 'fallback', 'ask', 'wait']).toContain(recover.action)

    const compressed = await c.compress('a'.repeat(2000), 200)
    expect(typeof compressed).toBe('string')

    const status = c.status()
    expect(status.loaded).toBe(true)
    expect(status.rssMbAfter).toBeGreaterThan(0)
    expect(status.kvCacheType).toMatch(/Q8_0|F16/)

    await c.unload()
    expect(c.status().loaded).toBe(false)
    await new Promise((r) => setTimeout(r, 300)) // let native disposal return
    const rssAfter = process.memoryUsage().rss / 1048576
    expect(Math.abs(rssAfter - rssBefore)).toBeLessThan(150)
  }, 120_000)
})
