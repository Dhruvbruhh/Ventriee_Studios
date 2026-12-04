import { describe, expect, it } from 'vitest'
import { BACKGROUND_PRESETS, normaliseBackground } from '../src/shared/background'

describe('background selection and persistence', () => {
  it('offers the preset library including the default gradient', () => {
    expect(BACKGROUND_PRESETS.map((p) => p.id)).toEqual(['gradient', 'solid', 'ocean', 'sunset', 'paths', 'caustics', 'drape', 'dots', 'flow', 'halftone', 'ink', 'rain-glass', 'topo'])
  })

  it('keeps a known preset id', () => {
    expect(normaliseBackground('ocean')).toBe('ocean')
    expect(normaliseBackground('solid')).toBe('solid')
  })

  it('falls back to the default gradient for unknown or empty values', () => {
    expect(normaliseBackground('nope')).toBe('gradient')
    expect(normaliseBackground(undefined)).toBe('gradient')
    expect(normaliseBackground(null)).toBe('gradient')
    expect(normaliseBackground('')).toBe('gradient')
  })

  it('keeps a custom image value prefixed with image:', () => {
    expect(normaliseBackground('image:data:image/png;base64,AAAA')).toBe('image:data:image/png;base64,AAAA')
    expect(normaliseBackground('image:https://example.com/bg.png')).toBe('image:https://example.com/bg.png')
  })
})
