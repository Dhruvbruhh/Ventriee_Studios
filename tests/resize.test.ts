import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readdirSync, readFileSync } from 'node:fs'
import { normaliseScale, stepScale } from '../src/shared/accent'
import { describe, expect, it } from 'vitest'
import { clampSize, PanelEdge, ResizeHandle, sizeVar } from '../src/renderer/src/components/Resize'

describe('resize helpers', () => {
  it('clamps and rounds sizes', () => {
    expect(clampSize(300, 180, 520)).toBe(300)
    expect(clampSize(10, 180, 520)).toBe(180)
    expect(clampSize(9999, 180, 520)).toBe(520)
    expect(clampSize(260.6, 180, 520)).toBe(261)
  })
  it('maps a size to a CSS custom property, or nothing when null', () => {
    expect(sizeVar('--shell-side-w', null)).toEqual({})
    expect(sizeVar('--shell-side-w', '260px')).toEqual({ '--shell-side-w': '260px' })
  })
  it('puts a panel edge on the side it belongs to, and gives every edge a default size', () => {
    const edge = (side: 'left' | 'right' | 'top') => renderToStaticMarkup(createElement(PanelEdge, { id: 't', panel: '.t', cssVar: '--page-nav-w', label: 'Resize', min: 1, max: 9, edge: side }))
    expect(edge('right')).toContain('style="left:calc(var(--page-nav-w) - 4px)"')
    expect(edge('left')).toContain('style="right:calc(var(--page-nav-w) - 4px)"')
    expect(edge('top')).toContain('aria-orientation="horizontal"')
    const css = readFileSync('src/renderer/src/styles.css', 'utf8')
    const files = readdirSync('src/renderer/src', { recursive: true }).map(String).filter((f) => f.endsWith('.tsx'))
    const used = files.flatMap((f) => [...readFileSync(`src/renderer/src/${f}`, 'utf8').matchAll(/cssVar="(--[\w-]+)"/g)].map((m) => m[1]))
    expect(used.length).toBeGreaterThan(8)
    for (const name of used) expect(css, name).toMatch(new RegExp(`${name}: \\d`))
  })
  it('steps the app size and never leaves the offered range', () => {
    expect(normaliseScale(undefined)).toBe(1)
    expect(normaliseScale(99)).toBe(1.5)
    expect(stepScale(1, 1)).toBe(1.1)
    expect(stepScale(1.5, 1)).toBe(1.5)
    expect(stepScale(0.8, -1)).toBe(0.8)
  })
  it('renders an accessible separator handle', () => {
    const html = renderToStaticMarkup(createElement(ResizeHandle, {
      axis: 'x', label: 'Resize the sidebar', size: null, dragging: false,
      onPointerDown: () => {}, onNudge: () => {}, onReset: () => {}
    }))
    expect(html).toContain('role="separator"')
    expect(html).toContain('aria-orientation="vertical"')
    expect(html).toContain('aria-label="Resize the sidebar"')
  })
})
