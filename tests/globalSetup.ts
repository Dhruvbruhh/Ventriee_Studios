import { readdirSync, rmdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Every test fixture in this suite is an mkdtempSync folder named ventriee-*
// that nothing deletes. Left alone they pile up until the disk fills: 25k
// folders and 13 GB broke the suite with "No space left on device". Fixtures
// must stay in the real system temp, because some tests assert a folder is
// "outside a Git repository", so rather than relocating them this sweeps the
// stale ones at the start of each run.
//
// node_modules and the temp folder are shared with other checkouts, so only our
// own prefix is touched, and only outside a generous window so a suite run in
// progress is never disturbed.
const PREFIX = 'ventriee-'
const STALE_MS = 30 * 60 * 1000

function remove(path: string) {
  // Most leftovers are empty. rmdirSync answers instantly, while rmSync retries
  // for about 100 ms on a directory another process still holds open, and one
  // locked folder per terminal test made the sweep cost seconds.
  try {
    rmdirSync(path)
    return
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOTEMPTY') return
  }
  try {
    rmSync(path, { recursive: true, force: true })
  } catch {
    // Locked by another process. The next run retries it.
  }
}

export default function setup() {
  const root = tmpdir()
  let names: string[]
  try {
    names = readdirSync(root)
  } catch {
    return
  }
  const cutoff = Date.now() - STALE_MS
  for (const name of names) {
    if (!name.startsWith(PREFIX)) continue
    const path = join(root, name)
    try {
      if (statSync(path).mtimeMs > cutoff) continue
      remove(path)
    } catch {
      // Already gone between the listing and the stat.
    }
  }
}
