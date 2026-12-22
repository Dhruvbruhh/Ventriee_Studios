import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveKey } from '../src/main/engines/engines'
import { isInside } from '../src/main/core/paths'
import { allowedBackgroundExt, backgroundsDir, clearBackgroundFiles } from '../src/main/core/backgroundFiles'
import type { Credentials } from '../src/main/core/credentials'

describe('per-provider API key resolution', () => {
  // A minimal Credentials stand-in: provider keys live under `cred:provider:<id>`,
  // engine slot keys under `cred:<engine>`.
  const store = new Map<string, string>()
  const creds = {
    getKey: (k: string) => store.get(k) ?? null,
    get: (engine: string) => store.get(`cred:${engine}`) ?? null
  } as unknown as Credentials

  it('resolves each provider to its own key when two share an engine', () => {
    store.set('cred:provider:prv-a', 'keyA')
    store.set('cred:provider:prv-b', 'keyB')
    // Same engine (api-custom), different providers: each keeps its own key.
    expect(resolveKey(creds, 'api-custom', 'prv-a')).toBe('keyA')
    expect(resolveKey(creds, 'api-custom', 'prv-b')).toBe('keyB')
  })

  it('falls back to the shared engine slot only when the provider has no own key', () => {
    store.set('cred:api-custom', 'engineKey')
    store.delete('cred:provider:prv-unknown')
    expect(resolveKey(creds, 'api-custom', undefined)).toBe('engineKey')
    expect(resolveKey(creds, 'api-custom', 'prv-unknown')).toBe('engineKey')
  })

  it('prefers the provider key even when an engine slot exists', () => {
    store.set('cred:api-custom', 'engineKey')
    store.set('cred:provider:prv-a', 'keyA')
    expect(resolveKey(creds, 'api-custom', 'prv-a')).toBe('keyA')
  })
})

describe('background folder path containment', () => {
  const base = mkdtempSync(join(tmpdir(), 'vent-bg-'))
  const bg = backgroundsDir(base)
  mkdirSync(bg, { recursive: true })

  it('accepts a file inside the backgrounds folder', () => {
    expect(isInside(bg, join(bg, 'abc123.png'))).toBe(true)
  })

  it('rejects a `..` escape out of the folder', () => {
    expect(isInside(bg, join(bg, '..', 'evil.png'))).toBe(false)
  })

  it('clearing before any image was picked does not throw', () => {
    expect(() => clearBackgroundFiles(mkdtempSync(join(tmpdir(), 'vent-bg-none-')))).not.toThrow()
  })
})

describe('background image extension allowlist', () => {
  it('accepts the supported image types', () => {
    for (const f of ['a.png', 'a.jpg', 'a.jpeg', 'a.gif', 'a.webp', 'a.bmp']) {
      expect(allowedBackgroundExt(f)).toBe(true)
    }
  })

  it('rejects anything else', () => {
    expect(allowedBackgroundExt('a.svg')).toBe(false)
    expect(allowedBackgroundExt('a.txt')).toBe(false)
    expect(allowedBackgroundExt('a')).toBe(false)
  })
})
