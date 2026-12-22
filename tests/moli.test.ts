import { describe, expect, it } from 'vitest'
import { moliFetch } from '../src/main/preview/moli'

describe('moli', () => {
  it('never opens non-web addresses', async () => {
    expect(await moliFetch('file:///etc/passwd')).toBeNull()
    expect(await moliFetch('javascript:alert(1)')).toBeNull()
  })
})
