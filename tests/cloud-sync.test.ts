import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'
import { CLOUD_STATUS, CloudSync, assertMetadataOnly } from '../src/main/cloud/sync'
import type { CloudClient, CloudProject, CloudTask, CloudTaskPatch } from '../src/main/cloud/types'
import type { Task, TaskStatus } from '../src/shared/types'

/** In-memory cloud with the same compare-and-set semantics as PostgREST + the 0005 trigger. */
class FakeCloud {
  projects: CloudProject[] = []
  tasks: CloudTask[] = []
  devices: Array<Record<string, unknown>> = []
  offline = false
  /** Simulates a server that predates migration 0017: rejects the new column. */
  rejectRunDevice = false
  writes: Array<Record<string, unknown>> = []
  private clock = 0
  private stamp() { return `2026-11-26T00:00:${String(++this.clock).padStart(2, '0')}Z` }
  private net() { if (this.offline) throw new TypeError('fetch failed') }
  async createProject(input: { name: string; orgId?: string | null }) {
    this.net(); this.writes.push(input)
    const p = { id: `cp${this.projects.length}`, org_id: input.orgId ?? null, owner_id: 'u1', name: input.name, status: 'active', created_at: '', updated_at: this.stamp() }
    this.projects.push(p); return p
  }
  async updateProject(id: string, patch: { name?: string }, expected?: string | null) {
    this.net(); this.writes.push(patch)
    const p = this.projects.find((x) => x.id === id && (!expected || x.updated_at === expected))
    if (!p) return null
    Object.assign(p, patch, { updated_at: this.stamp() }); return p
  }
  async createTask(input: { projectId: string; title: string } & CloudTaskPatch) {
    this.net()
    const { projectId, ...rest } = input
    if (this.rejectRunDevice && (rest as { run_device_id?: unknown }).run_device_id !== undefined) throw new Error('Could not find the "run_device_id" column of "tasks" in the schema cache')
    this.writes.push(rest)
    const t: CloudTask = { id: `ct${this.tasks.length}`, project_id: projectId, title: input.title, status: input.status ?? 'todo', created_by: 'u1', created_at: '', updated_at: this.stamp(), ...rest }
    this.tasks.push(t); return t
  }
  async updateTask(id: string, patch: CloudTaskPatch, expected?: string | null) {
    this.net()
    if (this.rejectRunDevice && (patch as { run_device_id?: unknown }).run_device_id !== undefined) throw new Error('Could not find the "run_device_id" column of "tasks" in the schema cache')
    this.writes.push(patch)
    const t = this.tasks.find((x) => x.id === id && (!expected || x.updated_at === expected))
    if (!t) return null
    Object.assign(t, patch, { updated_at: this.stamp() }); return t
  }
  async updateDevice(id: string, patch: { currentProject?: string }) {
    this.net(); this.writes.push(patch)
    let d = this.devices.find((x) => x.id === id)
    if (!d) { d = { id }; this.devices.push(d) }
    if (patch.currentProject !== undefined) d.current_project = patch.currentProject
    return d
  }
  async listTasks(projectId: string) { this.net(); return this.tasks.filter((t) => t.project_id === projectId) }
  /** Someone edits the row on the web. */
  touchTask(id: string, patch: Partial<CloudTask>) { Object.assign(this.tasks.find((t) => t.id === id)!, patch, { updated_at: this.stamp() }) }
}

function setup(secrets: string[] = []) {
  const store = new Store(join(mkdtempSync(join(tmpdir(), 'ventriee-sync-')), 'ventriee.db'))
  const cloud = new FakeCloud()
  let now = 1_000_000
  const sync = new CloudSync(store, cloud as unknown as CloudClient, { secrets: () => secrets, now: () => now, timers: false })
  store.onChange = (kind, id) => sync.markDirty(kind, id)
  const project = store.createProject({ name: 'Client site', path: 'C:/secret/path', description: 'private notes' })
  const addTask = (id: string, patch: Partial<Task> = {}) => store.insertTask({
    id, projectId: project.id, parentId: null, title: 'Build hero', description: 'const apiKey = 1', acceptance: '', role: 'frontend',
    agentId: null, status: 'todo', dependsOn: [], output: 'source code here', review: '', attempts: 0, phase: 'build',
    engine: null, model: 'claude-sonnet', endpoint: null, routedBy: null, createdAt: 1, updatedAt: 1, ...patch
  })
  return { store, cloud, sync, project, addTask, advance: (ms: number) => { now += ms } }
}

describe('cloud sync', () => {
  it('maps every desktop status onto the cloud board set', () => {
    const board = ['backlog', 'todo', 'in_progress', 'waiting', 'blocked', 'in_review', 'completed', 'cancelled']
    const all: TaskStatus[] = ['todo', 'ready', 'running', 'review', 'rework', 'blocked', 'approval', 'done', 'failed']
    for (const s of all) expect(board).toContain(CLOUD_STATUS[s])
    expect(CLOUD_STATUS.running).toBe('in_progress')
    expect(CLOUD_STATUS.done).toBe('completed')
  })

  it('queues while signed out, then pushes project then task and records the id mapping', async () => {
    const { store, cloud, sync, project, addTask } = setup()
    addTask('t1', { status: 'running' })
    await sync.flush()
    expect(cloud.projects).toHaveLength(0)
    expect(sync.status()).toMatchObject({ state: 'signed-out', pending: 2 })

    sync.setSession({ userId: 'u1', activeOrgId: 'org1' })
    await sync.flush()
    expect(cloud.projects).toEqual([expect.objectContaining({ name: 'Client site', org_id: 'org1' })])
    expect(cloud.tasks).toEqual([expect.objectContaining({ project_id: 'cp0', status: 'in_progress', run_status: 'running', run_model: 'claude-sonnet' })])
    const link = store.db.get<{ cloudId: string }>(`SELECT cloudId FROM cloud_sync WHERE kind='project' AND localId=?`, project.id)
    expect(link?.cloudId).toBe('cp0')
    expect(sync.status()).toMatchObject({ state: 'synced', pending: 0 })

    store.updateTask('t1', { status: 'done' })
    await sync.flush()
    expect(cloud.tasks[0]).toMatchObject({ status: 'completed', run_status: 'done' })
    expect(cloud.tasks).toHaveLength(1)
  })

  it('retries with backoff after going offline', async () => {
    const { cloud, sync, addTask, advance } = setup()
    sync.setSession({ userId: 'u1', activeOrgId: null })
    cloud.offline = true
    addTask('t1')
    await sync.flush()
    expect(sync.status()).toMatchObject({ state: 'error', pending: 2, error: 'fetch failed' })

    cloud.offline = false
    await sync.flush() // still inside the backoff window: nothing is sent
    expect(cloud.projects).toHaveLength(0)
    advance(60_000)
    await sync.flush()
    expect(cloud.projects).toHaveLength(1)
    expect(cloud.tasks).toHaveLength(1)
    expect(sync.status().state).toBe('synced')
  })

  it('never overwrites a row changed in the cloud; records a conflict until the owner keeps the desktop version', async () => {
    const { store, cloud, sync, addTask } = setup()
    sync.setSession({ userId: 'u1', activeOrgId: null })
    addTask('t1')
    await sync.flush()
    cloud.touchTask('ct0', { title: 'Renamed on the web', status: 'blocked' })

    store.updateTask('t1', { status: 'running' })
    await sync.flush()
    expect(cloud.tasks[0]).toMatchObject({ title: 'Renamed on the web', status: 'blocked' })
    const status = sync.status()
    expect(status.state).toBe('conflict')
    expect(status.conflicts).toEqual([expect.objectContaining({ kind: 'task', localId: 't1', title: 'Build hero' })])

    sync.keepDesktop('task', 't1')
    await sync.flush()
    expect(cloud.tasks[0]).toMatchObject({ title: 'Build hero', status: 'in_progress' })
    expect(sync.status().conflicts).toEqual([])
  })

  it('pulls new cloud tasks into an owner inbox once, without creating runnable tasks', async () => {
    const { store, cloud, sync, project, addTask } = setup()
    sync.setSession({ userId: 'u1', activeOrgId: null })
    addTask('t1')
    await sync.flush()
    await cloud.createTask({ projectId: 'cp0', title: 'Fix footer from mobile' })
    await sync.flush()
    await sync.flush()
    const inbox = store.messages(project.id).filter((m) => m.sender === 'cloud')
    expect(inbox).toHaveLength(1)
    expect(inbox[0]).toMatchObject({ recipient: 'owner', status: 'unread' })
    expect(inbox[0]!.content).toContain('Fix footer from mobile')
    expect(store.tasks(project.id).map((t) => t.id)).toEqual(['t1'])
  })

  it('sends only allowlisted metadata, with secrets redacted', async () => {
    const key = 'sk-live-abcdefghijklmnopqrstuvwxyz'
    const { cloud, sync, addTask } = setup([key])
    sync.setSession({ userId: 'u1', activeOrgId: null })
    addTask('t1', { title: `Rotate ${key} today` })
    await sync.flush()
    const sent = JSON.stringify(cloud.writes)
    for (const leak of [key, 'C:/secret/path', 'private notes', 'const apiKey', 'source code here']) expect(sent).not.toContain(leak)
    for (const w of cloud.writes) for (const k of Object.keys(w)) expect(['name', 'orgId', 'title', 'status', 'run_status', 'run_model', 'run_agent']).toContain(k)
    expect(() => assertMetadataOnly('tasks', { title: 'x', description: 'code' })).toThrow(/refused/)
  })

  it('does nothing while the setting is off', async () => {
    const { store, cloud, sync, addTask } = setup()
    store.saveSettings({ cloudSync: false })
    sync.setSession({ userId: 'u1', activeOrgId: null })
    addTask('t1')
    await sync.flush()
    expect(cloud.projects).toHaveLength(0)
    expect(sync.status().state).toBe('off')
  })

  it('never names a personal project on the device, and sends no device for work that has not run', async () => {
    const { store, cloud, project, addTask } = setup()
    const sync2 = new CloudSync(store, cloud as unknown as CloudClient, { now: () => 1_000_000, timers: false, deviceId: () => 'dev1', deviceOrgId: () => 'org1' })
    sync2.setSession({ userId: 'u1', activeOrgId: 'org1' })
    store.setActiveProject(project.id)
    addTask('t1', { status: 'ready' })
    await sync2.flush()
    expect(cloud.devices[0]).toMatchObject({ current_project: '' })
    expect(cloud.tasks[0].run_device_id).toBeUndefined()
  })

  it('sends the device id and the active project name when the server supports 0017', async () => {
    const { store, cloud, project, addTask } = setup()
    const sync2 = new CloudSync(store, cloud as unknown as CloudClient, { now: () => 1_000_000, timers: false, deviceId: () => 'dev1', deviceOrgId: () => 'org1' })
    store.onChange = (kind, id) => sync2.markDirty(kind, id)
    sync2.setSession({ userId: 'u1', activeOrgId: 'org1' })
    store.setActiveProject(project.id)
    store.db.run('UPDATE projects SET org_id = ? WHERE id = ?', 'org1', project.id)
    addTask('t1', { status: 'running' })
    await sync2.flush()
    expect(cloud.tasks[0]).toMatchObject({ run_device_id: 'dev1' })
    expect(cloud.devices[0]).toMatchObject({ current_project: 'Client site' })
    await sync2.flush()
    expect(cloud.writes.filter((w) => 'currentProject' in w)).toHaveLength(1)
  })

  it('retries once without run_device_id when the server predates 0017, then stops sending it', async () => {
    const { store, cloud, addTask } = setup()
    const sync2 = new CloudSync(store, cloud as unknown as CloudClient, { now: () => 1_000_000, timers: false, deviceId: () => 'dev1', deviceOrgId: () => 'org1' })
    store.onChange = (kind, id) => sync2.markDirty(kind, id)
    cloud.rejectRunDevice = true
    sync2.setSession({ userId: 'u1', activeOrgId: null })
    addTask('t1', { status: 'running' })
    await sync2.flush()
    // The first create was rejected and retried without the new column.
    expect(cloud.tasks[0]).toMatchObject({ status: 'in_progress' })
    expect(cloud.tasks[0].run_device_id).toBeUndefined()

    // The server is fixed, but this session must not send run_device_id again.
    cloud.rejectRunDevice = false
    store.updateTask('t1', { status: 'done' })
    await sync2.flush()
    expect(cloud.tasks[0]).toMatchObject({ status: 'completed' })
    expect(Object.keys(cloud.writes[cloud.writes.length - 1])).not.toContain('run_device_id')
  })
})
