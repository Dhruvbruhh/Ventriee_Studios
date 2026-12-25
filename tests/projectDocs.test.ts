import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SECTIONS } from '../src/main/orchestration/brief'
import { PROJECT_DOCS, projectDocFiles, projectDocsBlock, writeBuildGuide, writeProjectDocs } from '../src/main/orchestration/projectDocs'

const full = SECTIONS.map((s) => `## ${s}\n\n${s} details for the hotel site.`).join('\n\n')

describe('project docs', () => {
  it('writes all 12 docs for a full brief, with clarifications as client questions', () => {
    const files = projectDocFiles(full, [{ question: 'Which payment provider?', answer: 'Stripe' }])
    expect(Object.keys(files)).toEqual(PROJECT_DOCS.map((d) => d.file))
    expect(files['03-Sitemap.md']).toContain('Sitemap details')
    expect(files['08-Technical-Architecture.md']).toContain('## API Requirements')
    expect(files['12-Client-Questions.md']).toContain('Stripe')
  })

  it('skips small-change briefs', () => {
    expect(projectDocFiles('## Objective\n\nFix a typo in the README.')).toEqual({})
  })

  it('never overwrites a doc the owner already has', () => {
    const dir = mkdtempSync(join(tmpdir(), 'docs-'))
    mkdirSync(join(dir, 'docs'))
    writeFileSync(join(dir, 'docs', '01-Product-Vision.md'), 'mine')
    const written = writeProjectDocs(dir, full)
    expect(written).toHaveLength(11)
    expect(readFileSync(join(dir, 'docs', '01-Product-Vision.md'), 'utf8')).toBe('mine')
    expect(writeProjectDocs(dir, full)).toEqual([])
  })

  it('points agents at the docs, and shows the shared ones to a model that cannot open files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'docs-'))
    expect(projectDocsBlock(dir, true)).toBe('')
    writeProjectDocs(dir, full)
    expect(projectDocsBlock(dir, true)).toContain('- docs/07-Database-ERD.md: Database and ERD')
    const shown = projectDocsBlock(dir, false)
    expect(shown).toContain('Database Requirements details')
    expect(shown).not.toContain('UI/UX Direction details')
    // One prompt section: a heading inside it would be cut or dropped on its own.
    expect(shown.match(/^## /gm)).toHaveLength(1)
  })

  it('writes the build order and an AGENTS.md from the plan, and keeps an AGENTS.md that is there', () => {
    const dir = mkdtempSync(join(tmpdir(), 'docs-'))
    writeProjectDocs(dir, full)
    const steps = [{ key: 't1', title: 'Foundation', dependsOnKeys: [] }, { key: 't2', title: 'Pharmacy', dependsOnKeys: ['t1'] }]
    expect(writeBuildGuide(dir, 'Hospital', 'One platform', steps)).toEqual(['docs/13-Build-Order.md', 'AGENTS.md'])
    expect(readFileSync(join(dir, 'docs/13-Build-Order.md'), 'utf8')).toContain('2. Pharmacy\n   - After: Foundation')
    writeFileSync(join(dir, 'AGENTS.md'), 'mine')
    expect(writeBuildGuide(dir, 'Hospital', 'One platform', steps)).toEqual([])
    expect(readFileSync(join(dir, 'AGENTS.md'), 'utf8')).toBe('mine')
  })
})
