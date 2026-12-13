import { describe, expect, it } from 'vitest'
import { canAutoInstall, updateLabel } from '../src/renderer/src/components/UpdateNotice'

const ready = { status: 'ready' as const, current: '0.3.8', version: '0.3.9' }

describe('auto-install after an update downloads', () => {
  it('installs on its own when nothing is unsaved', () => expect(canAutoInstall(ready, false, false)).toBe(true))
  it('waits while code files are unsaved', () => expect(canAutoInstall(ready, true, false)).toBe(false))
  it('waits after the owner chose Later', () => expect(canAutoInstall(ready, false, true)).toBe(false))
  it('never installs before the download finishes', () => expect(canAutoInstall({ ...ready, status: 'downloading' }, false, false)).toBe(false))
})

describe('top bar update icon', () => {
  it('says what a click does, or what is happening', () => {
    expect(updateLabel({ status: 'current', current: '0.3.8' })).toBe('Check for updates (version 0.3.8)')
    expect(updateLabel({ ...ready, status: 'downloading', percent: 40 })).toBe('Downloading update 0.3.9 (40%)')
    expect(updateLabel(ready)).toBe('Restart to update to 0.3.9')
  })
})
