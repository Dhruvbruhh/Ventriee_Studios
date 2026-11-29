/**
 * VS Code-style code workspace data: activity-bar order, view titles, the keyboard
 * shortcut map and the preview-tab rule. Kept pure so tests can pin them without
 * mounting the component.
 */

/** Top group of the activity bar, VS Code order: views first, extras after. */
export const ACTIVITY_TOP_IDS = ['files', 'search', 'git', 'debug', 'extensions', 'tests', 'graph', 'agents', 'outline', 'history', 'github'] as const
/** Bottom group of the activity bar. */
export const ACTIVITY_BOTTOM_IDS = ['accounts', 'manage'] as const
export const ACTIVITY_LABELS: Record<string, string> = {
  files: 'Explorer', search: 'Search', git: 'Source Control', debug: 'Run and Debug', extensions: 'Extensions', tests: 'Testing',
  graph: 'Knowledge graph', agents: 'Agent changes', outline: 'Outline', history: 'Local history', github: 'GitHub', accounts: 'Accounts', manage: 'Manage',
}
/** Caps view title shown at the head of the sidebar when its view is open. */
export const VIEW_LABEL: Record<string, string> = {
  files: 'EXPLORER', search: 'SEARCH', git: 'SOURCE CONTROL', extensions: 'EXTENSIONS', tests: 'TESTS',
  graph: 'GRAPH', agents: 'AGENT CHANGES', outline: 'OUTLINE', history: 'LOCAL HISTORY', github: 'GITHUB',
}

/** The default keyboard shortcuts, VS Code style. `command` is a stable id, not UI text.
 *  This is the single source of truth for what key each command has: the key handler in
 *  CodeWorkspace implements every entry, and the Keyboard Shortcuts table (V33) is built
 *  from this same list so a key can never show "–" while still working. */
export const SHORTCUTS = [
  { command: 'save', keys: 'Ctrl+S', description: 'save' },
  { command: 'saveAll', keys: 'Ctrl+Shift+S', description: 'save all' },
  { command: 'palette', keys: 'Ctrl+Shift+P', description: 'command palette' },
  { command: 'quickOpen', keys: 'Ctrl+P', description: 'go to file' },
  { command: 'toggleSidebar', keys: 'Ctrl+B', description: 'toggle primary side bar' },
  { command: 'togglePanel', keys: 'Ctrl+J', description: 'toggle panel' },
  { command: 'terminal', keys: 'Ctrl+`', description: 'toggle terminal' },
  { command: 'split', keys: 'Ctrl+\\', description: 'split editor' },
  { command: 'closeTab', keys: 'Ctrl+W', description: 'close editor' },
  { command: 'switchTabs', keys: 'Ctrl+Tab', description: 'switch editors' },
  { command: 'explorer', keys: 'Ctrl+Shift+E', description: 'show explorer' },
  { command: 'search', keys: 'Ctrl+Shift+F', description: 'show search' },
  { command: 'sourceControl', keys: 'Ctrl+Shift+G', description: 'show source control' },
  { command: 'debug', keys: 'Ctrl+Shift+D', description: 'show debug' },
  { command: 'extensions', keys: 'Ctrl+Shift+X', description: 'show extensions' },
  { command: 'settings', keys: 'Ctrl+,', description: 'settings' },
  { command: 'symbols', keys: 'Ctrl+T', description: 'go to symbol in workspace' },
  { command: 'keyboardShortcuts', keys: 'Ctrl+K Ctrl+S', description: 'keyboard shortcuts' },
  { command: 'paletteF1', keys: 'F1', description: 'command palette' },
] as const

/** Display labels for the keyboard-shortcuts table, matching the command palette's labels so
 *  a shortcut row and its app command are not listed twice. */
export const SHORTCUT_LABELS: Record<string, string> = {
  save: 'File: Save', saveAll: 'File: Save all',
  palette: 'View: Command Palette', paletteF1: 'View: Command Palette',
  quickOpen: 'Go to file',
  toggleSidebar: 'View: Toggle Primary Side Bar', togglePanel: 'View: Toggle Panel',
  terminal: 'View: Toggle terminal', split: 'View: Split editor right',
  closeTab: 'File: Close editor', switchTabs: 'View: Switch editors',
  explorer: 'View: Explorer', search: 'Search: Find in files',
  sourceControl: 'View: Source Control', debug: 'Debug: Start debugging this file',
  extensions: 'View: Extensions', settings: 'Preferences: Settings',
  symbols: 'Go to symbol in workspace', keyboardShortcuts: 'Preferences: Keyboard shortcuts',
}

/** The single editor-area special-tab state (V32): Settings, Keyboard Shortcuts, or none.
 *  Every transition funnels through here so the two can never both be open at once. */
export const nextSpecialTab = (
  current: 'settings' | 'keys' | null,
  action: 'open-settings' | 'open-keys' | 'toggle-settings' | 'close',
): 'settings' | 'keys' | null => {
  switch (action) {
    case 'open-settings': return 'settings'
    case 'open-keys': return 'keys'
    case 'toggle-settings': return current === 'settings' ? null : 'settings'
    case 'close': return null
  }
}

/** Rows for the Keyboard Shortcuts table: every entry from the canonical map (the same list the
 *  key handler implements), then the remaining app commands that are not already a shortcut. */
export const shortcutTableRows = (commands: Array<{ label: string; keys?: string }>): Array<{ id: string; label: string; keys?: string }> => {
  const labels = new Set(Object.values(SHORTCUT_LABELS))
  return [
    ...SHORTCUTS.map((s) => ({ id: `studio:${s.command}`, label: SHORTCUT_LABELS[s.command] ?? s.description, keys: s.keys })),
    ...commands.filter((c) => !labels.has(c.label)).map((c) => ({ id: `studio:${c.label}`, label: c.label, keys: c.keys })),
  ]
}

/** VS Code preview-tab rule: a single click on a file opens it as a preview; opening
 *  another file replaces a clean preview; a dirty (edited) or pinned preview is kept. */
export const shouldReplacePreview = (current: string | null, opening: string, dirty: boolean) => Boolean(current) && current !== opening && !dirty

/**
 * Whether an activity-bar item is the active view. Exactly one item is highlighted
 * at a time: the sidebar view when one is open, otherwise the Debug item when the
 * panel is on Debug. Accounts/Manage (and the extras) never highlight while a
 * sidebar view owns the screen.
 */
export const activityActive = (id: string, sidebar: string | null, panel: string | null): boolean =>
  id === 'debug' ? panel === 'debug' && !sidebar : sidebar === id

/** Flips a line-terminator label, so the status bar's EOL item can act as a toggle. */
export const nextEol = (eol: 'CRLF' | 'LF'): 'CRLF' | 'LF' => (eol === 'CRLF' ? 'LF' : 'CRLF')

/** Reorder open tab keys by dragging one onto another (VS Code tab drag). Returns a new array. */
export const reorderKeys = <T>(keys: T[], from: T, to: T): T[] => {
  const i = keys.indexOf(from); const j = keys.indexOf(to)
  if (i < 0 || j < 0 || i === j) return keys
  const next = [...keys]
  next.splice(i, 1); next.splice(j, 0, from)
  return next
}

/** Which open tabs a tab context-menu action closes (VS Code behaviour). `isDirty` says whether a tab has unsaved edits. */
export const closeTabTargets = (keys: string[], target: string, action: 'close' | 'close-others' | 'close-right' | 'close-saved', isDirty: (path: string) => boolean): string[] => {
  const at = keys.indexOf(target)
  switch (action) {
    case 'close': return at < 0 ? [] : [target]
    case 'close-others': return keys.filter((k) => k !== target)
    case 'close-right': return at < 0 ? [] : keys.slice(at + 1)
    case 'close-saved': return keys.filter((k) => !isDirty(k))
  }
}
