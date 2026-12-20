import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseManifest } from '../src/shared/agents'

describe('sales agent pack', () => {
  const parsed = parseManifest(JSON.parse(readFileSync('docs/agent-packs/sales.json', 'utf8')), { skills: [], mcpServers: [] })

  it('imports through the normal agent manifest check', () => {
    expect(parsed.departments.map((d) => d.id)).toEqual(['sales'])
    expect(parsed.templates.map((t) => t.role)).toEqual(['lead-researcher', 'website-auditor', 'proposal-writer', 'outreach-drafter'])
    expect(parsed.missing).toEqual([])
  })

  it('keeps every sales agent behind owner approval and draft-only', () => {
    for (const t of parsed.templates) {
      expect(t.requiresApproval).toBe(true)
      expect(t.writesCode).toBe(false)
      expect(t.instructions).toMatch(/never send/)
      expect(t.instructions).toMatch(/owner approves and sends/)
    }
  })
})
