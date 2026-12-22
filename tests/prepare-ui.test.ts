import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PrepareCard } from '../src/renderer/src/components/PrepareCard'
import { analyzeIdea } from '../src/shared/projectSpec'
import { plainRecommendation, recommendStack } from '../src/shared/stackAdvisor'
import type { PrepState } from '../src/shared/types'

const spec = analyzeIdea('I want to build a complete gym management SaaS with a member application, trainer dashboard, payments, payroll, community and AI fitness coach.')
const base: PrepState = {
  projectId: 'p1', stage: 'analyzed', spec, answers: {}, overrides: {},
  recommendation: plainRecommendation(recommendStack(spec)), approvedAt: null,
  skills: { queries: [], candidates: [], installed: [], errors: [] }, resources: [], updatedAt: 0
}
const render = (s: PrepState) => renderToStaticMarkup(createElement(PrepareCard, { projectId: 'p1', idea: spec.idea, initial: s }))

describe('PrepareCard', () => {
  it('shows requirements, questions, the stack with alternatives and the approval button', () => {
    const html = render(base)
    for (const t of ['Requirements', 'SaaS', 'payroll', 'Recommended stack', 'Expo (React Native)', 'Flutter', 'Stripe', 'Approve this architecture', 'Trade-offs and cost', 'iOS, Android, or both']) expect(html).toContain(t)
    expect(html).toContain('aria-label="mobile choice"')
    expect(html).not.toContain('Find skills')
  })

  it('after approval: skills with vetting notes, disabled rejects, installed provenance, docs', () => {
    const html = render({
      ...base, stage: 'ready', approvedAt: 1,
      skills: {
        queries: ['stripe'],
        candidates: [
          { ref: 'stripe/ai@stripe-best-practices', owner: 'stripe', repo: 'ai', skill: 'stripe-best-practices', installs: 34700, url: 'https://skills.sh/stripe/ai/stripe-best-practices', query: 'stripe', ok: true, score: 3400, notes: ['Published by the technology vendor'] },
          { ref: 'x/y@tiny', owner: 'x', repo: 'y', skill: 'tiny', installs: 12, url: 'https://skills.sh/x/y/tiny', query: 'stripe', ok: false, score: 1, notes: ['Only 12 installs; below the 200 floor'] }
        ],
        installed: [{ ref: 'expo/skills@expo-module', skillId: 'expo-module', source: 'https://github.com/expo/skills', commit: '18e8440f8e9e', license: 'MIT License', installedAt: 1, scan: 'SAFE', executable: false, projectPath: null }],
        errors: []
      },
      resources: [{ title: 'Stripe documentation', url: 'https://docs.stripe.com', layer: 'payments', kind: 'official-docs', relevance: '', status: 'ok', checkedAt: 1 }]
    })
    for (const t of ['Skills (skills.sh)', 'Find skills', 'stripe/ai@stripe-best-practices', 'Published by the technology vendor', 'below the 200 floor', '✓ expo/skills@expo-module', 'scan SAFE', '18e8440', 'Stripe documentation', 'Check links']) expect(html).toContain(t)
    expect(html).not.toContain('Approve this architecture')
    expect(html).toMatch(/<input type="checkbox" disabled=""/)
  })
})
