import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'

describe('decision log', () => {
  it('records decisions pinned, drops the placeholder and survives a restart', () => {
    const userData = mkdtempSync(join(tmpdir(), 'ventriee-dec-'))
    const dbPath = join(userData, 'ventriee.db')
    const store = new Store(dbPath)
    const project = store.createProject({ name: 'Gym', path: mkdtempSync(join(tmpdir(), 'ventriee-decw-')), description: '' })
    const memory = new MemoryService(store, userData)
    memory.bootstrap(project)
    memory.appendDecision(project.id, 'Approved stack: frontend Next.js, database Postgres')
    memory.appendDecision(project.id, 'Payments through Stripe Checkout only')

    // A fresh store on the same file stands in for an app restart.
    const doc = new Store(dbPath).memories(project.id).find((m) => m.path === `projects/${project.id}/decisions.md`)!
    expect(doc.pinned).toBe(true)
    expect(doc.body).not.toContain('_Empty.')
    expect(doc.body).toContain('frontend Next.js')
    expect(doc.body).toContain('Stripe Checkout')
    expect(memory.retrieve(project.id, 'what payment provider did we pick').some((d) => d.path.endsWith('decisions.md'))).toBe(true)
  })
})

describe('known issues log', () => {
  it('records failed tasks in the pinned known-issues file', () => {
    const userData = mkdtempSync(join(tmpdir(), 'ventriee-ki-'))
    const store = new Store(join(userData, 'ventriee.db'))
    const project = store.createProject({ name: 'Gym', path: mkdtempSync(join(tmpdir(), 'ventriee-kiw-')), description: '' })
    const memory = new MemoryService(store, userData)
    memory.bootstrap(project)
    memory.appendKnownIssue(project.id, '"Checkout page" failed after 3 attempts: Stripe key missing')
    const doc = store.memories(project.id).find((m) => m.path === `projects/${project.id}/known-issues.md`)!
    expect(doc.pinned).toBe(true)
    expect(doc.body).not.toContain('_Empty.')
    expect(doc.body).toContain('Stripe key missing')
    expect(doc.tags).toContain('known-issues')
  })
})
