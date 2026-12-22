import { describe, expect, it } from 'vitest'
import { httpError } from '../src/main/engines/engines'

describe('httpError', () => {
  it('turns a rejected key into an actionable message with the provider text', () => {
    const msg = httpError(401, '{"error":{"message":"Incorrect API key provided","type":"authentication_error"}}')
    expect(msg).toBe('The provider rejected the API key (HTTP 401): Incorrect API key provided. Check the key in Settings → Engines.')
  })
  it('names rate limits and server errors, and keeps plain bodies', () => {
    expect(httpError(429, '')).toBe('Rate limit or quota reached (HTTP 429). Wait a moment or switch model.')
    expect(httpError(503, 'down')).toContain('server error (HTTP 503): down')
    expect(httpError(404, 'no such model')).toBe('HTTP 404: no such model')
  })
})
