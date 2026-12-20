# Test report

## 2026-12-20

| Check | Result |
|---|---|
| `npm run typecheck` (before change) | Pass |
| `npx vitest run` (before change) | 113 files / 614 tests passed, 3 files skipped |
| `npx vitest run` (after change) | 114 files / 630 tests passed, 3 files skipped |
| `npm run typecheck` (after change) | Pass |
| New: `tests/failover.test.ts` | 15 cases: failure classification, finished-file carry, handoff prompt |
| New: `tests/routing-fallback.test.ts` "failover handoff" | Real HTTP server: provider one returns 402 `insufficient_quota`; its second model is skipped; provider two receives the handoff prompt and its file is written |

Skipped files are live or toolchain-gated (Groq live, skills live, real LSP/DAP/Java, remote SSH).

Not run this cycle: the Electron app UI. The change is in the main-process attempt loop and has no UI surface beyond event log text, so the scripted tests above are the relevant proof. Live providers were not called.
