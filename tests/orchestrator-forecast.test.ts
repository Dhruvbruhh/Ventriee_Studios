import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import type { PlanForecast } from '../src/main/orchestration/costEstimate'
import type { Task } from '../src/shared/types'
import { withSquad } from './fixtures/squad'

/**
 * The gate has to read the same numbers the owner sees: today's recorded spend
 * against the caps, and per-role averages from real finished sessions. These
 * tests drive the orchestrator's private helpers against a real store.
 */
function setup() {
  const userData = mkdtempSync(join(tmpdir(), 'ventriee-forecast-'))
  const store = withSquad(new Store(join(userData, 'ventriee.db')))
  const o = new Orchestrator({
    store,
    memory: new MemoryService(store, userData),
    creds: new Credentials(store.db),
    emit: new EventEmitter(),
    notify: () => {},
    models: () => [],
    providerConfigs: () => []
  })
  const project = store.createProject({ name: 'Site', path: userData, description: '' })
  const internals = o as unknown as {
    forecast: (tasks: Array<{ role: string }>, projectId: string) => PlanForecast
    forecastVsActual: (forecast: PlanForecast, tasks: Task[]) => string | null
  }
  return { store, project, o, internals }
}

function task(id: string, projectId: string, role = 'frontend'): Task {
  return {
    id, projectId, parentId: null, title: `Task ${id}`, description: '', acceptance: '', role,
    agentId: null, status: 'done', dependsOn: [], output: '', review: '', attempts: 0, phase: 'build',
    engine: null, model: null, endpoint: null, routedBy: null, createdAt: Date.now(), updatedAt: Date.now()
  }
}

function session(store: Store, projectId: string, taskId: string | null, costUsd: number, startedAt = Date.now()) {
  store.insertSession({
    id: `ses_${taskId ?? 'none'}_${costUsd}_${startedAt}`,
    projectId, agentId: null, taskId, engine: 'api-anthropic', model: 'm', cwd: process.cwd(),
    reasoning: 'auto', status: 'done', exitCode: 0, inputTokens: 0, outputTokens: 0, costUsd,
    externalId: null, command: '', startedAt, endedAt: startedAt + 1000
  })
}

describe('the run gate reads real spend', () => {
  it('prices a plan from past sessions for that role', () => {
    const { store, project, internals } = setup()
    for (let i = 0; i < 2; i++) {
      const done = task(`tsk_${i}`, project.id)
      store.insertTask(done)
      session(store, project.id, done.id, 0.5)
    }
    const f = internals.forecast([{ role: 'frontend' }, { role: 'frontend' }], project.id)
    expect(f.estimatedUsd).toBeCloseTo(1)
    expect(f.samples).toBe(2)
    expect(f.refusal).toBeNull()
  })

  it('refuses once today\'s recorded spend leaves less room than the forecast', () => {
    const { store, project, internals } = setup()
    const done = task('tsk_done', project.id)
    store.insertTask(done)
    session(store, project.id, done.id, 0.6)
    store.saveSettings({ dailyBudgetUsd: 1, projectBudgetUsd: 0 })
    // 1 past session at $0.60 makes a two-task plan cost $1.20 with $0.40 left.
    const f = internals.forecast([{ role: 'frontend' }, { role: 'frontend' }], project.id)
    expect(f.estimatedUsd).toBeCloseTo(1.2)
    expect(f.refusal).toContain("only $0.40 of today's limit ($1.00) is left")
  })

  it('ignores other projects when checking the project cap', () => {
    const { store, project, internals } = setup()
    const other = store.createProject({ name: 'Other', path: project.path, description: '' })
    const mine = task('tsk_a', project.id)
    const theirs = task('tsk_b', other.id)
    store.insertTask(mine)
    store.insertTask(theirs)
    session(store, project.id, mine.id, 0.1)
    session(store, other.id, theirs.id, 0.8)
    store.saveSettings({ dailyBudgetUsd: 0, projectBudgetUsd: 1 })
    const f = internals.forecast([{ role: 'frontend' }], project.id)
    expect(f.estimatedUsd).toBeCloseTo(0.45)
    expect(f.refusal).toBeNull()
  })
})

describe('manual assignment is refused before anything is queued', () => {
  it('records a blocker, marks the job failed and queues no task', async () => {
    const { store, project, o } = setup()
    // A $0.60 task from yesterday sets the role average; $0.50 spent today
    // leaves $0.50 of the $1.00 cap, less than the $0.60 forecast.
    const done = task('tsk_done', project.id)
    store.insertTask(done)
    session(store, project.id, done.id, 0.6, Date.now() - 86_400_000)
    store.saveSettings({ dailyBudgetUsd: 1, projectBudgetUsd: 0 })
    session(store, project.id, null, 0.5)

    const conversation = store.createConversation(project.id)
    const prompt = store.addPrompt({
      projectId: project.id,
      conversationId: conversation.id,
      title: 'Build it',
      body: 'Build the marketing site.',
      source: 'generated',
      parentId: null
    })
    const agent = {
      id: 'agt_frontend',
      projectId: project.id,
      role: 'frontend',
      name: 'Frontend',
      title: 'Frontend Engineer',
      engine: 'api-anthropic' as const,
      model: '',
      endpoint: '',
      instructions: '',
      autonomy: 'scoped' as const,
      reasoning: 'auto' as const,
      skills: [],
      mcpServers: [],
      concurrency: 1,
      budgetUsd: 5,
      color: '#888888',
      desk: 1,
      enabled: true,
      status: 'idle' as const,
      currentTaskId: null,
      lastError: null,
      createdAt: Date.now()
    }
    store.insertAgent(agent)
    const result = await o.assignPrompt({
      projectId: project.id,
      promptId: prompt.id,
      mode: 'manual',
      agents: [{ agentId: agent.id }]
    })

    expect(result.taskCount).toBe(0)
    expect(store.tasks(project.id).filter((t) => t.id !== done.id)).toEqual([])
    const job = store.jobs(project.id).find((j) => j.id === result.jobId)!
    expect(job.status).toBe('failed')
    expect(job.error).toContain('Run not started')
    const blocker = store.messages(project.id).find((m) => m.type === 'blocker')
    expect(blocker?.content).toContain('Nothing was started.')
    expect(blocker?.status).toBe('unread')
  })
})

describe('forecast vs actual', () => {
  it('reports both numbers so the estimate can be checked', () => {
    const { store, project, internals } = setup()
    const a = task('tsk_a', project.id)
    const b = task('tsk_b', project.id)
    store.insertTask(a)
    store.insertTask(b)
    session(store, project.id, a.id, 0.3)
    session(store, project.id, b.id, 0.2)
    const text = internals.forecastVsActual(
      { estimatedUsd: 0.4, samples: 3, unknownRoles: [], text: '', refusal: null },
      [a, b]
    )
    expect(text).toBe('Cost: forecast ~$0.40, actual $0.50.')
  })

  it('says the actual is unknown when no engine reported a cost', () => {
    const { project, internals } = setup()
    const text = internals.forecastVsActual(
      { estimatedUsd: 0.4, samples: 3, unknownRoles: [], text: '', refusal: null },
      [task('tsk_x', project.id)]
    )
    expect(text).toContain('actual $0.00 (no engine reported a cost, so actual is unknown rather than zero)')
  })

  it('records nothing when the forecast itself was unknown', () => {
    const { project, internals } = setup()
    const text = internals.forecastVsActual(
      { estimatedUsd: null, samples: 0, unknownRoles: ['designer'], text: '', refusal: null },
      [task('tsk_y', project.id)]
    )
    expect(text).toBeNull()
  })
})
