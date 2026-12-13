import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FileService, MAX_TEXT_BYTES, workspacePath } from '../src/main/editor/files'
let root: string
const files = new FileService()
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'ventriee-files-')) })
afterEach(() => rmSync(root, { recursive: true, force: true }))
describe('workspace editor files', () => {
  it('round-trips Unicode, BOM, CRLF and atomic replacement', (context) => {
    writeFileSync(join(root, 'hello.py'), '\ufeffprint("नमस्ते")\r\n')
    const file = files.read(root, 'hello.py')
    expect(file.bom).toBe(true)
    let saved
    try { saved = files.save(root, { ...file, text: file.text + '# edited\r\n' }) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') { context.skip('File replacement is denied by this environment'); return }
      throw error
    }
    expect(saved.version).not.toBe(file.version)
    expect(readFileSync(join(root, 'hello.py'), 'utf8')).toBe('\ufeffprint("नमस्ते")\r\n# edited\r\n')
    expect(files.list(root).some((entry) => entry.name.endsWith('.tmp'))).toBe(false)
  })
  it('refuses to overwrite changes made by an agent', () => {
    writeFileSync(join(root, 'a.ts'), 'original')
    const opened = files.read(root, 'a.ts')
    writeFileSync(join(root, 'a.ts'), 'agent version')
    expect(() => files.save(root, { ...opened, text: 'my edits' })).toThrow('changed on disk')
    expect(readFileSync(join(root, 'a.ts'), 'utf8')).toBe('agent version')
  })
  it.each(['../outside.txt', 'C:\\outside.txt', '.git/config', 'file.txt:stream', 'NUL', 'bad\nname.txt'])('rejects unsafe paths: %s', (path) => {
    expect(() => workspacePath(root, path)).toThrow()
  })
  it('rejects binary, non-UTF8 and oversized files', () => {
    writeFileSync(join(root, 'binary'), Buffer.from([1, 0, 2]))
    writeFileSync(join(root, 'encoded'), Buffer.from([0xff, 0xfe, 0xff]))
    writeFileSync(join(root, 'large'), Buffer.alloc(MAX_TEXT_BYTES + 1, 'a'))
    expect(() => files.read(root, 'binary')).toThrow('Binary')
    expect(() => files.read(root, 'encoded')).toThrow('UTF-8')
    expect(() => files.read(root, 'large')).toThrow('2 MB')
  })
  it('creates files without clobbering and searches nested source paths', () => {
    files.create(root, 'src', true); files.create(root, 'src/main.rs', false)
    expect(() => files.create(root, 'src/main.rs', false)).toThrow()
    mkdirSync(join(root, 'node_modules'))
    writeFileSync(join(root, 'node_modules', 'hidden.rs'), '')
    expect(files.find(root, '.rs').map((entry) => entry.path)).toEqual(['src/main.rs'])
  })
  it('renames and moves inside the project without overwriting or escaping', () => {
    mkdirSync(join(root, 'src')); mkdirSync(join(root, 'lib'))
    writeFileSync(join(root, 'src', 'a.ts'), 'a'); writeFileSync(join(root, 'lib', 'b.ts'), 'b')
    files.rename(root, 'src/a.ts', 'lib/a.ts')
    expect(readFileSync(join(root, 'lib', 'a.ts'), 'utf8')).toBe('a')
    expect(() => files.rename(root, 'lib/a.ts', 'lib/b.ts')).toThrow('already exists')
    expect(() => files.rename(root, 'lib/a.ts', '../escape.ts')).toThrow()
    expect(() => files.rename(root, 'lib/a.ts', '.git/a.ts')).toThrow()
    expect(() => files.rename(root, 'lib', 'lib/inner')).toThrow('into itself')
    expect(() => files.rename(root, 'lib/a.ts', 'missing/a.ts')).toThrow('does not exist')
    files.rename(root, 'lib/b.ts', 'lib/B.ts')
    expect(files.list(root, 'lib').map((e) => e.name)).toContain('B.ts')
  })
  it('searches file contents with line positions, skipping hidden, binary and oversized files', async () => {
    mkdirSync(join(root, 'src')); mkdirSync(join(root, 'node_modules'))
    writeFileSync(join(root, 'src', 'a.ts'), 'const x = 1\r\nexport const Needle = 2\n')
    writeFileSync(join(root, 'node_modules', 'dep.js'), 'needle')
    writeFileSync(join(root, 'bin.dat'), Buffer.from([0x6e, 0x65, 0x65, 0x64, 0x6c, 0x65, 0]))
    writeFileSync(join(root, 'big.txt'), 'needle'.padEnd(MAX_TEXT_BYTES + 1, ' '))
    const result = await files.search(root, 'needle')
    expect(result.hits).toEqual([{ path: 'src/a.ts', line: 2, column: 14, preview: 'export const Needle = 2' }])
    expect((await files.search(root, 'needle', { matchCase: true })).hits).toEqual([])
    // Whole word: 'needle' does not match inside 'needles' (both files match on their line 2 only).
    writeFileSync(join(root, 'src', 'b.ts'), 'needles everywhere\nneedle exactly\n')
    expect((await files.search(root, 'needle', { wholeWord: true })).hits.map((h) => h.line)).toEqual([2, 2])
    // Regex toggles work and invalid patterns are rejected.
    expect((await files.search(root, 'Needle|needles', { regex: true })).hits.length).toBeGreaterThan(0)
    await expect(files.search(root, '[', { regex: true })).rejects.toThrow()
    // Include/exclude filter files by path.
    expect((await files.search(root, 'needle', { exclude: 'b.ts' })).hits.map((h) => h.path)).toEqual(['src/a.ts'])
    await expect(files.search(root, '')).rejects.toThrow()
  })
  it('replaces matches across all project files (not just open tabs)', async () => {
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'src', 'a.ts'), 'const x = needle\nexport const y = needle\n')
    writeFileSync(join(root, 'src', 'b.md'), 'needle only once\n')
    writeFileSync(join(root, 'other.txt'), 'Needle uppercase\n')
    // Match-case skips the uppercase Needle: only the two lowercase files change.
    expect(await files.replaceAll(root, 'needle', 'N', { matchCase: true })).toEqual({ files: 2, replacements: 3 })
    expect(readFileSync(join(root, 'src', 'a.ts'), 'utf8')).toBe('const x = N\nexport const y = N\n')
    expect(readFileSync(join(root, 'src', 'b.md'), 'utf8')).toBe('N only once\n')
    expect(readFileSync(join(root, 'other.txt'), 'utf8')).toBe('Needle uppercase\n')
    // Case-insensitive by default also replaces the uppercase occurrence.
    expect(await files.replaceAll(root, 'needle', 'NEEDLE')).toEqual({ files: 1, replacements: 1 })
    expect(readFileSync(join(root, 'other.txt'), 'utf8')).toBe('NEEDLE uppercase\n')
    // Include narrows which files can change; the others are left alone.
    writeFileSync(join(root, 'src', 'a.ts'), 'needle\n')
    writeFileSync(join(root, 'src', 'b.md'), 'needle\n')
    expect(await files.replaceAll(root, 'needle', 'X', { include: 'src' })).toEqual({ files: 2, replacements: 2 })
    expect(readFileSync(join(root, 'src', 'a.ts'), 'utf8')).toBe('X\n')
    expect(readFileSync(join(root, 'src', 'b.md'), 'utf8')).toBe('X\n')
    expect(readFileSync(join(root, 'other.txt'), 'utf8')).toBe('NEEDLE uppercase\n')
  })
})
