import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * R21: the interface stays minimal. The sidebar pins only the four workspaces at the
 * top and Settings at the foot; every other page (Compliance, Media, and whatever comes
 * next) is listed once in CATEGORIES, which the sidebar and the Ctrl+K palette both read.
 *
 * This reads AppNav.tsx because the rule is about where the links live, not about a
 * component's props.
 */
const source = readFileSync('src/renderer/src/components/AppNav.tsx', 'utf8')

/** The workspace ids pinned at the top of the sidebar. */
function workspaceIds(): string[] {
  const block = /export const WORKSPACES[\s\S]*?\n\]/.exec(source)?.[0] ?? ''
  return [...block.matchAll(/\{ id: '([a-z-]+)'/g)].map((m) => m[1])
}

/** The panel ids listed in CATEGORIES (category → sub-group → pages). */
function pageIds(): string[] {
  const block = /export const CATEGORIES[\s\S]*?(?=\nexport const WORKSPACES)/.exec(source)?.[0] ?? ''
  return [...block.matchAll(/panel: '([a-z-]+)'/g)].map((m) => m[1])
}

describe('R21 the navigation stays minimal', () => {
  it('pins only the four workspaces', () => {
    expect(workspaceIds()).toEqual(['plan', 'code', 'home', 'office'])
  })

  it('lists every page once, never as a pinned workspace', () => {
    const pinned = new Set(workspaceIds())
    const pages = pageIds()
    for (const panel of pages) expect(pinned.has(panel)).toBe(false)
    expect(new Set(pages).size).toBe(pages.length)
  })

  it('keeps the panels added later in the list: Compliance and Media', () => {
    expect(pageIds()).toEqual(expect.arrayContaining(['compliance', 'media', 'security', 'build']))
  })

  it('renders the sidebar and the palette from the one list, so a new page cannot be forgotten', () => {
    expect(source).toMatch(/CATEGORIES\.filter\(\(c\) => !c\.foot\)\.map/)
    expect(source).toMatch(/CATEGORIES\.filter\(\(c\) => c\.foot\)\.flatMap\(\(c\) => c\.pages\)\.map\(row\)/)
    expect(source).toMatch(/CATEGORIES\.flatMap\(\(c\) => c\.pages\.map/)
  })

  it('lists every page the app can open', () => {
    const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
    const block = /const pages: Record[\s\S]*?\n  \}/.exec(app)![0]
    expect([...block.matchAll(/^    (\w+): </gm)].map((m) => m[1]).sort()).toEqual(pageIds().sort())
  })

  it('names a page the same in the menu and in its own header', () => {
    const files: Record<string, string> = { build: 'BuildPage', runs: 'RunsPanel', media: 'MediaPanel', security: 'SecurityPanel', compliance: 'CompliancePanel', agents: 'AgentsPanel', skills: 'SkillsPanel', memory: 'MemoryPanel', resources: 'ResourcesPanel', workflows: 'WorkflowsPanel', automations: 'SkillsPanel', browser: 'BrowserPanel', remote: 'RemotePanel', clients: 'ClientsPanel', analytics: 'AnalyticsPanel', marketplace: 'MarketplacePanel', help: 'HelpPanel', settings: 'SettingsPanel' }
    for (const [panel, label] of [...source.matchAll(/panel: '(\w+)', label: '([^']+)'/g)].map((m) => [m[1], m[2]])) {
      // Project details is headed by the project's own name.
      if (panel !== 'project') expect(readFileSync(`src/renderer/src/panels/${files[panel]}.tsx`, 'utf8'), panel).toContain(`title="${label}"`)
    }
  })
})
