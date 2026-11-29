# VS Code-style UI (branch vscode-ui)

STATUS: IN PROGRESS

## Checklist

- V1. Office page: remove the two left terminal panes (Terminal 1 / Terminal 2); the office floor takes that space. Remove now-dead code. — DONE
- V2. Terminal bug: no device-attributes reply (`[?1;2c` and similar) shows as text after the prompt. Root-caused filter + test. — IN PROGRESS
- V3. Code page layout like VS Code: vertical activity bar, resizable side bar with caps titles, preview tabs + dirty-dot rules, bottom panel with Output/Debug Console/Terminal + maximise + multi-terminal, status bar with branch/sync/spaces/EOL/encoding/language/bell. — IN PROGRESS
- V4. Shortcuts like VS Code: Ctrl+Shift+P, Ctrl+P, Ctrl+B, Ctrl+J, Ctrl+`, Ctrl+\, Ctrl+W, Ctrl+Tab, Ctrl+Shift+E/F/G/D/X, Ctrl+, F1. — IN PROGRESS
- V5. Reuse existing pieces (SIDE_TABS, Monaco, terminal, git/github, debugger, tests); no new dependencies. — DONE
- V6. Tests: update ones asserting the old layout; add tests for activity bar, preview tab rules, shortcut map. — IN PROGRESS
- V7. Short notes in docs/BUILD_PROGRESS.md. — PENDING
