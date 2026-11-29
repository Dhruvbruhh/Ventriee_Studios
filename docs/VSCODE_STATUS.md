STATUS: IN PROGRESS
# VS Code-style UI (branch vscode-ui)

STATUS: COMPLETE

## Checklist

- V1. Office page: removed the two left terminal panes (Terminal 1 / Terminal 2); the office floor takes that space. Removed now-dead code (CSS + unused import). — DONE
- V2. Terminal bug: device-attributes replies (`[?1;2c` and similar) no longer show as text after the prompt. Root-caused filter (`src/shared/terminalClean.ts`) + test. — DONE
- V3. Code page layout like VS Code: vertical activity bar, resizable side bar with caps titles, preview tabs + dirty-dot rules + middle-click close + split + breadcrumbs, bottom panel with Problems/Output/Debug Console/Terminal + maximise + multi-terminal, status bar with branch/sync/spaces/EOL/encoding/language/bell. — DONE
- V4. Shortcuts like VS Code: Ctrl+Shift+P, Ctrl+P, Ctrl+B, Ctrl+J, Ctrl+`, Ctrl+\, Ctrl+W, Ctrl+Tab, Ctrl+Shift+E/F/G/D/X, Ctrl+, (palette stand-in), F1. — DONE
- V5. Reused existing pieces (views, Monaco, terminal, git/github, debugger, tests); no new dependencies. — DONE
- V6. Tests: added `tests/vscode-layout.test.ts` (activity bar, preview rules, shortcut map); updated `tests/code-ui.test.ts` for the activity bar; terminal escape test added. — DONE
- V7. Short notes in docs/BUILD_PROGRESS.md. — DONE
