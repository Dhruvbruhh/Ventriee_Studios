STATUS: COMPLETE
# VS Code-style UI (branch vscode-ui)

## Checklist

- V1. Office page: removed the two left terminal panes (Terminal 1 / Terminal 2); the office floor takes that space. Removed now-dead code (CSS + unused import). — DONE
- V2. Terminal bug: device-attributes replies (`[?1;2c` and similar) no longer show as text after the prompt. Root-caused filter (`src/shared/terminalClean.ts`) + test. — DONE
- V3. Code page layout like VS Code: vertical activity bar, resizable side bar with caps titles, preview tabs + dirty-dot rules + middle-click close + split + breadcrumbs, bottom panel with Problems/Output/Debug Console/Terminal + maximise + multi-terminal, status bar with branch/sync/spaces/EOL/encoding/language/bell. — DONE
- V4. Shortcuts like VS Code: Ctrl+Shift+P, Ctrl+P, Ctrl+B, Ctrl+J, Ctrl+`, Ctrl+\, Ctrl+W, Ctrl+Tab, Ctrl+Shift+E/F/G/D/X, Ctrl+, (palette stand-in), F1. — DONE
- V5. Reused existing pieces (views, Monaco, terminal, git/github, debugger, tests); no new dependencies. — DONE
- V6. Tests: added `tests/vscode-layout.test.ts` (activity bar, preview rules, shortcut map); updated `tests/code-ui.test.ts` for the activity bar; terminal escape test added. — DONE
- V7. Short notes in docs/archive/BUILD_PROGRESS.md. — DONE
- V8. Terminal prompt bug: the panel terminal no longer drops the shell's first prompt. Root cause was the renderer not claiming the pty id before the prompt burst arrived, so the first chunk was dropped; a `pending` buffer replays it after `termOpen` resolves, and device-attributes replies (`[?1;2c`) are filtered in the input path so the shell never echoes them as text. Tests: normal prompt passes through unchanged; a DA reply before the prompt is stripped. — DONE
- V9. Activity bar highlight: exactly one item active, matching the shown view (`activityActive` guards the Debug item with `&& !sidebar`). Tests cover sidebar-on-GitHub + panel-on-Debug. — DONE
- V10. Explorer: no pill buttons; hover icon actions (New File, New Folder, Collapse All, Refresh) in the section header; project name as a caps section header; tree with indent guides and file icons; rename with F2 and delete with Delete (confirm); right-click context menu (New File, New Folder, Rename, Delete, Copy Path, Reveal in System Explorer, Open in Integrated Terminal). — DONE
- V11. Editor tabs: single click opens a preview (italic), double click or edit pins it; dirty dot; Ctrl+W close; Ctrl+Tab; middle-click close; drag to reorder; right-click tab menu (Close, Close Others, Close to the Right, Close Saved, Copy Path); breadcrumbs show the folder > file path. Tests pin the reorder rule (`reorderKeys`) and the preview-replacement rule. — DONE
- V12. Panel: remembers its last tab (Ctrl+J reopens it), Ctrl+` always opens Terminal; Problems lists real Monaco markers with click-to-go; Output shows run/agent output; panel resizes by dragging its top edge. — DONE
- V13. Status bar: git branch shown when a repo, click opens Source Control; Ln/Col, Spaces, encoding; EOL (CRLF/LF) clickable to switch; language mode opens a picker; bell opens a notifications dropdown; the "TS: N files, N packages" count shows only for TypeScript projects. Test pins the EOL flip. — DONE
- V14. Side bar views with collapsible sections: Explorer has OPEN EDITORS / FOLDER (project) / collapsible headers; Source Control groups STAGED CHANGES and CHANGES. — DONE
- V15. Explorer FOLDER section actions (New File, New Folder, Collapse All, Refresh) now sit inline at the right end of the section header line, visible on hover/focus only. — DONE
- V16. Editor tab strip has VS Code proportions: ~35px tall, text vertically centred, active tab with a top accent line, editor title action icons vertically centred on the same row. — DONE
- V17. Preview rules verified (single click replaces a clean preview, double click / edit pins) and the tab context menu (Close, Close Others, Close to the Right, Close Saved, Copy Path) now uses role="menu"/role="menuitem" and shared `closeTabTargets` logic; tests pin every menu action. — DONE
- V18. Explorer tree rows: file-type icons, 22px row height, hover and selected backgrounds (the open file highlights). — DONE
- V19. Search view (Ctrl+Shift+F): match case / whole word / regex toggles, include / exclude globs, results grouped by file with match counts, click to open at the line, Replace and Replace All (in open tabs). — DONE
- V20. Source Control view (Ctrl+Shift+G): STAGED CHANGES and CHANGES sections with per-file stage / unstage / discard icons on hover, a commit message box (Ctrl+Enter commits), click a file to open a side-by-side Monaco diff, and a branch picker in the view (switch / create branch) reachable from the status bar branch item. — DONE
- V21. Settings editor (Ctrl+,): a searchable settings page in the editor area listing editor font size, tab size, word wrap, minimap, theme, auto save (off / afterDelay) and format on save, with a "Modified" marker; changes apply live through the existing settings store. — DONE
- V22. Editor essentials stay Monaco-owned (Ctrl+F/H/G/D, Ctrl+Shift+O, Shift+Alt+F, Alt+Up/Down, Shift+Alt+Down, Ctrl+/, Alt+Click): a test pins that our shortcut map never claims these so the built-in actions keep working. — DONE
- V23. Auto save (off / afterDelay) and format on save settings are honoured by the editor; dirty state survives switching tabs. — DONE
- V24. Keyboard Shortcuts page (Ctrl+K Ctrl+S): a searchable table of every command and its keybinding, with recording, reset and VS Code import; Ctrl+K then Ctrl+S opens it. — DONE
- V25. Notifications: the bell opens a notifications list; toasts appear bottom-right like VS Code. — DONE
- V26. Welcome page when no file is open: Start actions (New File, Open Folder via a created empty project, Clone Git Repository) plus recent projects and shortcut hints. — DONE
- V27. Settings and Keyboard Shortcuts open as editor-area tabs (opaque, Welcome hidden, shown in the tab strip, close with Ctrl+W) instead of overlays on the Welcome page. — DONE
- V28. Search like VS Code: Aa/ab/.* toggle icon buttons inside the search input, chevron toggles Replace with Replace All (project-wide replace across all matching files with a count confirm), include/exclude globs under a "…" toggle, debounced 300 ms as-you-type search. `FileService.replaceAll` + tests. — DONE
- V29. Source Control: commit box at top (Ctrl+Enter), then STAGED/CHANGES lists; Fetch/Pull/Push/Set Remote/Create Branch in a "…" title-bar menu; status-bar branch item opens a quick pick to switch/create a branch. — DONE
- V30. Welcome Recent shows name with path after a space in a dimmer smaller style, max 5. — DONE
- V31. Sidebar views keep consistent padding (Search view aligned with Explorer). — DONE
- V32. BUG: only the active special tab renders — Settings and Keyboard Shortcuts are now one `specialTab` state (a single union, never two booleans), so they can never render on top of each other, and activating a file editor replaces any open special tab. All transitions funnel through `nextSpecialTab` (shared); tests pin the mutual-exclusion and toggle/close rules. — DONE
- V33. Keyboard Shortcuts table is built from the SAME canonical `SHORTCUTS` map the key handler implements (single source of truth) via `shortcutTableRows`, so a working key can never show "–". Missing keys added (Explorer, Source Control, Extensions, Close editor, Keyboard Shortcuts, Toggle Panel, Command Palette). Tests: every handler-map key appears in the table; no key not in the map is shown; no duplicate command rows. — DONE
- V34. Breadcrumb row shows the tab name ("Settings" / "Keyboard Shortcuts") when a special tab is active, instead of "Open a file to begin". — DONE
