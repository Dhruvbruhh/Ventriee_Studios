import { describe, expect, it } from 'vitest'
import { canAutoInstall, updatePill } from '../src/renderer/src/components/UpdateNotice'

const ready = { status: 'ready' as const, current: '0.3.8', version: '0.3.9' }

describe('auto-install after an update downloads', () => {
  it('installs on its own when nothing is unsaved', () => expect(canAutoInstall(ready, false, false)).toBe(true))
  it('waits while code files are unsaved', () => expect(canAutoInstall(ready, true, false)).toBe(false))
  it('waits after the owner chose Later', () => expect(canAutoInstall(ready, false, true)).toBe(false))
  it('never installs before the download finishes', () => expect(canAutoInstall({ ...ready, status: 'downloading' }, false, false)).toBe(false))
})

describe('top bar update pill', () => {
  it('shows only while there is an update to download or install', () => {
    for (const status of ['unsupported', 'idle', 'checking', 'current', 'error'] as const) expect(updatePill({ status, current: '0.3.8' })).toBeNull()
    expect(updatePill({ ...ready, status: 'downloading', percent: 40 })).toEqual({ text: '40%', label: 'Downloading update 0.3.9 (40%)' })
    expect(updatePill(ready)).toEqual({ text: 'Update', label: 'Restart to update to 0.3.9' })
  })
})
