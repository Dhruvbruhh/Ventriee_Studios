import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SECTIONS } from '../src/main/orchestration/brief'
import { PROJECT_DOCS, projectDocFiles, writeProjectDocs } from '../src/main/orchestration/projectDocs'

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
})
