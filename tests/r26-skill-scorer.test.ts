import { describe, expect, it } from 'vitest'
import { bm25, docOf, stemToken } from '../src/main/knowledge/bm25'
import { bm25SkillScorer, matchSkills, skillScore, type SkillScorer } from '../src/main/extensions/skillMatch'
import type { SkillRecord } from '../src/shared/types'

const skill = (id: string, description: string, extra: Partial<SkillRecord> = {}): SkillRecord => ({
  id,
  name: id.replace(/-/g, ' '),
  description,
  path: `/skills/${id}`,
  enabled: true,
  version: '1.0.0',
  uses: 0,
  successes: 0,
  source: 'local',
  updatedAt: 0,
  ...extra
})

describe('BM25 shared maths', () => {
  it('scores a document that contains the term and zero for one that does not', () => {
    const docs = [docOf(['login', 'token', 'login']), docOf(['invoice', 'amount'])]
    const [hit, miss] = bm25(['login'], docs)
    expect(hit).toBeGreaterThan(0)
    expect(miss).toBe(0)
  })

  it('values a rare term above one that every document contains', () => {
    const docs = [docOf(['page', 'pricing']), docOf(['page', 'contact']), docOf(['page', 'about'])]
    const [rare] = bm25(['pricing'], docs)
    const [common] = bm25(['page'], docs)
    expect(rare).toBeGreaterThan(common)
  })

  it('weights a repeated term more than a single occurrence', () => {
    const once = docOf(['gsap', 'and', 'colour'])
    const thrice = docOf(['gsap', 'gsap', 'gsap', 'colour'])
    const [a, b] = bm25(['gsap'], [once, thrice])
    expect(b).toBeGreaterThan(a)
  })

  it('gives every document zero for an empty query rather than NaN', () => {
    expect(bm25([], [docOf(['a'])])).toEqual([0])
    expect(bm25(['a'], [])).toEqual([])
  })

  it('stems inflections the same way the project index does', () => {
    expect(stemToken('staging')).toBe(stemToken('stage'))
    expect(stemToken('commits')).toBe('commit')
  })
})

describe('R26 skill ranking by BM25', () => {
  it('reports which ranker decided', () => {
    const result = matchSkills({ task: 'Add gsap animation', skills: [skill('gsap-core', 'Animation library.')] })
    expect(result.scorer).toBe('bm25')
    expect(matchSkills({ task: 'Add gsap animation', skills: [] }).scorer).toBe('bm25')
  })

  it('ranks the skill that matches the rare word above one that only shares a common word', () => {
    // Every skill mentions "animation"; only one mentions the scroll pinning the task asks for.
    const skills = [
      skill('animation-basics', 'Animation timing for buttons and modals.'),
      skill('animation-colour', 'Animation colour and fade curves.'),
      skill('gsap-scrolltrigger', 'Scroll-linked animation, pinning and scrub.'),
      skill('animation-a11y', 'Animation motion preferences and reduced motion.')
    ]
    const result = matchSkills({ task: 'Pin the hero while it scrubs on scroll', skills })
    expect(result.picked.map((s) => s.id)).toEqual(['gsap-scrolltrigger'])
  })

  it('ranks a skill that fits without sharing an exact word, through stemming', () => {
    // The task says "commits"; the skill says "commit". No exact word is shared.
    const skills = [skill('git-workflow', 'Branching strategy, commit hygiene and merge order.'), skill('excel-export', 'Pivot tables.')]
    const result = matchSkills({ task: 'Tidy up how we do commits', skills })
    expect(result.picked.map((s) => s.id)).toEqual(['git-workflow'])
  })

  it('ranks a skill that fits without sharing an exact word, through an alias', () => {
    // "navbar" and "navigation" are the same thing; the token is normalised first.
    const skills = [skill('nav-patterns', 'Navigation menu patterns and disclosure.')]
    const result = matchSkills({ task: 'Add a responsive navbar to the header', skills })
    expect(result.picked.map((s) => s.id)).toEqual(['nav-patterns'])
  })

  it('puts the better-fitting skill first so the budget keeps it', () => {
    const weak = skill('guide', 'General landing page wording guidance.')
    const strong = skill('gsap-scrolltrigger', 'Scroll-linked animation, pinning and scrub for landing pages.')
    const result = matchSkills({ task: 'Add a scroll-linked hero animation with pinning', skills: [weak, strong] })
    expect(result.picked[0].id).toBe('gsap-scrolltrigger')
    expect(skillScore('Add a scroll-linked hero animation with pinning', strong)).toBeGreaterThan(
      skillScore('Add a scroll-linked hero animation with pinning', weak)
    )
  })

  it('keeps a name hit above a description hit at equal length', () => {
    const named = skill('gsap-core', 'Animation library guidance for teams.')
    const described = skill('motion-guide', 'GSAP animation library guidance for teams.')
    const result = matchSkills({ task: 'Add gsap animation', skills: [described, named] })
    expect(result.picked[0].id).toBe('gsap-core')
  })

  it('still refuses a skill on one incidental word, whatever the ranker', () => {
    const result = matchSkills({ task: 'Update the about page copy', skills: [skill('design-tokens', 'A page of colour variables.')] })
    expect(result.picked).toEqual([])
    expect(result.unmatched).toEqual(['design tokens'])
  })

  it('accepts a different scorer without touching the gate, the cap or the mandatory list', () => {
    // A stand-in for a decision model: it knows "checkout" means "payments".
    const synonymScorer: SkillScorer = {
      id: 'synonyms',
      score(task, skills) {
        const wantsCheckout = /\bcheckout\b/i.test(task)
        return skills.map((s) => (wantsCheckout && /payment|stripe|billing/i.test(`${s.name} ${s.description}`) ? 2 : 0))
      }
    }
    const skills = [
      skill('stripe-billing', 'Subscriptions, webhooks and payment flows.'),
      skill('excel-export', 'Write spreadsheets.'),
      skill('ponytail', 'Lazy senior developer mode.'),
      skill('gsap-core', 'Animation.', { enabled: false })
    ]
    const result = matchSkills({ task: 'Add a checkout button', skills, mandatory: ['ponytail'], scorer: synonymScorer })
    expect(result.scorer).toBe('synonyms')
    expect(result.picked.map((s) => s.id)).toEqual(['ponytail', 'stripe-billing'])
    expect(result.unmatched).toEqual(['excel export'])
    expect(result.blocked).toEqual(['gsap core'])
  })

  it('falls back to BM25 when a scorer throws, and says which one decided', () => {
    const broken: SkillScorer = {
      id: 'broken',
      score() {
        throw new Error('no model configured')
      }
    }
    const result = matchSkills({ task: 'Add gsap animation', skills: [skill('gsap-core', 'Animation library.')], scorer: broken })
    expect(result.scorer).toBe('bm25')
    expect(result.picked.map((s) => s.id)).toEqual(['gsap-core'])
  })

  it('treats a non-finite or missing score as no fit rather than crashing the sort', () => {
    const partial: SkillScorer = {
      id: 'partial',
      score: () => [Number.NaN]
    }
    const result = matchSkills({ task: 'Add gsap animation', skills: [skill('gsap-core', 'Animation.')], scorer: partial })
    expect(result.picked).toEqual([])
    expect(result.unmatched).toEqual(['gsap core'])
  })

  it('caps a custom scorer list too, best first', () => {
    const ranked: SkillScorer = { id: 'ranked', score: (_t, skills) => skills.map((_s, i) => i + 1) }
    const skills = Array.from({ length: 9 }, (_, i) => skill(`skill-${i}`, 'Anything.'))
    const result = matchSkills({ task: 'Do the work', skills, limit: 3, scorer: ranked })
    // Last candidate scores highest.
    expect(result.picked.map((s) => s.id)).toEqual(['skill-8', 'skill-7', 'skill-6'])
  })

  it('exposes the default scorer by id', () => {
    expect(bm25SkillScorer.id).toBe('bm25')
    expect(bm25SkillScorer.score('Add gsap animation', [skill('gsap-core', 'Animation.')])).toHaveLength(1)
  })
})

describe('weak skill matches', () => {
  it('drops a skill that scores far below the best match', () => {
    const fixed: SkillScorer = { id: 'fixed', score: () => [10, 3, 5] }
    const r = matchSkills({
      task: 'three.js performance tier',
      skills: [skill('threejs-webgl', 'a'), skill('netlify-functions', 'b'), skill('gsap-scrolltrigger', 'c')],
      scorer: fixed
    })
    expect(r.picked.map((s) => s.id)).toEqual(['threejs-webgl', 'gsap-scrolltrigger'])
    expect(r.unmatched).toContain('netlify functions')
  })
})

describe('title-weighted skill ranking', () => {
  // Seen in a real run: a 4,000-character brief full of "read", "fix", "docs" and "tickets"
  // ranked a bug-fixing skill and a ticket writer above the landing-page design skill.
  const skills = [
    skill('landing-design', 'Design distinctive landing pages and websites with motion and scroll effects.'),
    skill('fix', 'Fix a bug: read the failing code, find the cause, fix it and check the fix with a test.'),
    skill('to-tickets', 'Turn docs and notes into tickets: read the docs, split the work, write tickets.')
  ]
  const brief = 'Read src/router.tsx first. Read the docs, do not touch docs. Fix anything the checks report and read the code again. ' +
    'Do not open tickets. Read the current landing copy. Fix lint. Read the tokens. Then build the page.'

  it('ranks by what the work is, not by procedure words in the brief', () => {
    const picked = matchSkills({ task: `Build the receipt landing page ${brief}`, title: 'Build the receipt landing page', skills }).picked.map((s) => s.id)
    expect(picked[0]).toBe('landing-design')
    expect(picked).not.toContain('to-tickets')
  })

  it('falls back to the full text when the title matches nothing', () => {
    const picked = matchSkills({ task: 'Qzx task. Fix the failing test and check the fix.', title: 'Qzx', skills }).picked.map((s) => s.id)
    expect(picked[0]).toBe('fix')
  })
})
