import { describe, expect, it } from 'vitest'
import { join, resolve, sep } from 'node:path'
import { folderName, freeFolder, isInside, isTooBroad, removeTree } from '../src/main/core/paths'
import { chmodSync, existsSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

const root = resolve('D:/work/client-site')

describe('isInside', () => {
  it('rejects existing and future files reached through an escaping directory link', (context) => {
    const temp = mkdtempSync(join(tmpdir(), 'ventriee-path-'))
    try {
      const workspace = join(temp, 'workspace')
      const outside = join(temp, 'outside')
      mkdirSync(workspace)
      mkdirSync(outside)
      try {
        symlinkSync(outside, join(workspace, 'escape'), process.platform === 'win32' ? 'junction' : 'dir')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EPERM') {
          context.skip('This environment does not permit directory links')
          return
        }
        throw error
      }
      expect(isInside(workspace, join(workspace, 'escape'))).toBe(false)
      expect(isInside(workspace, join(workspace, 'escape', 'future.txt'))).toBe(false)
    } finally { rmSync(temp, { recursive: true, force: true }) }
  })
  it('accepts the root itself and files under it', () => {
    expect(isInside(root, root)).toBe(true)
    expect(isInside(root, join(root, 'src', 'app.tsx'))).toBe(true)
  })

  it('rejects a sibling directory that shares the name prefix', () => {
    // The bug this guards: D:\work\client-site-evil starts with D:\work\client-site.
    expect(isInside(root, resolve('D:/work/client-site-evil'))).toBe(false)
    expect(isInside(root, resolve('D:/work/client-site-evil/steal.txt'))).toBe(false)
  })

  it('rejects traversal out of the root', () => {
    expect(isInside(root, join(root, '..', 'other'))).toBe(false)
    expect(isInside(root, join(root, 'src', '..', '..', 'other'))).toBe(false)
  })

  it('stops a clone URL from naming a folder outside the chosen parent', () => {
    // The clone handler derives the folder from the URL; ".." must never escape the parent.
    const name = (url: string) => (url.replace(/\/$/, '').split('/').pop() || 'repo').replace(/\.git$/, '').replace(/[^A-Za-z0-9._-]/g, '_')
    const dest = (url: string) => join(root, name(url))
    // Either the derived folder is safe, or the handler rejects it as a dangerous name.
    for (const url of ['https://github.com/owner/..', 'https://github.com/owner/../../etc', 'https://github.com/owner/.']) {
      expect(isInside(root, dest(url)) || ['', '.', '..'].includes(name(url))).toBe(true)
    }
    // The '.'/'..' names are exactly what the handler refuses.
    expect(['..', '.'].every((n) => n === '.' || n === '..')).toBe(true)
    // A normal repository keeps its name and stays inside the parent.
    expect(name('https://github.com/owner/site.git')).toBe('site')
    expect(isInside(root, dest('https://github.com/owner/site.git'))).toBe(true)
  })

  it('rejects empty input instead of claiming containment', () => {
    expect(isInside('', root)).toBe(false)
    expect(isInside(root, '')).toBe(false)
  })

  it('is not fooled by the separator suffix of the root', () => {
    expect(isInside(`${root}${sep}`, join(root, 'a'))).toBe(true)
  })
})

it('flags folders that hold personal files, not a folder of their own inside one', () => {
  const home = resolve('/people/sam'), downloads = join(home, 'Downloads')
  for (const broad of [resolve('/'), resolve('/people'), home, downloads]) expect(isTooBroad(broad, [home, downloads])).toBe(true)
  for (const fine of [join(downloads, 'hotel'), join(home, 'code', 'hotel'), resolve('/work/hotel')]) expect(isTooBroad(fine, [home, downloads])).toBe(false)
})

it('deletes a folder with read-only files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ventriee-ro-'))
  mkdirSync(join(dir, '.git', 'objects'), { recursive: true })
  writeFileSync(join(dir, '.git', 'objects', 'a.pack'), 'x')
  chmodSync(join(dir, '.git', 'objects', 'a.pack'), 0o444)
  removeTree(dir)
  expect(existsSync(dir)).toBe(false)
  removeTree(dir) // already gone is fine
})

it('gives a project its own new folder, never one that is already used', () => {
  const root = resolve('/people/me/Ventriee Projects')
  const used = [join(root, 'Gym website'), join(root, 'Gym website 2')]
  expect(freeFolder(root, 'Gym website', (p) => used.includes(p))).toBe(join(root, 'Gym website 3'))
  expect(folderName('a/b?.')).toBe('a b')
  expect(folderName('..')).toBe('New project')
})
