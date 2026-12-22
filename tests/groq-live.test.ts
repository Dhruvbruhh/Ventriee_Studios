import { existsSync, mkdirSync, mkdtempSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/store'
import { MemoryService } from '../src/main/memory'
import { Credentials } from '../src/main/credentials'
import { Orchestrator, isSpecialist } from '../src/main/orchestrator'
import { SkillService } from '../src/main/skills'
import { PrepareService, suggestSpecialists } from '../src/main/prepare'
import { bestDefaultModel } from '../src/shared/routing'
import type { EngineKind, ModelOption } from '../src/shared/types'

/**
 * Live build with Groq as conductor and workers: idea -> spec -> approved stack ->
 * plan with specialists -> parallel workers -> evidence checks. Main process only,
 * so no studio sign-in is needed. Uses the Groq free tier through GROQ_API_KEY.
 *
 *   $env:GROQ_API_KEY='gsk_...'; $env:LIVE_GROQ='1'; npx vitest run tests/groq-live.test.ts
 */
const IDEA = process.env.LIVE_GROQ_IDEA ?? 'A one-page website for a local gym: hero, weekly class schedule, membership pricing table and a contact form. Plain HTML, CSS and a little JavaScript.'

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    if (f === '.git' || f === 'node_modules' || f === '.ventriee') return []
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : [p]
  })

// LIVE_ENGINE picks a signed-in CLI instead of Groq, e.g. cli-claude with LIVE_MODEL=opus.
const ENGINE = (process.env.LIVE_ENGINE ?? 'api-groq') as EngineKind
const live = ENGINE === 'api-groq' ? !!process.env.LIVE_GROQ && !!process.env.GROQ_API_KEY : !!process.env.LIVE_GROQ

describe.skipIf(!live)('live build', { timeout: 30 * 60_000 }, () => {
  it(`builds the idea end to end on ${ENGINE}`, async () => {
    const ids = ENGINE === 'api-groq'
      ? ((await (await fetch('https://api.groq.com/openai/v1/models', { headers: { authorization: `Bearer ${process.env.GROQ_API_KEY}` } })).json()) as { data: Array<{ id: string }> }).data.map((m) => m.id)
      : [process.env.LIVE_MODEL ?? '']
    const model = process.env.LIVE_MODEL ?? process.env.LIVE_GROQ_MODEL ?? bestDefaultModel(ids)
    console.log('MODELS', ids.join(', '), '\nCONDUCTOR', model)
    expect(model).toBeTruthy()

    const userData = mkdtempSync(join(tmpdir(), 'ventriee-groq-'))
    const store = new Store(join(userData, 'ventriee.db'))
    const dir = join(userData, 'site')
    mkdirSync(dir)
    const project = store.createProject({ name: 'Gym site', path: dir, description: '' })
    store.saveSettings({ orchestratorEngine: ENGINE, orchestratorModel: model!, plannerEngine: ENGINE, plannerModel: model!, runMode: 'parallel', researchUrls: false, autoExtractLessons: false })

    const prep = new PrepareService(store, new SkillService(store, userData))
    prep.analyze(project.id, IDEA)
    const approved = prep.approve(project.id)
    console.log('STACK', approved.recommendation.layers.map((l) => `${l.layer}=${l.pick.id}`).join(' '))

    const models: ModelOption[] = ids.map((id) => ({ provider: ENGINE, providerLabel: ENGINE, model: id, free: ENGINE === 'api-groq', configured: true }))
    const o = new Orchestrator({
      store,
      memory: new MemoryService(store, userData),
      creds: new Credentials(store.db),
      emit: new EventEmitter(),
      notify: () => {},
      isProjectOpen: () => true,
      models: () => models,
      providerConfigs: () => [],
      prepBlock: (id) => prep.planningBlock(id),
      prepSpecialists: (id) => { const s = prep.get(id); return s?.approvedAt ? suggestSpecialists(s) : [] }
    })
    const started = Date.now()
    await o.startRun(project.id, IDEA)
    while (store.runningJob(project.id) && Date.now() - started < 28 * 60_000) await new Promise((r) => setTimeout(r, 3000))

    const job = store.jobs(project.id)[0]
    const tasks = store.tasks(project.id)
    const agents = store.agents(project.id)
    const sessions = store.sessions().filter((s) => agents.some((a) => a.id === s.agentId))
    console.log('JOB', job.status, job.planSource, job.error ?? '', `${Math.round((Date.now() - started) / 1000)}s`)
    console.log('AGENTS', agents.map((a) => `${a.title}${isSpecialist(a) ? ' (specialist)' : ''} [${a.engine} ${a.model}]`).join('; '))
    console.log('TASKS\n' + tasks.map((t) => `- ${t.status.padEnd(8)} ${t.role.padEnd(11)} ${t.title} (attempts ${t.attempts}) ${t.status === 'done' ? '' : t.review.slice(0, 160)}`).join('\n'))
    console.log('TOKENS', sessions.reduce((n, s) => n + (s.inputTokens ?? 0) + (s.outputTokens ?? 0), 0))
    const written = files(dir).map((f) => relative(dir, f))
    console.log('FILES', written.join(', '))
    expect(job.planSource).toBe('model')
    expect(written.length).toBeGreaterThan(2)
    expect(existsSync(join(dir, 'docs', 'ventriee', 'architecture.md'))).toBe(true)
    expect(tasks.filter((t) => t.status === 'done').length).toBeGreaterThan(0)
  })
})
