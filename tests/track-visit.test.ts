import { describe, expect, it } from 'vitest'
import { siteHost, visitRow } from '../supabase/functions/track-visit/visit'

describe('visitor tracking', () => {
  it('matches a site with or without www, scheme or path, and nothing else', () => {
    expect(siteHost('https://www.Example.com/a?b')).toBe('example.com')
    expect(siteHost('example.com')).toBe('example.com')
    expect(siteHost('https://example.com.evil.io')).not.toBe('example.com')
    expect(['', 'null', 'javascript:alert(1)', 'file:///etc'].map(siteHost)).not.toContain('example.com')
    expect(siteHost('')).toBe('')
  })
  it('stores known fields only, without the query string', () => {
    expect(visitRow({ path: '/reset?token=abc#x', ref_domain: 5, country: 'in', device_type: 'fridge', org_id: 'other' }))
      .toEqual({ path: '/reset', ref_domain: '', country: 'in', device_type: '' })
  })
})
