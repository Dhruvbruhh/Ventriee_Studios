import type { ProjectSpec } from './projectSpec'
import type { StackRecommendation } from './stackAdvisor'

/** Where the PRD lives inside a project. The owner edits it there; the planner reads it from disk. */
export const PRD_PATH = ['docs', 'ventriee', 'prd.md'] as const

const list = (items: string[], empty = '- (none stated)') => (items.length ? items.map((i) => `- ${i}`).join('\n') : empty)

/** User roles implied by what the product does. Only from detected capabilities, never invented. */
function roles(spec: ProjectSpec): string[] {
  const out = [spec.capabilities.includes('auth') ? 'Signed-in user' : 'Visitor']
  if (spec.capabilities.includes('admin')) out.push('Administrator (manages content, users and settings)')
  if (spec.capabilities.includes('multiTenant')) out.push('Organisation owner (manages their own organisation only)')
  return out
}

/**
 * A first-draft Product Requirements Document from the approved spec and stack. Deterministic,
 * no model call. Anything the spec does not know is marked "To confirm" instead of guessed.
 */
export function prdMarkdown(spec: ProjectSpec, rec: StackRecommendation): string {
  const confirm = '- To confirm with the owner'
  return `# Product requirements (draft)

Generated when the architecture was approved. Edit this file freely: the planner reads it before every plan, and it is never overwritten.

## Product overview
${spec.summary || spec.idea}

## Problem statement
${spec.idea}

## Target audience
${list(spec.audience, confirm)}

## Objectives
- Ship the features below on ${spec.platforms.join(', ')} at ${spec.scale} scale.
${confirm}

## Features
Required:
${list(spec.features, '- (see the idea above)')}

Future scope:
${confirm}

## User roles
${list(roles(spec))}

## User journeys
${spec.features.length ? spec.features.slice(0, 6).map((f) => `- A user reaches "${f}" from the home screen and completes it without help.`).join('\n') : confirm}

## Functional requirements
${list(spec.features.map((f) => `${f} works end to end with real data.`), confirm)}

## Non-functional requirements
${list([...spec.performance, 'Accessible: keyboard navigation and WCAG AA contrast.', 'Responsive from 390px phones to desktop.'])}

## Design direction
Original and brand-specific, informed by research of the niche. No generic template look.
${confirm}

## Technical architecture
${rec.layers.map((l) => `- ${l.layer}: ${l.pick.name}`).join('\n')}

Language: ${rec.language}. Details: docs/ventriee/architecture.md.

## Security
${list(spec.security)}

## Integrations
${list(spec.integrations)}

## Acceptance criteria
${list(spec.features.map((f) => `${f}: works in the running app and is covered by a test.`), confirm)}
- No console errors; no sideways scroll at phone or tablet width.

## Milestones
1. Foundation: project setup, ${spec.capabilities.includes('auth') ? 'sign-in, ' : ''}data model.
2. Core features.
3. Integrations and polish.
4. QA, review and fixes.
5. Launch after owner approval.

## Risks
${list(rec.tradeOffs)}

## Out of scope
- Anything not listed above until the owner adds it here.
`
}
