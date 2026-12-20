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
| Failover with failure cause + handoff | B before this cycle, A now | Before: next model restarted with the same prompt, no cause, tried same dead provider. Now `src/shared/failover.ts`, `tests/failover.test.ts`, handoff case in `tests/routing-fallback.test.ts` | Planning chat still uses one model with no failover | Medium |
| Chat-first discovery, intent, clarify, PRD-like spec | A | `intent.ts`, `clarify.ts`, `shared/projectSpec.ts`, `PrepareCard.tsx`; `tests/prepare*.test.ts` | Spec is deterministic + chat; no single editable PRD document with all PRD sections | Medium |
| Approval before execution | A | Simple mode gates build on approval; deploy tasks pause in `approval` | - | - |
| Multi-agent orchestration, dependencies, retries, rework, planner review | A | `orchestrator.ts`, `plannerReview.ts`; acceptance scripts | - | - |
| Agent-to-agent messages | A | `mailbox.ts`, messages table | - | - |
| Dynamic specialists | A (uncommitted) | `orchestrator.ts` `specialist()` | Commit pending by its author | - |
| Office floor visualisation | A | `OfficeFloor.tsx` reads real agent/task state | - | - |
| Multiple sessions / resume after restart | A | SQLite state; `resumeRun` | - | - |
| Persistent memory | A | `memory.ts`, `memories` table, project intelligence index | Memory types (preference/project/task/decision) not separated as the directive describes | Medium |
| Token/cost tracking | A | sessions table, `spend.ts`, AnalyticsPanel | Context-window monitoring per call not surfaced | Low |
| Live preview | A | `preview.ts` runs the real dev server | - | - |
| Visual QA loop | A | `visualQa.ts`, `tests/visualQa.test.ts` | Tablet width not checked (desktop + mobile only) | Low |
| Browser automation | A for workflows, E for agents | `browserAutomation.ts`; agents only via Playwright MCP (off by default) | Native agent browser tool | Medium |
| Terminal, files, git, checkpoints, worktrees | A | `terminal.ts`, `git.ts`, `checkpoint.ts`, `worktrees.ts` | - | - |
| MCP client, marketplace, secrets | A | `mcp*.ts`; SSE servers cannot be tested | - | Low |
| Skills (install, scan, editor, skills.sh discovery) | A | `skills.ts`, `skillsec.ts`, `skillsDiscovery.ts` | Skill versioning is commit provenance only | Low |
| Plugins (declarative) | A | `plugins.ts`, `pluginManifest.ts` | Code plugins excluded on purpose | - |
| Workflows engine | A | `workflows.ts`, `scripts/workflow-check.mjs` | - | - |
| Auth (desktop) | A | every IPC except auth calls runs `auth.requireSession` (`index.ts:406`) | - | - |
| Cloud RBAC + tenant isolation | A on Postgres, not exercised signed-in | RLS tests (`tests/migrations.test.ts`, `tests/rls-hardening.test.ts`) | Live owner-vs-employee manual pass (FINAL_AUDIT open #2) | High |
| Editions (Basic vs Agency) | F in code, decided as policy | Public MIT app + private company plugin pack (project decision 2026-11-27) | No edition indicator, no entitlement check tying company pack/resources to org membership | High |
| Sales agents | B | ClientsPanel CRM kanban | Lead research / proposal agents | Low (directive defers) |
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

1. Failover handoff (done this cycle).
2. Signed-in two-account RLS pass (needs the owner's accounts).
3. Entitlement layer: company pack and presets unlocked by verified org membership from Supabase, not by a local flag.
4. Editable PRD document generated from the approved spec.
5. Typed memory categories.
6. Planning-chat failover.
7. Split `orchestrator.ts` along existing seams (routing/attempt loop, planning, QA).

## 15. Readiness

Desktop single-user product: feature-complete for its local scope and well tested (unit + scripted acceptance). Agency multi-user use: not ready until the signed-in RLS pass and the entitlement layer exist. No completion percentage given.
