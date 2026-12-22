import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'

const fresh = () => join(mkdtempSync(join(tmpdir(), 'ventriee-jurisdiction-')), 'ventriee.db')
let lastFile = ''
const store = () => { lastFile = fresh(); return new Store(lastFile) }

describe('project jurisdiction', () => {
  it('starts unset and survives a reopen', () => {
    const s = store()
    const p = s.createProject({ name: 'J', path: 'C:/tmp/j', description: '' })
    expect(s.project(p.id)?.jurisdiction ?? null).toBeNull()
    s.updateProject(p.id, { jurisdiction: 'uk' })
    expect(s.project(p.id)?.jurisdiction).toBe('uk')
    s.db.close()
    const s2 = new Store(lastFile)
    expect(s2.project(p.id)?.jurisdiction).toBe('uk')
    s2.db.close()
  })

  it('stores an unrecognised value as unset instead of echoing it back', () => {
    const s = store()
    const p = s.createProject({ name: 'J2', path: 'C:/tmp/j2', description: '' })
    s.updateProject(p.id, { jurisdiction: 'mars' })
    expect(s.project(p.id)?.jurisdiction ?? null).toBeNull()
    s.db.close()
  })

  it('leaves the value alone when the patch does not mention it', () => {
    const s = store()
    const p = s.createProject({ name: 'J3', path: 'C:/tmp/j3', description: '' })
    s.updateProject(p.id, { jurisdiction: 'eu' })
    s.updateProject(p.id, { name: 'Renamed' })
    expect(s.project(p.id)?.jurisdiction).toBe('eu')
    s.db.close()
  })

  it('can be cleared back to unset', () => {
    const s = store()
    const p = s.createProject({ name: 'J4', path: 'C:/tmp/j4', description: '' })
    s.updateProject(p.id, { jurisdiction: 'us-ca' })
    s.updateProject(p.id, { jurisdiction: null })
    expect(s.project(p.id)?.jurisdiction ?? null).toBeNull()
    s.db.close()
  })
})
