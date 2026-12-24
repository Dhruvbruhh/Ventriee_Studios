import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// Electron throws on a second ipcMain.handle for one channel, which stops startup before any window opens.
it('registers each IPC handler once', () => {
  const src = readFileSync(join(__dirname, '../src/main/index.ts'), 'utf8')
  const names = [...src.matchAll(/\bhandle\(IPC\.(\w+)/g)].map((m) => m[1])
  expect(names.length).toBeGreaterThan(50)
  expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([])
})
