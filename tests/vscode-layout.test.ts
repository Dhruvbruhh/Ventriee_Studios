import { describe, expect, it } from 'vitest'
import { ACTIVITY_BOTTOM_IDS, ACTIVITY_TOP_IDS, ACTIVITY_LABELS, SHORTCUTS, VIEW_LABEL, activityActive, nextEol, reorderKeys, shouldReplacePreview } from '../src/shared/vscode'

describe('activity bar', () => {
  it('lists views in VS Code top order, with the extras after the core six', () => {
    expect([...ACTIVITY_TOP_IDS].slice(0, 6)).toEqual(['files', 'search', 'git', 'debug', 'extensions', 'tests'])
    expect([...ACTIVITY_TOP_IDS].slice(6)).toEqual(['graph', 'agents', 'outline', 'history', 'github'])
    expect([...ACTIVITY_BOTTOM_IDS]).toEqual(['accounts', 'manage'])
  })
  it('labels every activity item', () => {
    for (const id of [...ACTIVITY_TOP_IDS, ...ACTIVITY_BOTTOM_IDS]) expect(ACTIVITY_LABELS[id]).toBeTruthy()
    expect(ACTIVITY_LABELS.debug).toBe('Run and Debug')
    expect(ACTIVITY_LABELS.manage).toBe('Manage')
  })
  it('gives every view a caps title', () => {
    expect(VIEW_LABEL.files).toBe('EXPLORER')
    for (const id of ACTIVITY_TOP_IDS) if (id !== 'debug') expect(VIEW_LABEL[id]).toBe(VIEW_LABEL[id].toUpperCase())
  })
  it('highlights exactly one activity item, matching the shown view', () => {
    // Sidebar on GitHub while the panel is still on Debug: only GitHub is active.
    for (const id of ACTIVITY_TOP_IDS) expect(activityActive(id, 'github', 'debug')).toBe(id === 'github')
    // No sidebar, panel on Debug: only Run and Debug is active.
    for (const id of ACTIVITY_TOP_IDS) expect(activityActive(id, null, 'debug')).toBe(id === 'debug')
    // Sidebar on files, panel elsewhere: only Explorer.
    for (const id of ACTIVITY_TOP_IDS) expect(activityActive(id, 'files', 'problems')).toBe(id === 'files')
    // Bottom items never highlight.
    for (const id of ACTIVITY_BOTTOM_IDS) expect(activityActive(id, null, 'debug')).toBe(false)
  })
})

describe('shortcut map', () => {
  it('covers the VS Code keybindings the workspace promises', () => {
    const keys = new Set(SHORTCUTS.map((s) => s.keys))
    for (const expected of ['Ctrl+Shift+P', 'Ctrl+P', 'Ctrl+B', 'Ctrl+J', 'Ctrl+`', 'Ctrl+\\', 'Ctrl+W', 'Ctrl+Tab', 'Ctrl+Shift+E', 'Ctrl+Shift+F', 'Ctrl+Shift+G', 'Ctrl+Shift+D', 'Ctrl+Shift+X', 'Ctrl+,', 'F1', 'Ctrl+S']) expect(keys.has(expected)).toBe(true)
  })
})

describe('preview tab rule', () => {
  it('replaces a clean preview when opening another file', () => {
    expect(shouldReplacePreview('a.ts', 'b.ts', false)).toBe(true)
  })
  it('keeps the same preview when reopening it', () => {
    expect(shouldReplacePreview('a.ts', 'a.ts', false)).toBe(false)
  })
  it('never replaces an edited preview', () => {
    expect(shouldReplacePreview('a.ts', 'b.ts', true)).toBe(false)
  })
  it('does nothing when there is no preview', () => {
    expect(shouldReplacePreview(null, 'b.ts', false)).toBe(false)
  })
})

describe('status bar EOL toggle', () => {
  it('flips CRLF to LF and back', () => {
    expect(nextEol('CRLF')).toBe('LF')
    expect(nextEol('LF')).toBe('CRLF')
  })
})

describe('tab reorder (V11)', () => {
  it('moves a dragged tab onto the target position', () => {
    expect(reorderKeys(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a'])
    expect(reorderKeys(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b'])
  })
  it('does nothing when dragging a tab onto itself or an unknown tab', () => {
    expect(reorderKeys(['a', 'b'], 'a', 'a')).toEqual(['a', 'b'])
    expect(reorderKeys(['a', 'b'], 'x', 'b')).toEqual(['a', 'b'])
  })
})
