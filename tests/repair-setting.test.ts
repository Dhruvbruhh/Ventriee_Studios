import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/core/store'

const newStore = () => new Store(join(mkdtempSync(join(tmpdir(), 'ventriee-repairset-')), 'ventriee.db'))

describe('self-repair settings', () => {
  it('repairs after delivery by default, with three rounds', () => {
    expect(newStore().settings()).toMatchObject({ selfRepair: true, selfRepairRounds: 3 })
  })

  it('turns off and stays off across a reopen', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'ventriee-repairset-')), 'ventriee.db')
    new Store(path).saveSettings({ selfRepair: false, selfRepairRounds: 1 })
    expect(new Store(path).settings()).toMatchObject({ selfRepair: false, selfRepairRounds: 1 })
  })

  it('keeps the other settings when only the repair pass changes', () => {
    const store = newStore()
    store.saveSettings({ simpleMode: true })
    store.saveSettings({ selfRepair: false })
    expect(store.settings()).toMatchObject({ simpleMode: true, selfRepair: false })
  })

  it('reads an older settings row with no repair field as on, not off', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'ventriee-repairset-')), 'ventriee.db')
    const store = new Store(path)
    // A row written before R18 existed.
    store.db.kvSet('settings', JSON.stringify({ simpleMode: true }))
    expect(new Store(path).settings().selfRepair).toBe(true)
  })
})
