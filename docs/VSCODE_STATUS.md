STATUS: COMPLETE
# VS Code-style UI (branch vscode-ui)

## Checklist

- V1. Office page: removed the two left terminal panes (Terminal 1 / Terminal 2); the office floor takes that space. Removed now-dead code (CSS + unused import). — DONE
- V2. Terminal bug: device-attributes replies (`[?1;2c` and similar) no longer show as text after the prompt. Root-caused filter (`src/shared/terminalClean.ts`) + test. — DONE
- V3. Code page layout like VS Code: vertical activity bar, resizable side bar with caps titles, preview tabs + dirty-dot rules + middle-click close + split + breadcrumbs, bottom panel with Problems/Output/Debug Console/Terminal + maximise + multi-terminal, status bar with branch/sync/spaces/EOL/encoding/language/bell. — DONE
- V4. Shortcuts like VS Code: Ctrl+Shift+P, Ctrl+P, Ctrl+B, Ctrl+J, Ctrl+`, Ctrl+\, Ctrl+W, Ctrl+Tab, Ctrl+Shift+E/F/G/D/X, Ctrl+, (palette stand-in), F1. — DONE
- V5. Reused existing pieces (views, Monaco, terminal, git/github, debugger, tests); no new dependencies. — DONE
- V6. Tests: added `tests/vscode-layout.test.ts` (activity bar, preview rules, shortcut map); updated `tests/code-ui.test.ts` for the activity bar; terminal escape test added. — DONE
- V7. Short notes in docs/BUILD_PROGRESS.md. — DONE
- V8. Terminal bug: the panel terminal no longer drops the shell's first prompt. Root cause was a spawn race — the shell's opening output arrives before the `termOpen` IPC reply resolves and `slot.id` is set, so it was discarded; it is now buffered by pty id and replayed after the slot is claimed. DA replies are now filtered in the input path too (so they are never sent to the shell to be echoed). Tests added in `tests/terminal.test.ts`. — DONE
- V9. Activity bar highlight: exactly one item is active and it matches the shown view (`activityActive` helper). Fixed the two-highlight bug (Run and Debug + GitHub both lit). Test added. — DONE
- V10. Explorer like VS Code: pill buttons removed; small icon actions in the section header that appear on hover (New File, New Folder, Refresh, Collapse All); project name as a collapsible section header in caps; tree with indent guides and file icons; rename with F2; delete with Delete key (confirm); right-click context menu (New File, New Folder, Rename, Delete, Copy Path, Reveal in System Explorer, Open in Integrated Terminal). — DONE
- V11. Editor tabs: open file single click = preview (italic), double click or edit = pinned; dirty dot; Ctrl+W close; Ctrl+Tab; middle-click close; drag to reorder; right-click tab menu (Close, Close Others, Close to the Right, Close Saved, Copy Path); breadcrumbs show the folder > file path for the open file. — DONE
- V12. Panel: remembers the last tab; Ctrl+J toggles back to it, Ctrl+` opens Terminal; Problems lists real Monaco diagnostics with click-to-go; Output shows the run/agent output; panel resizes by dragging its top edge. — DONE
- V13. Status bar: git branch opens Source Control; Ln/Col, Spaces, encoding, EOL (CRLF/LF clickable to switch), and a language-mode picker; the bell opens Problems; the "TS: N files" count shows only for a project with TypeScript/JavaScript sources. — DONE
- V14. Side bar views with collapsible sections: Explorer shows OPEN EDITORS + FOLDER; Source Control shows STAGED CHANGES + CHANGES. — DONE

## Notes and caveats
- All V8-V14 items are implemented and typechecked (web + node tsconfigs); the relevant vitest files (terminal, vscode-layout, code-ui, resize) are green.
- Not clicked through in the running app. "Open in Integrated Terminal" reuses the Run panel: it opens a fresh shell that types `cd "<folder>"`.
- The Explorer's "Reveal in System Explorer" and the tab "Copy Path" use the existing `revealFile` IPC and the clipboard.
