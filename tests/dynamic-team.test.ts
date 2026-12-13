import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import { parsePlanAnswer } from '../src/main/orchestration/planner'
import { checkTeam, MAX_NEW_ROLES } from '../src/main/orchestration/team'
import type { Agent, Project } from '../src/shared/types'
import type { Plan } from '../src/main/orchestration/planner'
import { withSquad } from './fixtures/squad'

function setup() {
  const userData = mkdtempSync(join(tmpdir(), 'ventriee-team-'))
  const store = withSquad(new Store(join(userData, 'ventriee.db')))
  const project = store.createProject({ name: 'Store', path: userData, description: '' })
  const orchestrator = new Orchestrator({
    store, memory: new MemoryService(store, userData), creds: new Credentials(store.db), emit: new EventEmitter(),
    notify: () => {}, models: () => [], providerConfigs: () => []
  })
  return { store, project, orchestrator }
}

const persist = (o: Orchestrator, project: Project, plan: Plan, roster: Agent[]) =>
  (o as unknown as { persistPlan: (p: Project, plan: Plan, r: Agent[]) => number }).persistPlan(project, plan, roster)

const writes = (o: Orchestrator, role: string, projectId: string) =>
  (o as unknown as { writesCode: (r: string, p: string) => boolean }).writesCode(role, projectId)

const member = (role: string, extra: Record<string, unknown> = {}) => ({
  role, name: 'Pia', title: 'Payments Engineer',
  instructions: 'Design and implement the payment flow against the chosen provider.', tier: 'medium', writesCode: true, skills: [], ...extra
})

describe('checkTeam keeps only usable specialists', () => {
  const known = ['researcher', 'frontend', 'orchestrator']

  it('accepts a well-formed new specialist and forces the mandatory skills on', () => {
    const team = checkTeam([member('payments')], known, ['stripe', 'ponytail'])
    expect(team).toHaveLength(1)
    expect(team[0]).toMatchObject({ role: 'payments', name: 'Pia', tier: 'medium', writesCode: true })
    expect(team[0].skills).toContain('ponytail')
  })

  it('drops a role that already exists, the orchestrator, bad keys and thin instructions', () => {
    expect(checkTeam([member('frontend'), member('orchestrator'), member('Payments!'), member('legal', { instructions: 'ok' })], known, [])).toEqual([])
  })

  it('keeps only installed skills and caps how many roles one plan may add', () => {
    const team = checkTeam([member('payments', { skills: ['stripe', 'not-installed'] })], known, ['stripe'])
    expect(team[0].skills).toEqual(['ponytail', 'stripe'])
    const many = Array.from({ length: 8 }, (_, i) => member(`specialist-${i}`))
    expect(checkTeam(many, known, [])).toHaveLength(MAX_NEW_ROLES)
  })

  it('ignores anything that is not a list and defaults an unknown tier', () => {
    expect(checkTeam('payments', known, [])).toEqual([])
    expect(checkTeam([member('payments', { tier: 'enormous' })], known, [])[0].tier).toBe('medium')
  })
})

describe('the planner decides the team from the brief', () => {
  it('schedules a task on a role it just declared and keeps the team on the plan', () => {
    const answer = JSON.stringify({
      summary: 'Store build',
      team: [member('payments')],
      tasks: [
        { key: 't1', title: 'Payment flow', description: 'Take card payments', acceptance: 'A test card completes', role: 'payments', phase: 'build', dependsOn: [] }
      ]
    })
    const plan = parsePlanAnswer(answer, ['researcher', 'frontend'], [])
    expect(plan?.team?.map((m) => m.role)).toEqual(['payments'])
    // A new role survives; it is not normalised into an existing one.
    expect(plan?.tasks[0].role).toBe('payments')
  })

  it('still normalises a role that is neither existing nor declared', () => {
    const answer = JSON.stringify({
      summary: 's',
      tasks: [{ key: 't1', title: 'Build', description: '', acceptance: '', role: 'senior backend engineer', dependsOn: [] }]
    })
    expect(parsePlanAnswer(answer, ['frontend'], [])?.tasks[0].role).toBe('frontend')
  })

  it('has no team when the plan declares none', () => {
    const answer = JSON.stringify({ summary: 's', tasks: [{ title: 'Build', role: 'frontend' }] })
    expect(parsePlanAnswer(answer, ['frontend'], [])?.team).toBeUndefined()
  })
})

describe('a plan-hired specialist becomes a real worker', () => {
  it('is inserted on the project, takes its tasks, and is remembered as a writer', () => {
    const { store, project, orchestrator } = setup()
    const roster = orchestrator.ensureRoster(project)
    const plan: Plan = {
      summary: 's', source: 'model', skipped: [], team: [{
        role: 'payments', name: 'Pia', title: 'Payments Engineer', instructions: 'Own the payment flow end to end.',
        skills: ['ponytail'], tier: 'high', writesCode: true
      }],
      tasks: [{ key: 't1', title: 'Payments', description: 'd', acceptance: 'a', role: 'payments', phase: 'build', dependsOnKeys: [] }]
    }
    persist(orchestrator, project, plan, roster)

    const hired = store.agents(project.id).find((a) => a.role === 'payments')
    expect(hired).toMatchObject({ name: 'Pia', title: 'Payments Engineer', reasoning: 'high', enabled: true })
    expect(store.tasks(project.id)[0].agentId).toBe(hired!.id)
    expect(writes(orchestrator, 'payments', project.id)).toBe(true)
    // The catalogue is untouched: a one-off specialist does not become a permanent template.
    expect(store.agentCatalogue().templates.some((t) => t.role === 'payments')).toBe(false)
  })

  it('records a non-writing specialist as one, across a fresh orchestrator', () => {
    const { store, project, orchestrator } = setup()
    const plan: Plan = {
      summary: 's', source: 'model', skipped: [], team: [{
        role: 'legal', name: 'Lee', title: 'Legal Reviewer', instructions: 'Read the copy and list risk, change no files.',
        skills: [], tier: 'medium', writesCode: false
      }],
      tasks: [{ key: 't1', title: 'Copy review', description: 'd', acceptance: 'a', role: 'legal', phase: 'review', dependsOnKeys: [] }]
    }
    persist(orchestrator, project, plan, orchestrator.ensureRoster(project))
    const reopened = new Orchestrator({
      store, memory: new MemoryService(store, project.path), creds: new Credentials(store.db), emit: new EventEmitter(),
      notify: () => {}, models: () => [], providerConfigs: () => []
    })
    expect(writes(reopened, 'legal', project.id)).toBe(false)
    expect(writes(reopened, 'someone-unknown', project.id)).toBe(true)
  })

  it('never revives a role the owner disabled', () => {
    const { store, project, orchestrator } = setup()
    const roster = orchestrator.ensureRoster(project)
    const frontend = { ...roster[0], id: 'agt_blocked', role: 'frontend', enabled: false, desk: 5 }
    store.insertAgent(frontend)
    const plan: Plan = {
      summary: 's', source: 'model', skipped: [],
      tasks: [{ key: 't1', title: 'Build', description: 'd', acceptance: 'a', role: 'frontend', phase: 'build', dependsOnKeys: [] }]
    }
    persist(orchestrator, project, plan, store.agents(project.id))
    expect(store.agents(project.id).filter((a) => a.role === 'frontend')).toHaveLength(1)
    expect(store.tasks(project.id)[0].agentId).toBeNull()
  })

  it('does not hire a declared specialist the plan never schedules', () => {
    const { store, project, orchestrator } = setup()
    const plan: Plan = {
      summary: 's', source: 'model', skipped: [],
      team: [{
        role: 'payments', name: 'Pia', title: 'Payments Engineer', instructions: 'Own the payment flow end to end.',
        skills: [], tier: 'medium', writesCode: true
      }],
      tasks: [{ key: 't1', title: 'Build', description: 'd', acceptance: 'a', role: 'frontend', phase: 'build', dependsOnKeys: [] }]
    }
    persist(orchestrator, project, plan, orchestrator.ensureRoster(project))
    expect(store.agents(project.id).some((a) => a.role === 'payments')).toBe(false)
  })
})
