import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StageStrip } from '../src/renderer/src/components/Workspace'

/**
 * R30: with autopilot on, the Chat page is chat plus one progress line. The planning
 * column (Environment, Development prompt, Assign) is not rendered there; it stays
 * reachable as the Build page in All pages, so no control is lost.
 */

const workspace = readFileSync('src/renderer/src/components/Workspace.tsx', 'utf8')
const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
const nav = readFileSync('src/renderer/src/components/AppNav.tsx', 'utf8')

const strip = (autopilot: boolean) =>
  renderToStaticMarkup(
    createElement(StageStrip, { stage: 3, autopilot, onGoOffice: () => {}, onGoReview: () => {} })
  )

describe('R30 the chat page under autopilot', () => {
  it('shows one progress line, not a six-step bar', () => {
    const html = strip(true)
    expect(html).toContain('Step 3 of 6: Enhance')
    expect(html).toContain('aria-label="Progress"')
    expect(html).not.toContain('class="stages"')
  })

  it('keeps the six steps when autopilot is off, because they are each a real stop', () => {
    const html = strip(false)
    expect(html).toContain('class="stages"')
    for (const step of ['Chat', 'Prompt', 'Enhance', 'Assign', 'Execute', 'Review']) expect(html).toContain(step)
    expect(html).not.toContain('Step 3 of 6')
  })

  it('renders the planning column only when autopilot is off', () => {
    expect(workspace).toMatch(/autopilot \? null : \(\s*<aside className="plan-side">/)
  })

  it('keeps that column reachable as its own page from the sidebar', () => {
    expect(nav).toMatch(/\{ panel: 'build', label: 'Build plan'/)
    expect(app).toContain("<BuildPage onClose={() => setPanel('none')} />")
  })
})
