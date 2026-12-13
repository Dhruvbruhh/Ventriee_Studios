import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * R30 visual pass over Compliance and Media: both now read severity colours from the
 * shared tokens in styles.css instead of carrying their own hex map, and Media's job
 * form is a real grid so the numeric fields stop squeezing on a narrow modal.
 *
 * These assert the source contract, not a screenshot. The live screenshot check is in
 * scripts/checks/r30-check.mjs and needs a signed-in Supabase session (owner-gated).
 */

const read = (path: string) => readFileSync(path, 'utf8')
const styles = read('src/renderer/src/styles.css')
const compliance = read('src/renderer/src/panels/CompliancePanel.tsx')
const security = read('src/renderer/src/panels/SecurityPanel.tsx')
const shell = read('src/renderer/src/shell.tsx')
const media = read('src/renderer/src/panels/MediaPanel.tsx')

describe('R30 Compliance and Media visual pass', () => {
  it('defines severity colour once, from tokens', () => {
    expect(styles).toContain('.sev-critical { color: var(--err); }')
    expect(styles).toContain('.sev-high { color: var(--warn); }')
    expect(styles).toContain('.sev-low { color: var(--muted); }')
  })

  it('has no second hex severity map to drift from it', () => {
    for (const panel of [compliance, media]) expect(panel).not.toMatch(/#b42318|#b0600f|STATE_COLOR/)
  })

  it('uses those classes in both panels', () => {
    // The severity chip, filter bar and card live once in shell.tsx; both panels render them.
    expect(shell).toContain('sev-${severity}')
    expect(shell).toContain('`on sev-${s}`')
    expect(compliance).toContain('<SeverityFilter')
    expect(security).toContain('<SeverityFilter')
    expect(compliance).toContain('<FindingCard')
    expect(security).toContain('<FindingCard')
  })

  it('keeps errors and notes on classes, not inline styles', () => {
    for (const panel of [compliance, media]) expect(panel).not.toContain("style={{ color: 'var(--err)'")
    expect(compliance).toContain('className="err-text text-sm section-note"')
  })

  it("puts the media job form on a wrapping grid so numeric fields keep their width", () => {
    expect(media).toContain('className="media-form"')
    expect(styles).toMatch(/\.media-form \{[^}]*grid-template-columns: repeat\(auto-fit, minmax\(150px, 1fr\)\)/)
    expect(styles).toMatch(/\.media-form \.field\.wide \{ grid-column: 1 \/ -1; \}/)
  })

  it('gives the Build page the same column styling as the sidebar it replaces', () => {
    expect(styles).toMatch(/\.build-page \{[^}]*flex-direction: column/)
  })
})
