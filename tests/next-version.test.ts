import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script without types
import { nextVersion } from '../scripts/next-version.mjs'

describe('release version', () => {
  it('bumps the patch of the last tag', () => expect(nextVersion('0.3.8', '0.3.8')).toBe('0.3.9'))
  it('keeps counting when package.json lags the tags', () => expect(nextVersion('0.3.8', '0.3.12')).toBe('0.3.13'))
  it('uses a manual bump in package.json', () => expect(nextVersion('0.4.0', '0.3.12')).toBe('0.4.0'))
  it('first release uses package.json', () => expect(nextVersion('0.3.8', '')).toBe('0.3.8'))
  it('rejects a broken package.json version', () => expect(() => nextVersion('x', '0.3.8')).toThrow())
})
