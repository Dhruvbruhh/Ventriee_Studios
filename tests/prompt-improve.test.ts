import { describe, expect, it } from 'vitest'
import {
  DEFAULT_IMPROVE_BUDGET,
  estimateTokens,
  hardConstraints,
  improveRequirement,
  lostObligations,
  trimToBudget
} from '../src/main/orchestration/promptImprove'

const DESCRIPTION = `Build the booking page.

Requirements:
- Never send card data to the analytics service.
- Must validate the date range on the server.
- Keep the form at most 900px wide.
- Use exactly three steps: dates, room, confirm.`

describe('hardConstraints', () => {
  it('finds the clauses that state an obligation and the words that carry it', () => {
    const found = hardConstraints(DESCRIPTION)
    expect(found.map((o) => o.text)).toEqual([
      'Never send card data to the analytics service.',
      'Must validate the date range on the server.',
      'Keep the form at most 900px wide.',
      'Use exactly three steps: dates, room, confirm.'
    ])
    expect(found[0].literals).toEqual([])
    expect(found[2].literals).toContain('900px')
    // A number written as a word is a literal too: "three steps" is not decoration.
    expect(found[3].literals).toContain('three')
  })

  it('ignores prose with no obligation in it', () => {
    expect(hardConstraints('The hotel has twelve rooms and a restaurant.')).toEqual([])
  })

  it('strips list markers and dedupes the same rule written twice', () => {
    const found = hardConstraints('- never log the token\n* Never log the token\n\n1. only run this once')
    expect(found).toHaveLength(2)
    expect(found[0].text).toBe('never log the token')
  })

  it('keeps backticked identifiers as markers', () => {
    const [found] = hardConstraints('Only import `@/lib/db` from the server folder.')
    expect(found.literals).toContain('`@/lib/db`')
  })
})

describe('lostObligations', () => {
  it('reports a clause the rewrite dropped, and none that it kept', () => {
    const kept = hardConstraints(DESCRIPTION)
    const rewrite = 'Validate the date range on the server. Keep the form at most 900px wide.'
    const lost = lostObligations(kept, rewrite)
    expect(lost.map((o) => o.text)).toEqual([
      'Never send card data to the analytics service.',
      'Use exactly three steps: dates, room, confirm.'
    ])
  })

  it('a paraphrase that keeps the obligation word is not a loss', () => {
    const kept = hardConstraints('- Never log the API key.')
    expect(lostObligations(kept, 'Do not ever write the key to a log. Never.')).toEqual([])
  })
})

describe('trimToBudget', () => {
  it('leaves text inside the budget untouched', () => {
    const out = trimToBudget('one\ntwo', 100)
    expect(out).toEqual({ text: 'one\ntwo', dropped: 0 })
  })

  it('drops whole lines over budget and counts them', () => {
    const long = 'a'.repeat(4000)
    const out = trimToBudget(`first\n${long}\nsecond`, 10)
    expect(out.text).toBe('first')
    expect(out.dropped).toBe(2)
    expect(estimateTokens(out.text)).toBeLessThanOrEqual(10)
  })

  it('cuts a single over-long line at a word boundary instead of returning nothing', () => {
    const out = trimToBudget('alpha beta gamma delta epsilon zeta eta theta', 4)
    expect(out.text.length).toBeGreaterThan(0)
    expect(out.text.endsWith(' ')).toBe(false)
    expect(estimateTokens(out.text)).toBeLessThanOrEqual(4)
  })
})

describe('improveRequirement', () => {
  it('keeps the owner requirement and acceptance verbatim with no model at all', () => {
    const r = improveRequirement({ title: 'Booking', description: DESCRIPTION, acceptance: 'Booking saves.' })
    expect(r.source).toBe('local')
    expect(r.text).toContain(DESCRIPTION)
    expect(r.text).toContain('Booking saves.')
    expect(r.text).toContain('Never send card data to the analytics service.')
    expect(r.summary).toContain('local constraint pass')
    expect(r.summary).toContain('4 obligations kept')
  })

  it('restores an obligation a rewrite dropped', () => {
    const r = improveRequirement({
      title: 'Booking',
      description: DESCRIPTION,
      acceptance: '',
      improved: 'Validate the date range on the server. Keep the form at most 900px wide. Then add a confirmation email.'
    })
    expect(r.source).toBe('model')
    expect(r.restored.map((o) => o.text)).toEqual([
      'Never send card data to the analytics service.',
      'Use exactly three steps: dates, room, confirm.'
    ])
    expect(r.text).toContain('Constraints carried from the original')
    expect(r.text).toContain('Never send card data to the analytics service.')
    expect(r.summary).toContain('2 put back')
  })

  it('never lets a rewrite replace the requirement itself', () => {
    const r = improveRequirement({ title: 'T', description: DESCRIPTION, acceptance: 'Done.', improved: 'Do it well.' })
    expect(r.text).toContain(DESCRIPTION)
    expect(r.text).toContain('Done.')
  })

  it('caps the rewritten part at the token budget', () => {
    const r = improveRequirement({
      title: 'T',
      description: 'Short task.',
      acceptance: '',
      improved: Array.from({ length: 60 }, (_, i) => `Line ${i} about the work.`).join('\n'),
      maxTokens: 120
    })
    expect(r.budget).toBe(120)
    expect(r.dropped).toBeGreaterThan(0)
    // The verbatim requirement is not inside the budget.
    expect(r.text).toContain('Short task.')
  })

  it('falls back to the local pass when the rewrite is unusable', () => {
    const r = improveRequirement({ title: 'T', description: '- never log secrets', acceptance: '', improved: 'ok' })
    expect(r.source).toBe('local')
    expect(r.text).toContain('never log secrets')
    expect(r.summary).toContain('too thin')
  })

  it('says so when no optimizer model is set instead of pretending it improved', () => {
    const r = improveRequirement({ title: 'T', description: DESCRIPTION, acceptance: '', note: 'no optimizer model set' })
    expect(r.source).toBe('local')
    expect(r.summary).toContain('no optimizer model set')
  })

  it('a missing or nonsense budget still applies the default cap', () => {
    for (const bad of [undefined, Number.NaN, -5, Number.POSITIVE_INFINITY]) {
      const r = improveRequirement({ title: 'T', description: DESCRIPTION, acceptance: '', maxTokens: bad })
      expect(r.budget).toBe(DEFAULT_IMPROVE_BUDGET)
    }
  })

  it('strips a fenced rewrite before using it', () => {
    const r = improveRequirement({
      title: 'T',
      description: 'Build the page.',
      acceptance: '',
      improved: '```markdown\nServe the page from the router and add a test for the 404 path.\n```'
    })
    expect(r.text).toContain('Serve the page from the router')
    expect(r.text).not.toContain('```')
  })
})
