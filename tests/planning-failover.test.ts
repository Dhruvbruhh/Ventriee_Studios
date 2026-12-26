import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { plainFailure } from '../src/shared/failover'
import { Credentials } from '../src/main/core/credentials'
import { liveText, PlanningService } from '../src/main/orchestration/planning'

const sse = (body: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: body }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`

let close: (() => Promise<void>) | null = null
afterEach(async () => {
  if (close) await close()
  close = null
})

describe('planning chat failover', { timeout: 20_000 }, () => {
  it('skips the empty account, answers with another provider and says so', async () => {
    const seen: string[] = []
    const server: Server = createServer((req, res) => {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        const model = JSON.parse(raw).model as string
        seen.push(`${req.url?.split('/')[1]}:${model}`)
        if (model !== 'gamma') {
          res.writeHead(402, { 'content-type': 'text/plain' })
          res.end('insufficient_quota: check your plan and billing')
          return
        }
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.end(sse('Here is the plan.'))
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    close = () => new Promise<void>((resolve) => server.close(() => resolve()))

    const userData = mkdtempSync(join(tmpdir(), 'ventriee-pf-'))
    const store = new Store(join(userData, 'ventriee.db'))
    store.saveSettings({ clarifyBrief: false, allowPaidModels: true, simpleMode: false })
    const project = store.createProject({ name: 'p', path: mkdtempSync(join(tmpdir(), 'ventriee-pfw-')), description: '' })
    const one = `http://127.0.0.1:${port}/one`
    const two = `http://127.0.0.1:${port}/two`
    const planning = new PlanningService(store, new Credentials(store.db), new MemoryService(store, userData), () => {}, () => {}, () => [
      { engine: 'api-openai', model: 'beta', endpoint: one },
      { engine: 'api-openai', model: 'gamma', endpoint: two }
    ])

    const { assistant } = await planning.sendChat(project, 'Plan a gym site', { engine: 'api-openai', model: 'alpha', endpoint: one })

    // beta is behind the same empty account as alpha, so it is never called.
    expect(seen).toEqual(['one:alpha', 'two:gamma'])
    expect(assistant.status).toBe('done')
    expect(assistant.content).toContain('Here is the plan.')
    expect(assistant.content).toContain('gamma answered, because alpha could not: its account is out of quota or credit')

    // The plan is written from here on: the empty account is not asked again, and nothing stops.
    const doc = await planning.createPrompt(project, { engine: 'api-openai', model: 'alpha', endpoint: one })
    expect(seen.slice(2)).toEqual(['two:gamma'])
    expect(doc.body).toContain('Here is the plan.')

    // Someone in Simple mode does not know the engines, so only the answer is shown.
    store.saveSettings({ simpleMode: true })
    const plain = await planning.sendChat(project, 'Add a price list', { engine: 'api-openai', model: 'alpha', endpoint: one })
    expect(plain.assistant.content).toBe('Here is the plan.')
  })

  it('shows the answer while it is written, never the tool around it', () => {
    const banner = '\x1b[0m\n> plan · muse-ember-1.1-free\n\x1b[0m\n'
    expect(liveText('cli-opencode', '\x1b[0m\n> plan · mu')).toBe('')
    expect(liveText('cli-opencode', `${banner}You want a site.`)).toBe('You want a site.')
    expect(liveText('cli-opencode', `${banner}\x1b[91m\x1b[1mError: \x1b[0mFree usage limit reached.`)).toBe('')
    expect(liveText('cli-codex', '{"type":"thread.started"}')).toBe('')
    expect(liveText('api-groq', 'Hello')).toBe('Hello')
    expect(plainFailure('Prompt generation failed: Exit code 1: Error: Free usage limit reached. Connect a provider')).toMatch(/reached its limit for now/)
  })

  it('never passes a question for a model on this computer to one online', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'ventriee-pl-'))
    const store = new Store(join(userData, 'ventriee.db'))
    const planning = new PlanningService(store, new Credentials(store.db), new MemoryService(store, userData), () => {}, () => {}, () => [
      { engine: 'api-openai', model: 'online', endpoint: 'https://example.invalid/v1' }
    ])
    const input = { system: '', prompt: 'my private code', cwd: userData, maxTokens: 10, timeoutMs: 5000 }
    const local = await planning.ask({ engine: 'api-openai', model: 'here', endpoint: 'http://127.0.0.1:9' }, input)
    expect(local.ok).toBe(false)
    expect(local.tried.map((t) => t.choice.model)).toEqual(['here'])
    // One that was online to begin with does go on.
    const online = await planning.ask({ engine: 'api-openai', model: 'first', endpoint: 'https://first.invalid/v1' }, input)
    expect(online.tried.map((t) => t.choice.model)).toEqual(['first', 'online'])
  })

  it('keeps the plain error when no alternative exists', async () => {
    const server: Server = createServer((_req, res) => {
      res.writeHead(500, { 'content-type': 'text/plain' })
      res.end('overloaded')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    close = () => new Promise<void>((resolve) => server.close(() => resolve()))

    const userData = mkdtempSync(join(tmpdir(), 'ventriee-pf2-'))
    const store = new Store(join(userData, 'ventriee.db'))
    store.saveSettings({ clarifyBrief: false, allowPaidModels: true })
    const project = store.createProject({ name: 'p', path: mkdtempSync(join(tmpdir(), 'ventriee-pfw2-')), description: '' })
    const planning = new PlanningService(store, new Credentials(store.db), new MemoryService(store, userData), () => {}, () => {})
    const { assistant } = await planning.sendChat(project, 'hi', { engine: 'api-openai', model: 'alpha', endpoint: `http://127.0.0.1:${port}/v1` })
    expect(assistant.status).toBe('error')
    expect(assistant.content).toContain('Conversation failed')
  })
})
