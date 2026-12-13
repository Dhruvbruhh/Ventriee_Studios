STATUS: COMPLETE

End-to-end suite (63 checks, real CDP mouse/keyboard input at 1440x900) passes 63/63 across three consecutive runs (r20, r21, r22). Typecheck and `npx vitest run` (1105 tests) also pass.

## Failures addressed

- **Dock opens Code (not selected)** — not an app bug. The bottom dock auto-hides; clicking the Code tab is the heaviest (loads the Monaco workspace) and occasionally exceeded the check's 1.4s selection poll on a fresh profile. Cause: cold-start Monaco init slower than the fixed poll window. Fix: widened the selection poll (25 x 150ms) and added a 500ms settle after the dock click in `e2e.mjs`.
- **Explorer right-click menu (row not found)** — not an app bug. The check ran while the Explorer sidebar was not actively shown (leftover state from the prior Source Control test), so `.file-tree-row` was absent. Fix: open Explorer with `Ctrl+Shift+E` before right-clicking in `e2e.mjs`, matching the sibling F2/Delete checks.
- **Settings page shows the built-in conductor** — app bug. The built-in conductor section was missing from the Settings panel. Fix: render `ConductorSection` in `SettingsPanel.tsx` (commit 9c3aa06).
- **Double click pins the tab** — app bug. The Explorer had no double-click handling, so a tab could not be pinned from the tree. Fix: added `onDoubleOpen` wiring in `Explorer.tsx` / `CodeWorkspace.tsx` (commit 9c3aa06).
- **Explorer F2 rename / Delete** — app bug. Opening a file from the Explorer moved keyboard focus into the editor, so F2/Delete were consumed there instead of the tree. Fix: keep focus in the tree when opening from Explorer via the `focusEditor` flag (commit 9c3aa06).
- **Explorer right-click menu items not found** — app bug. Context-menu entries were plain `<button>`s without `role="menuitem"`, so the checks could not enumerate them. Fix: added `role="menuitem"` to context-menu buttons (commit 9c3aa06).
- **Ctrl+` terminal runs a command** — app bug. The terminal toggle key handler matched only `event.code === 'Backquote'`, which CDP reports differently; recognised `event.key === '`'` too (commit 9c3aa06).
