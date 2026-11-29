STATUS: IN PROGRESS
# VS Code-style UI (branch vscode-ui)

## Checklist

- V1. Office page: removed the two left terminal panes (Terminal 1 / Terminal 2); the office floor takes that space. Removed now-dead code (CSS + unused import). — DONE
- V2. Terminal bug: device-attributes replies (`[?1;2c` and similar) no longer show as text after the prompt. Root-caused filter (`src/shared/terminalClean.ts`) + test. — DONE
- V3. Code page layout like VS Code: vertical activity bar, resizable side bar with caps titles, preview tabs + dirty-dot rules + middle-click close + split + breadcrumbs, bottom panel with Problems/Output/Debug Console/Terminal + maximise + multi-terminal, status bar with branch/sync/spaces/EOL/encoding/language/bell. — DONE
- V4. Shortcuts like VS Code: Ctrl+Shift+P, Ctrl+P, Ctrl+B, Ctrl+J, Ctrl+`, Ctrl+\, Ctrl+W, Ctrl+Tab, Ctrl+Shift+E/F/G/D/X, Ctrl+, (palette stand-in), F1. — DONE
- V5. Reused existing pieces (views, Monaco, terminal, git/github, debugger, tests); no new dependencies. — DONE
- V6. Tests: added `tests/vscode-layout.test.ts` (activity bar, preview rules, shortcut map); updated `tests/code-ui.test.ts` for the activity bar; terminal escape test added. — DONE
- V7. Short notes in docs/BUILD_PROGRESS.md. — DONE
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
