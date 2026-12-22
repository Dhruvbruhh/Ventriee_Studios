import { existsSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import setup from './globalSetup'

const old = (dir: string) => utimesSync(dir, new Date(0), new Date(0))

describe('test temp sweep', () => {
  it('removes a stale fixture and keeps a fresh one', () => {
    const stale = mkdtempSync(join(tmpdir(), 'ventriee-stale-'))
    const fresh = mkdtempSync(join(tmpdir(), 'ventriee-fresh-'))
    old(stale)
    setup()
    expect(existsSync(stale)).toBe(false)
    expect(existsSync(fresh)).toBe(true)
  })

  it('leaves folders that are not ours alone', () => {
    const other = mkdtempSync(join(tmpdir(), 'not-ventriee-'))
    old(other)
    setup()
    expect(existsSync(other)).toBe(true)
  })

  it('removes a stale fixture that still has content', () => {
    const busy = mkdtempSync(join(tmpdir(), 'ventriee-busy-'))
    writeFileSync(join(busy, 'leftover.txt'), 'x')
    old(busy)
    setup()
    expect(existsSync(busy)).toBe(false)
  })
})
