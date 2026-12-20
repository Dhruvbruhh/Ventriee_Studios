import { describe, expect, it } from 'vitest'
import { newLeads, parseLeads } from '../src/shared/salesLeads'

const md = `# Leads

Some intro text.

| Company | Website | Industry | Why they fit | Source |
| --- | :--- | --- | --- | --- |
| **Acme Bakery** | [acme.com](https://www.acme.com/) | Food | Slow mobile site | [maps](https://maps.example/acme) |
| Blue Gym | https://bluegym.io | Fitness | No booking flow (unverified) | https://dir.example/blue |
|  | https://empty.example | | | |

| Notes |
| --- |
| not a lead table |
`

describe('sales leads', () => {
  it('parses the lead table, links and extra columns', () => {
    const leads = parseLeads(md)
    expect(leads).toHaveLength(2)
    expect(leads[0]).toEqual({
      name: 'Acme Bakery',
      url: 'https://www.acme.com/',
      niche: 'Food',
      notes: 'Why they fit: Slow mobile site\nSource: [maps](https://maps.example/acme)'
    })
    expect(leads[1].url).toBe('https://bluegym.io')
    expect(leads[1].notes).toContain('(unverified)')
  })

  it('skips leads already on the board by website or name, and in-file duplicates', () => {
    const leads = [...parseLeads(md), { name: 'acme bakery', url: '', niche: '', notes: '' }]
    expect(newLeads(leads, [{ name: 'Other', url: 'http://acme.com' }]).map((l) => l.name)).toEqual(['Blue Gym'])
    expect(newLeads(leads, [{ name: 'BLUE GYM', url: '' }]).map((l) => l.name)).toEqual(['Acme Bakery'])
    expect(newLeads(leads, [])).toHaveLength(2)
  })

  it('returns nothing for a file without a lead table', () => {
    expect(parseLeads('# Leads\n\nNone yet.')).toEqual([])
  })
})
