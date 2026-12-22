import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/store'
import { SkillService } from '../src/main/skills'
import { PrepareService } from '../src/main/prepare'
import { analyzeIdea } from '../src/shared/projectSpec'
import { recommendStack } from '../src/shared/stackAdvisor'
import { prdMarkdown } from '../src/shared/prd'

const IDEA = 'Gym management SaaS with member login, class bookings, payments and an admin dashboard'

describe('prdMarkdown', () => {
  it('has every PRD section and marks unknowns instead of guessing', () => {
    const spec = analyzeIdea(IDEA)
    const md = prdMarkdown(spec, recommendStack(spec))
    for (const h of ['Product overview', 'Problem statement', 'Target audience', 'Objectives', 'Features', 'User roles', 'User journeys',
      'Functional requirements', 'Non-functional requirements', 'Design direction', 'Technical architecture', 'Security',
      'Integrations', 'Acceptance criteria', 'Milestones', 'Risks', 'Out of scope']) expect(md).toContain(`## ${h}`)
    expect(md).toContain('Administrator')
    expect(md).toContain('To confirm with the owner')
  })
})

describe('PRD in the preparation flow', () => {
  it('is written on approval, never overwritten, and the planner reads the edited file', () => {
    const userData = mkdtempSync(join(tmpdir(), 'ventriee-prd-'))
    const store = new Store(join(userData, 'ventriee.db'))
    const dir = join(userData, 'gym')
    mkdirSync(dir)
    const project = store.createProject({ name: 'Gym', path: dir, description: '' } as never)
    const prep = new PrepareService(store, new SkillService(store, userData))
    prep.analyze(project.id, IDEA)
    prep.approve(project.id)

    const file = join(dir, 'docs', 'ventriee', 'prd.md')
    expect(readFileSync(file, 'utf8')).toContain('# Product requirements (draft)')

    writeFileSync(file, '# My PRD\n\nMembers must be able to freeze their membership.', 'utf8')
    prep.approve(project.id)
    expect(readFileSync(file, 'utf8')).toContain('freeze their membership')
    expect(prep.planningBlock(project.id)).toContain('freeze their membership')
  })
})
