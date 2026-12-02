import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * R21: the interface stays minimal. The dock carries only the workspaces, Settings
 * and the All pages control; any later page (Compliance, Media, and whatever comes
 * next) is reachable from the All pages grid and never as a dock item.
 *
 * This reads App.tsx because the rule is about where the links live, not about a
 * component's props.
 */
const source = readFileSync('src/renderer/src/App.tsx', 'utf8')

/** The `{ id: 'x', label: ... }` entries of the Dock items array. */
function dockIds(): string[] {
  const block = /<Dock label="Navigate" items=\{\[([\s\S]*?)\]\} \/>/.exec(source)?.[1] ?? ''
  return [...block.matchAll(/\{ id: '([a-z-]+)'/g)].map((m) => m[1])
}

/** The panel ids listed in the All pages grid (category → sub-group → pages). */
function pageIds(): string[] {
  const block = /const CATEGORIES[\s\S]*?(?=\nfunction Launcher)/.exec(source)?.[0] ?? ''
  return [...block.matchAll(/panel: '([a-z-]+)'/g)].map((m) => m[1])
}

describe('R21 the dock stays minimal', () => {
  it('carries only the workspaces, Settings and All pages', () => {
    expect(dockIds()).toEqual(['plan', 'code', 'home', 'office', 'apps', 'settings'])
  })

  it('puts every panel behind All pages, never in the dock', () => {
    const dock = new Set(dockIds())
    for (const panel of pageIds()) expect(dock.has(panel)).toBe(false)
  })

  it('keeps the panels added later in the grid: Compliance and Media', () => {
    expect(pageIds()).toEqual(expect.arrayContaining(['compliance', 'media', 'security', 'build']))
  })

  it('renders every page in the grid from one list, so a new page cannot be forgotten', () => {
    expect(source).toMatch(/g\.pages\.map\(\(p\) => <button key=\{p\.panel\}/)
  })
})
