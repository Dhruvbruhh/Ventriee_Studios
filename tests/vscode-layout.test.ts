import { describe, expect, it } from 'vitest'
import { ACTIVITY_BOTTOM_IDS, ACTIVITY_TOP_IDS, ACTIVITY_LABELS, SHORTCUTS, VIEW_LABEL, activityActive, closeTabTargets, nextEol, nextSpecialTab, reorderKeys, shouldReplacePreview, shortcutTableRows } from '../src/shared/vscode'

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

describe('tab context menu targets (V17)', () => {
  const dirty = (p: string) => p === 'dirty.ts'
  const keys = ['a.ts', 'dirty.ts', 'b.ts', 'c.ts']
  it('Close closes only the target tab', () => {
    expect(closeTabTargets(keys, 'b.ts', 'close', dirty)).toEqual(['b.ts'])
  })
  it('Close Others closes every tab except the target', () => {
    expect(closeTabTargets(keys, 'b.ts', 'close-others', dirty)).toEqual(['a.ts', 'dirty.ts', 'c.ts'])
  })
  it('Close to the Right closes only tabs after the target', () => {
    expect(closeTabTargets(keys, 'dirty.ts', 'close-right', dirty)).toEqual(['b.ts', 'c.ts'])
    expect(closeTabTargets(keys, 'c.ts', 'close-right', dirty)).toEqual([])
  })
  it('Close Saved closes only clean tabs', () => {
    expect(closeTabTargets(keys, 'a.ts', 'close-saved', dirty)).toEqual(['a.ts', 'b.ts', 'c.ts'])
  })
  it('is safe when the target is not open', () => {
    expect(closeTabTargets(keys, 'missing.ts', 'close', dirty)).toEqual([])
    expect(closeTabTargets(keys, 'missing.ts', 'close-right', dirty)).toEqual([])
  })
})

describe('special tabs: only the active one renders (V32)', () => {
  it('never leaves Settings and Keyboard Shortcuts open at once', () => {
    // Opening one while the other is open replaces it, so at most one is ever set.
    expect(nextSpecialTab('settings', 'open-keys')).toBe('keys')
    expect(nextSpecialTab('keys', 'open-settings')).toBe('settings')
    expect(nextSpecialTab(null, 'open-settings')).toBe('settings')
    expect(nextSpecialTab(null, 'open-keys')).toBe('keys')
  })
  it('toggles Settings open and closed', () => {
    expect(nextSpecialTab(null, 'toggle-settings')).toBe('settings')
    expect(nextSpecialTab('settings', 'toggle-settings')).toBeNull()
    expect(nextSpecialTab('keys', 'toggle-settings')).toBe('settings')
  })
  it('close clears any special tab', () => {
    expect(nextSpecialTab('settings', 'close')).toBeNull()
    expect(nextSpecialTab('keys', 'close')).toBeNull()
    expect(nextSpecialTab(null, 'close')).toBeNull()
  })
})

describe('keyboard shortcuts table matches the handler map (V33)', () => {
  const appCommands = [
    { label: 'File: Save' }, { label: 'File: Close editor' }, { label: 'View: Explorer' },
    { label: 'View: Source Control' }, { label: 'View: Extensions' }, { label: 'Search: Find in files' },
    { label: 'Agent: Ask about this code' },
  ]
  it('lists every canonical shortcut with its key, so none shows as missing', () => {
    const rows = shortcutTableRows(appCommands)
    for (const s of SHORTCUTS) {
      const row = rows.find((r) => r.id === `studio:${s.command}`)
      expect(row).toBeTruthy()
      expect(row!.keys).toBe(s.keys)
    }
  })
  it('never shows a key that the handler map does not define', () => {
    const defined = new Map(SHORTCUTS.map((s) => [`studio:${s.command}`, s.keys]))
    for (const row of shortcutTableRows(appCommands)) {
      if (row.keys) expect(defined.get(row.id)).toBe(row.keys)
    }
  })
  it('does not list the same app command twice as a shortcut row', () => {
    const rows = shortcutTableRows([...appCommands, { label: 'File: Save' }])
    expect(rows.filter((r) => r.label === 'File: Save')).toHaveLength(1)
  })
})

describe('shortcut map does not shadow Monaco built-in editor actions (V22)', () => {
  const keys = new Set(SHORTCUTS.map((s) => s.keys))
  // These are handled by Monaco itself; if our map claimed them the editor action would break.
  const monacoBuiltins = ['Ctrl+F', 'Ctrl+H', 'Ctrl+G', 'Ctrl+D', 'Ctrl+Shift+O', 'Shift+Alt+F', 'Shift+Alt+Down', 'Alt+Up', 'Alt+Down', 'Ctrl+/']
  it('leaves editor essentials owned by Monaco alone', () => {
    for (const k of monacoBuiltins) expect(keys.has(k)).toBe(false)
  })
})
