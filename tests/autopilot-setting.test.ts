import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'

const newStore = () => new Store(join(mkdtempSync(join(tmpdir(), 'ventriee-autopilot-')), 'ventriee.db'))

describe('autopilot setting', () => {
  it('is on by default, so one message runs the chain', () => {
    expect(newStore().settings().autopilot).toBe(true)
  })

  it('turns off and stays off across a reopen', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'ventriee-autopilot-')), 'ventriee.db')
    const store = new Store(path)
    store.saveSettings({ autopilot: false })
    expect(store.settings().autopilot).toBe(false)
    expect(new Store(path).settings().autopilot).toBe(false)
  })

  it('keeps the other settings when only autopilot changes', () => {
    const store = newStore()
    store.saveSettings({ simpleMode: true })
    store.saveSettings({ autopilot: false })
    expect(store.settings()).toMatchObject({ simpleMode: true, autopilot: false })
  })
})
