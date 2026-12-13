import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'
import type { Task } from '../src/shared/types'

const task = (id: string, projectId: string): Task => ({
  id, projectId, parentId: null, title: `Task ${id}`, description: '', acceptance: '',
  role: 'builder', agentId: null, status: 'todo', dependsOn: [], output: '', review: '',
  attempts: 0, phase: 'build', createdAt: Date.now(), updatedAt: Date.now()
})

describe('project delete backup', () => {
  it('writes a JSON backup containing the project and its tasks before deleting', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vent-del-'))
    const s = new Store(join(dir, 'ventriee.db'))
    const p = s.createProject({ name: 'Alpha Project', path: 'C:/tmp/a', description: '' })
    s.insertTask(task('tsk_1', p.id))
    s.insertTask(task('tsk_2', p.id))

    s.deleteProject(p.id)

    expect(s.project(p.id)).toBeUndefined()
    expect(s.tasks(p.id)).toEqual([])
    const backups = readdirSync(join(dir, 'deleted-projects')).filter((f) => f.endsWith('.json'))
    expect(backups.length).toBe(1)
    const data = JSON.parse(readFileSync(join(dir, 'deleted-projects', backups[0]!), 'utf8'))
    expect(data.project.name).toBe('Alpha Project')
    expect(data.tasks.map((t: { id: string }) => t.id).sort()).toEqual(['tsk_1', 'tsk_2'])
  })

  it('leaves rows in place when the backup write fails', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vent-del-fail-'))
    // A file where the backup directory would live makes mkdir/rename fail.
    writeFileSync(join(dir, 'blocked'), 'x')
    const s = new Store(join(dir, 'db', 'ventriee.db'), join(dir, 'blocked', 'deleted-projects'))
    const p = s.createProject({ name: 'Beta', path: 'C:/tmp/b', description: '' })
    s.insertTask(task('tsk_b', p.id))

    expect(() => s.deleteProject(p.id)).toThrow(/Could not back up/)
    expect(s.project(p.id)?.name).toBe('Beta')
    expect(s.tasks(p.id).some((t) => t.id === 'tsk_b')).toBe(true)
  })
})
