import { describe, expect, it } from 'vitest'
import gateSource from './demoConfig.ts?raw'
import { isDemo } from './demoConfig'

describe('demo preview mode', () => {
  it('is guarded by import.meta.env.DEV so production builds strip it', () => {
    expect(gateSource).toContain('import.meta.env.DEV')
    expect(gateSource).toContain('?demo=1')
    expect(gateSource).toContain('URLSearchParams')
  })

  it('returns false outside a browser (no window)', () => {
    expect(isDemo()).toBe(false)
  })
})
