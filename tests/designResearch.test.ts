import { describe, expect, it } from 'vitest'
import { galleryEntries, designReferences, designResearchBlock, DESIGN_SYSTEM_PATH } from '../src/shared/designResearch'

describe('design research', () => {
  it('maps a niche to its Awwwards category and a gallery search', () => {
    const r = designReferences('A one-page website for a local gym')
    expect(r.niche).toBe('sports')
    expect(r.urls[0]).toBe('https://www.awwwards.com/websites/sports/')
    expect(r.urls[1]).toBe('https://godly.website/?search=gym')
  })
  it('falls back to sites of the day and adds app galleries for mobile', () => {
    expect(designReferences('something odd').urls[0]).toContain('sites_of_the_day')
    expect(designReferences('a mobile banking tool').urls).toContain('https://mobbin.com/')
    expect(designReferences('a one-page landing for a bakery').urls).toContain('https://onepagelove.com/')
    expect(designReferences('a dark minimal saas dashboard').urls.length).toBeLessThanOrEqual(6)
  })
  it('gives designers research, frontend the system, others nothing', () => {
    expect(designResearchBlock('designer', 'restaurant site')).toContain('hotel-restaurant')
    expect(designResearchBlock('designer', 'x')).toContain(DESIGN_SYSTEM_PATH)
    expect(designResearchBlock('frontend', 'x')).toContain(DESIGN_SYSTEM_PATH)
    expect(designResearchBlock('backend', 'x')).toBe('')
  })
  it('pulls award site names and links out of a rendered gallery page', () => {
    const md = '**Ad** junk\n- [![fitlab](https://assets.awwwards.com/a.jpg)](https://www.awwwards.com/sites/fitlab-1)\n- [![fitlab](https://assets.awwwards.com/a.jpg)](https://www.awwwards.com/sites/fitlab-1)\n- [![Armada](https://x/b.png)](https://www.awwwards.com/sites/armada)'
    expect(galleryEntries(md)).toEqual([{ name: 'fitlab', url: 'https://www.awwwards.com/sites/fitlab-1' }, { name: 'Armada', url: 'https://www.awwwards.com/sites/armada' }])
    expect(galleryEntries('nothing here')).toEqual([])
  })
})
