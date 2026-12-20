# Ventriee Studios: current state audit

Date: 2026-12-20. Branch `integration/w45-w49` (working tree includes uncommitted project-preparation work).
Method: read source, ran `npm run typecheck` (clean) and `npx vitest run` (baseline 113 files / 614 tests passed, 3 files skipped). Status claims below cite code or a test. Anything not exercised is marked so.

Earlier audits remain valid and are not repeated: `FEATURE_STATUS.md` (per-feature table), `docs/FINAL_AUDIT.md` (cloud/RLS), `docs/SECURITY_ARCHITECTURE.md`, `docs/SECURITY_REVIEW.md`.

## 1. Existing architecture

Local-first Electron desktop app plus two cloud clients:

| Part | Location | Notes |
|---|---|---|
| Desktop main process | `src/main/` (78 modules) | IPC handlers (`index.ts`), SQLite store (`store.ts`, `db.ts`, append-only migrations), orchestrator, engines, preview, git, terminal, MCP, skills, plugins, workflows, browser automation |
| Desktop renderer | `src/renderer/src/` | React 19 + Zustand. Simple mode (chat-first), Workspace (Plan), Office floor (PixiJS), Code workspace (Monaco), slide-in panels |
| Shared logic | `src/shared/` | Types, IPC contract, routing, project spec, stack advisor, failover (new) |
| Cloud schema | `supabase/migrations/0001-0009` | Orgs, memberships (owner/admin/project_manager/employee), projects, tasks, remote commands, device grants, push tokens; RLS |
| Web dashboard | `web/` | Supabase client |
| Mobile | `mobile/` | Expo remote control |

State flow: main mutates SQLite, debounced snapshot pushed to renderer over IPC. Workers are CLI child processes (claude, codex, gemini, opencode, ollama, custom) or direct HTTP API calls whose file blocks the studio writes (`deliver.ts`).

## 2. Technology stack

Electron 45, electron-vite 6, Vite 8, TypeScript 7, React 19, Zustand 5, `node:sqlite`, Monaco 0.55, xterm 6 + node-pty, PixiJS 8, electron-updater, Vitest 5. Cloud: Supabase (Postgres + RLS + Edge Functions). Dependency list is lean (16 runtime deps, all used).

## 3-6. Features: working, incomplete, mocked

Classes: A working, B incomplete, C UI only, D mocked, E partially integrated, F not implemented, G unreliable.

| Feature | Status | Evidence | Missing work | Priority |
|---|---|---|---|---|
| Multi-provider adapters (OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek, Mistral, Groq, xAI, Ollama, LM Studio, custom) | A | `src/main/engines.ts`; provider tests | Together/Fireworks only via custom OpenAI-compatible endpoint | Low |
| Model registry / capability profiles | A | `src/shared/routing.ts`, Ollama `/api/show` sizes; `tests/routing.test.ts` | Pricing not tracked per model (free flag only) | Medium |
| Intelligent routing + fallback chain | A | `routeModels`, `tests/routing-fallback.test.ts` | - | - |
| Failover with failure cause + handoff | A | Agents: `src/shared/failover.ts`, `tests/failover.test.ts`, `tests/routing-fallback.test.ts`. Planning chat: `planning.ts`, `tests/planning-failover.test.ts` | - | - |
| Chat-first discovery, intent, clarify, spec, PRD | A | `intent.ts`, `clarify.ts`, `shared/projectSpec.ts`, `shared/prd.ts` (docs/ventriee/prd.md on approval, owner-editable, read by the planner); `tests/prepare*.test.ts`, `tests/prd.test.ts` | No in-app PRD editor (edit in the Code tab) | Low |
| Approval before execution | A | Simple mode gates build on approval; deploy tasks pause in `approval` | - | - |
| Multi-agent orchestration, dependencies, retries, rework, planner review | A | `orchestrator.ts`, `plannerReview.ts`; acceptance scripts | - | - |
| Agent-to-agent messages | A | `mailbox.ts`, messages table | - | - |
| Dynamic specialists | A (uncommitted) | `orchestrator.ts` `specialist()` | Commit pending by its author | - |
| Office floor visualisation | A | `OfficeFloor.tsx` reads real agent/task state | - | - |
| Multiple sessions / resume after restart | A | SQLite state; `resumeRun` | - | - |
| Persistent memory | A | `memory.ts`: owner profile and preferences (global), org standards (org), project overview, architecture, decisions, design system, progress, known issues, agent identity, working memory and lessons. Correction: the first audit missed these categories. Decision log filled on approval; known-issues log filled when a task hits the retry limit; `tests/memory-decisions.test.ts` | - | - |
| Token/cost tracking | A | sessions table, `spend.ts`, AnalyticsPanel | Context-window monitoring per call not surfaced | Low |
| Live preview | A | `preview.ts` runs the real dev server | - | - |
| Visual QA loop | A | `visualQa.ts`: desktop, 820px tablet, 390px phone, console errors, sideways scroll (new `overflow` browser step); `tests/visualQa.test.ts` | - | - |
| Browser automation | A | `browserAutomation.ts` for workflows and visual QA. Agents: Playwright MCP (Claude CLI) or the built-in BROWSER block for any engine (`agentBrowser.ts`, pinned to the preview origin, max 25 steps); `tests/agent-browser*.test.ts` | Agents cannot browse outside the preview (by design) | - |
| Terminal, files, git, checkpoints, worktrees | A | `terminal.ts`, `git.ts`, `checkpoint.ts`, `worktrees.ts` | - | - |
| MCP client, marketplace, secrets | A | `mcp*.ts`; SSE servers cannot be tested | - | Low |
| Skills (install, scan, editor, skills.sh discovery) | A | `skills.ts`, `skillsec.ts`, `skillsDiscovery.ts` | Skill versioning is commit provenance only | Low |
| Plugins (declarative) | A | `plugins.ts`, `pluginManifest.ts` | Code plugins excluded on purpose | - |
| Workflows engine | A | `workflows.ts`, `scripts/workflow-check.mjs` | - | - |
| Auth (desktop) | A | every IPC except auth calls runs `auth.requireSession` (`index.ts:406`) | - | - |
| Cloud RBAC + tenant isolation | A on Postgres, not exercised signed-in | RLS tests (`tests/migrations.test.ts`, `tests/rls-hardening.test.ts`) | Live owner-vs-employee manual pass (FINAL_AUDIT open #2) | High |
| Editions (Basic vs Agency) | A (display), enforced by RLS | Personal workspace = Basic, organization workspace = Agency with the server-reported role (`shared/edition.ts`, `cloud:entitlements` IPC, Settings > Account). `tests/edition.test.ts` reads the RLS migration and checks each role. Company pack stays gated by private repo access | Basic seen signed in (2026-12-21); Agency not exercised | Medium |
| Sales agents | B | ClientsPanel CRM kanban; `docs/agent-packs/sales.json` (lead researcher, website auditor, proposal writer, outreach drafter; draft-only, owner approval); `tests/sales-pack.test.ts`; Import leads button turns `docs/sales/leads.md` rows into prospects (`tests/sales-leads.test.ts`) | Import is manual, one way (board edits do not flow back to the file); no web research tool beyond what the engine has | Low |
| Voice assistant | A, real mic unverified | `VoiceAssistant.tsx` | Real-room measurement | Low |
| Mocked functionality | None found | grep for mock/fake/stub in `src/` hits only comments, art and a template description | - | - |

## 7. Critical bugs

None found in this pass beyond the failover gap fixed here. Baseline suite green.

## 8. Security weaknesses

- Editions are not a security boundary in the desktop app and cannot be: the app is MIT open source, so any client-side gate is removable. The real boundaries are private GitHub repo access (company pack) and Supabase RLS (company cloud data). This must stay explicit in docs and design. See target architecture.
- Live signed-in RLS check with two accounts still not done (carried from FINAL_AUDIT).
- MCP secrets fall back to plaintext with a visible warning when the OS keychain is unavailable.

## 9. Performance issues

Not profiled this cycle. Known heavy paths: PixiJS office floor, Monaco. No evidence of a problem.

## 10. Missing architecture

1. Entitlement layer mapping org membership/role to company resources (pack, presets, MCP servers).
2. Single editable PRD artifact.
3. Typed memory categories.
4. Failover for the planning chat.

## 11. Technical debt

- Very large modules: `orchestrator.ts` (2080 lines), `index.ts` (1947), `store.ts` (1241).
- Overlapping docs: `FEATURE_STATUS.md`, `FINAL_IMPLEMENTATION_REPORT.md`, `IMPLEMENTATION_PLAN.md`, `docs/FINAL_*`, `docs/BUILD_PROGRESS.md` (51 KB). New `docs/VENTRIEE_*` docs point to existing ones instead of copying them.
- `ARCHITECTURE.md` says cloud features are "not yet implemented"; they are (Supabase sync, remote, web, mobile). Stale.

## 12. Dependencies

No unnecessary runtime packages found. `@electric-sql/pglite` is dev-only for RLS tests.

## 13. Worth preserving

Everything in the A rows. In particular: honest outcome reports, approval gates, routing with model-size floor, deliver.ts path safety, sandboxed renderer, declarative-only plugins, skill security scan, the existing background and Simple mode chat-first flow.

## 14. Recommended sequence

See `VENTRIEE_IMPLEMENTATION_ROADMAP.md` for live status. Done 2026-12-20: failover (agents and chat), PRD, decision log, tablet and overflow QA, edition display, design kit. Also done: built-in agent browser checks, known-issues log, sales agent pack. Done 2026-12-21: leads import into the Clients board. Open: signed-in two-account RLS pass, `orchestrator.ts` split, office art.

## 15. Readiness

Desktop single-user product: feature-complete for its local scope and well tested (unit + scripted acceptance). Agency multi-user use: not ready until the signed-in RLS pass and the entitlement layer exist. No completion percentage given.
