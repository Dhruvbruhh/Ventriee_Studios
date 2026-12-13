# Codebase Audit

What actually exists in this repository, what only looks like it exists, and what is
missing. Every claim below was checked against the source, not against older docs.
Where an older doc disagrees with the code, the code wins and the disagreement is named.

Date: 2026-11-29. Tree: branch `factory`. Version 0.3.8.

## How this was measured

- `npx tsc --noEmit -p tsconfig.web.json` and `-p tsconfig.node.json`: clean.
- `npx vitest run`: 113 test files (111 pass, 1 skipped, 1 conditional), 602 tests
  (601 pass, 1 skipped).
- Source: 35,700 lines across `src/`. 79 modules in `src/main`, 17 panels in
  `src/renderer/src/panels`, 231 IPC channels declared in `src/shared/ipc.ts`,
  213 `handle(...)` registrations in `src/main/index.ts`.
- Every main-process module listed below was read at its entry point and its
  exports, and its IPC channel (if any) was traced to a renderer caller.

## The shape of the application

Electron desktop IDE, local-first. Three processes:

- **Renderer** (`src/renderer/src`): React 19, Zustand store, Monaco editor, xterm
  terminal, an SVG and CSS "office" scene, 17 modal panels, an auto-hiding bottom dock.
- **Preload** (`src/preload/index.ts`): one `contextBridge` object, `window.ventriee`.
  No `nodeIntegration`; the renderer reaches disk only through typed IPC.
- **Main** (`src/main`): SQLite through `node:sqlite`, an orchestrator that plans,
  dispatches to CLI or HTTP model sessions, reviews evidence, and records outcomes.

Verdict on the core loop: it is real. A run creates tasks in the database, spawns an
actual child process (`cli-claude`, `cli-opencode`, `cli-codex`, `cli-gemini`,
`cli-ollama`, `cli-custom`) or calls a provider over HTTP, streams output to the UI as
it arrives, writes files into the project folder, then verifies with file-level
evidence and an independent reviewer. Nothing in that path is a mock; the fakes live
only in tests.

## What genuinely works

| Area | Evidence in source | State |
|---|---|---|
| Provider adapters | `engines.ts` (700 lines): 6 CLI engines + 14 HTTP engines, `runEngine`, `modelFor`, `defaultEndpoint`, `testEngine` | Real. CLI spawns a process; HTTP posts to the provider's chat endpoint |
| Credentials | `credentials.ts`: AES-256-GCM at rest with a per-install key | Real |
| Orchestration | `orchestrator.ts` (2027 lines): plan, dispatch, per-project serialisation for code-writing roles, mailboxes, retries, rework, stop | Real |
| Planning | `planner.ts`, `planning.ts`, `plannerReview.ts`: model-produced task graph validated against a schema, with a follow-up critique pass | Real |
| Intent + clarify | `intent.ts`, `clarify.ts`: question vs build vs fix, then the smallest set of questions | Real, with a heuristic fallback when no model is reachable |
| Model routing | `src/shared/routing.ts`: capability profiles and a routing decision the Settings panel can show; `src/main/orchestration/routing.ts` is a re-export | Real |
| Memory | `memory.ts`: owner profile, project notes, retrieved by BM25, recorded per task outcome | Real |
| Project intelligence | `intelligence/index.ts`: content-hashed file index + BM25 retrieval, no embeddings | Real, deliberately dependency-free |
| Security review | `src/shared/security.ts` + `securityScan.ts`: secret patterns, dangerous code patterns, `npm audit` parsing, `.env` hygiene | Real |
| Legal/compliance review | `src/shared/compliance.ts` + `complianceScan.ts` (added this round) | Real |
| Visual QA | `visualQa.ts`: drives the sandboxed Electron browser, screenshots desktop + phone widths, collects page errors | Real, requires a preview server |
| Preview | `preview.ts` (572 lines): dev-server detection, port probing, proxy, package-manager install prompt | Real |
| Code intelligence | `lsp.ts`, `typeindex.ts`, `editorconfig.ts`, `files.ts`, `git.ts` (175), `testrunner.ts`, `debugger.ts` + `dap.ts` | Real |
| Skills | `skills.ts` + `skillsec.ts`: loads `SKILL.md`, scans for key theft and harm instructions | Real |
| MCP | `mcp.ts`, `mcpInspect.ts`, `mcpRegistry.ts`, `mcpSecrets.ts` | Real |
| Browser automation | `browserAutomation.ts` + `browserSteps.ts`: real `BrowserWindow` tabs, scripted steps | Real |
| Spend and cost | `spend.ts` (caps, midnight reset), `costEstimate.ts`, `outcome.ts` | Real |
| Persistence | `store.ts` (1241) over `db.ts` (25 tables, ordered migrations, `user_version`, backup before migration, refuses to open newer data) | Real |
| Checkpoints | `checkpoint.ts`: snapshot and restore of changed files | Real |
| Cloud sync | `cloud/` (Supabase PostgREST client, no SDK) + `remote.ts` | Real client, needs the owner's Supabase project |
| Office scene | `renderer/src/components/OfficeFloor.tsx`, `renderer/src/office` (layout, face sheets) | Decoration over real state, not a feature claim |

## What is partial or conditional

These work, but only under a condition the owner controls or a limitation worth
knowing. None of them are fake, and each surfaces its own limitation in the UI.

- **Independent review** only runs when a `reviewer` worker exists *and* its engine is
  available. Otherwise the task is accepted on evidence alone and the task record says
  exactly that (`orchestrator.ts`, `reviewTask`). This is honest, not a gap.
- **Visual QA** needs a running preview; with no server it reports that it did not run.
- **Graph prompting** (`graphify.ts`) needs the `graphifyy` CLI installed locally. It is
  opt-in and reports absence.
- **Cloud sync and remote** need a Supabase project and keys. The client is real; the
  configuration is the owner's.
- **Ollama, LM Studio, vLLM** need those servers running locally.
- **Paid providers** need keys. Nothing in this repo spends money without a configured
  key and a spend cap.
- **The 17 panels** are feature-complete for what they show, but four (`Marketplace`,
  `Clients`, `Analytics`, `Remote`) depend on data the owner must populate or a cloud
  project they must create.

## What is missing

Ranked by how much the master prompt depends on it.

1. **Creative media production (Part 12).** No image, video, 3D or audio generation of
   any kind. No provider adapter layer, no capability check, no media brief, no asset
   optimisation. This is the single largest absent part.
2. **Jurisdiction-aware compliance.** The screen added this round is deliberately
   jurisdiction-neutral: it names the question but never decides which law applies.
   Owner jurisdiction, trusted-source citations and per-jurisdiction rule packs do not
   exist.
3. **Accessibility verification.** `compliance.ts` checks image alt text statically;
   there is no axe-style runtime audit and no contrast check.
4. **Trademark and licence verification against real registries.** Static symbol and
   header checks only; nothing queries a real source.
5. **Data retention and deletion tooling.** The screen flags a missing retention
   statement; nothing implements retention or a deletion request path.
6. **Cost forecasting before a run.** `costEstimate.ts` estimates per job; there is no
   pre-run budget simulation the owner approves.
7. **Team-wide concurrency beyond per-project serialisation.** Code-writing roles are
   serialised per project by design; parallel work inside one project is not supported
   and is not claimed.

## Contradictions with older documents

- `ARCHITECTURE.md` says `src/main/index.ts` has "400+ IPC handlers" and that cloud is
  "designed but not yet implemented". Reality: 213 handlers, and `src/main/cloud/`
  contains a working PostgREST client. The architecture doc is stale on both counts.
- `FEATURE_STATUS.md` (last updated 2026-11-26) predates compliance, the compliance
  panel and this round's additions.
- `docs/FINAL_*` and `docs/RELEASE_CHECKLIST.md` describe earlier milestones. They are
  history, not current state; `docs/archive/FACTORY_STATUS.md` is the live tracker.

## Standing rules this audit confirms are being followed

- No dependency is added for convenience: the BM25 index, the security scanners, the
  compliance screen and the Supabase client are all dependency-free.
- Secrets never reach the renderer: `credentials.ts` holds them in main and `redact.ts`
  strips them from session output.
- Data on disk is never silently destroyed: `NewerDataError` refuses to open newer data,
  and migrations back up first.
