# Test report

## 2026-12-21, live end-to-end builds

`scripts/checks/website-live.mjs` (real app, local stand-in sign-in, free models only, one owner brief for a hotel site):

| Run | Result |
|---|---|
| 1 (before fixes) | 6/6 tasks done in 44 min, project build passed, 0 security findings, no console errors. Accessibility skipped (preview still starting), compliance: no privacy policy (medium). Checked by hand in a browser: booking total correct (3 x 8500 = 25500), reversed dates refused, no sideways scroll at 375 px. One generated-site bug: "Breakfast included." shown twice in the summary. |
| 2 (after fixes) | 6/6 tasks done in 58 min, 0 security findings, no console errors. `privacy.html` delivered, compliance medium findings 0. Accessibility audit ran: 0 findings over 28 elements. |

Not proved live: run 2 produced a static site whose preview was ready at once, so the new wait for a starting preview is covered by `tests/preview-ready.test.ts` only. Compliance listed a low "no retention period" item although the page says messages are not kept after the stay; fixed the same day (plain-language retention wording), and a re-scan of that site no longer flags it.

Unit suite: 194 files / 1317 tests pass, typecheck clean. The three recommended skills installed for real into a throwaway folder.

## 2026-12-21, on origin/master

| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npx vitest run` | 192 files / 1313 tests passed, 3 files skipped (`diffrows` passes in a real git checkout) |
| `electron-vite build` | Pass |
| Signed-in app on a throwaway profile | Owner signed in. Dashboard, Office and Settings render. |
| Import leads, live | Sample `docs/sales/leads.md` in a throwaway project: 2 prospects added with notes; a second click adds none |
| Edition line, live | Settings > Account shows "Basic edition" for the personal workspace; `cloud:entitlements` returned basic, no role |

Seen: two `auth:status` connect timeouts to Supabase in the main log (network, not a code error). Not verified: Agency edition (needs an org account), the two-account RLS pass.

## 2026-12-21

| Check | Result |
|---|---|
| New tests | `sales-leads` (table parsing, markdown links, extra columns to notes, dedupe against the board and inside the file) |
| `npm run typecheck` (committed tree only) | Pass |
| `npx vitest run` (committed tree only, outside git) | 119 files / 632 tests passed; `diffrows` fails only because the scratch copy is not a git repo |

Not verified at the time: the Import leads button in the running app. Verified 2026-12-21 (see above).

## 2026-12-20, third cycle

| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npx vitest run` | 123 files / 655 tests passed, 3 files skipped |
| `npm run build` | Pass |
| App boot on a throwaway profile | Boots, no console errors |
| New tests | `agent-browser` (block parsing, origin pinning, refusal, run digest), `agent-browser-orchestrator` (real HTTP model, failing check sends the task back with the step result), `sales-pack`, known-issues case in `memory-decisions` |

Not verified: the agent browser check against a real Electron browser window with a live model (tests use a scripted browser).

## 2026-12-20, second cycle

| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npx vitest run` | 120 files / 646 tests passed, 3 files skipped |
| `npm run build` | Pass |
| App boot on a throwaway profile (signed out) | Boots, no console errors; sign-in screen checked by screenshot |
| New tests | `designKit`, `agent-avatar`, `planning-failover` (real HTTP server), `prd`, `memory-decisions` (restart via a fresh store), `edition` (reads the RLS migration), tablet and overflow cases in `visualQa`, `overflow` step parse |

Not verified: every signed-in screen (dashboard avatars, edition badge, PRD flow in the UI), because all IPC needs a real Supabase sign-in and Claude does not enter passwords. Live model providers were not called.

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
