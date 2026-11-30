import { describe, expect, it } from 'vitest'
import { canAutoInstall } from '../src/renderer/src/components/UpdateNotice'

const ready = { status: 'ready' as const, current: '0.3.8', version: '0.3.9' }

describe('auto-install after an update downloads', () => {
  it('installs on its own when nothing is unsaved', () => expect(canAutoInstall(ready, false, false)).toBe(true))
  it('waits while code files are unsaved', () => expect(canAutoInstall(ready, true, false)).toBe(false))
  it('waits after the owner chose Later', () => expect(canAutoInstall(ready, false, true)).toBe(false))
  it('never installs before the download finishes', () => expect(canAutoInstall({ ...ready, status: 'downloading' }, false, false)).toBe(false))
})
