# Ventriee AI — Ecosystem build progress

Program tracker for the "Master System Build Prompt". Audit: see
`docs/archive/audits/ECOSYSTEM-AUDIT-2026-11-26.md`. Each workstream is a separate
session producing its own PR. This file is the index; each session keeps its own
detail.

## Status legend
Not started · In progress · In review (PR open) · Done (merged) · Blocked

## Workstreams

| # | Workstream | Depends on | Status | PR / branch |
|---|---|---|---|---|
| W1 | Model routing v2 — capability profiles + fallback chain (§12) | — | Done (merged) | PR #41 |
| W2 | Project Intelligence Engine v1 — incremental index + retrieval + context compiler (§13) | — | Done (merged) | PR #38 |
| W3 | Cloud backend + multi-tenant data model — orgs, roles, projects, tasks, devices, audit, RLS (§3B/4/19/20) | — | Done (merged) | PR #39; schema verified locally by `tests/migrations.test.ts`, not yet applied to a Supabase project |
| W4 | Web agency dashboard — owner + employee (§5/6) | W3 | Done (integrated on master) | branch `claude/web-agency-dashboard-68675a` merged directly (web/ package; Cloudflare Pages deploy steps in web/README.md) |
| W5 | Inbound remote control / Jarvis — device registry, heartbeat, command queue (§17) | W3 | Done (merged) | integrated from branch `claude/jarvis-remote-control-b9a5f3`; verified locally, not yet applied to a Supabase project |
| W6 | Mobile app — monitoring, approvals, voice (§18) | W3, W5 | Done (merged) | `mobile/` Expo app integrated from branch `claude/mobile-jarvis-app-769e08`; jest 18 tests green |
| W7 | Simple mode — chat-first desktop surface (§7) | — | Done (merged) | PR #40 |
| W8 | Security & RBAC hardening pass (§20) | W3, W4, W5 | Done (merged) | `w8-security-rbac` (RLS fixes: admin self-promotion, owner transfer, device org scoping; IPC session-gating; SECURITY_ARCHITECTURE.md; npm audit 0) |
| W9 | Help Center (§24) | W4 | Done (merged) | `w9-help-center` (14 topics, sidebar panel, help content tests) |
| W10 | Cloud schema verification + ownership guard (§20/21/32) | W3, W5, W8 | Done | migration `0004_ownership_guard.sql`; `tests/migrations.test.ts` runs all migrations on embedded PostgreSQL and exercises RLS as real users |
| W11 | Unified resource library + natural-language discovery (§14) | - | Done | registry in `src/shared/resources.ts` + `src/main/core/resources.ts`; IPC `resources:list`; `ResourcesPanel` rewritten over real sources; `tests/resources.test.ts` (12 tests) |
| W12 | Security Master tooling (§11) | - | Done | read-only scan in `src/shared/security.ts` + `src/main/checks/securityScan.ts` (secrets, code patterns, .env hygiene, npm audit); IPC `security:scan`; Security panel; scan results injected into the security worker's prompt; `tests/security.test.ts` (12 tests) |
| W13 | Frontend Master visual QA loop (§10) | - | Done | `src/main/checks/visualQa.ts`: after a frontend worker delivers, the sandboxed browser renders the running preview at desktop + 390px mobile, screenshots both, and collects console errors; failures send the task to rework with the specific problems; the reviewer receives the rendered-check summary; `tests/visualQa.test.ts` (4 tests) |
| W16 | Requirements clarification before planning (§8) | - | Done | `src/main/orchestration/clarify.ts` (prompt, defensive parse capped at 5, fold answers into a "Clarifications" block); `Orchestrator.clarify` + IPC `run:clarify`; question panel in Simple mode, Assign dialog (orchestrator mode) and command bar; setting "Ask clarifying questions"; `tests/clarify.test.ts` (6 tests) |
| W17 | Agent catalogue with departments + importable manifests (§9) | - | Done | branch `claude/w17-agent-catalogue-7ba21e`: `src/shared/agents.ts` (template format, manifest validation), catalogue in the app DB (`Store.agentCatalogue`), planner/hiring read enabled templates, Agents panel; `tests/agents-catalogue.test.ts` (18 tests) |
| W15 | Isolated Git worktrees for parallel code tasks (§9/§16) | - | Done | `src/main/orchestration/worktrees.ts`: in a clean Git project with parallel runs on, each code task runs in its own worktree (branch `ventriee/task-<id>`, under the app data dir); after its evidence check it is committed and merged `--no-ff` one at a time; a conflict is aborted and the task goes to rework with the files listed; a dirty project is never merged into (branch kept). Falls back to in-place serialized work for non-git, uncommitted or setting-off projects. Boot recovery removes orphans and keeps unmerged branches. Setting "Isolate parallel code tasks". `tests/worktrees.test.ts` (5), `tests/orchestrator-worktrees.test.ts` (3) |
| W18 | Org memory layer, memory version history, measured model routing (§12/§13) | W1, W2 | Done | branch `claude/w18-intel-upgrades-a5183a`; `tests/memory-layers.test.ts` (8 tests) |
| W14 | Desktop↔cloud sync for projects, tasks and run status (§19) | W3, W4 | Done (PR open) | `src/main/cloud/sync.ts` mirrors projects/tasks (metadata only) into the active workspace via a local `cloud_sync` outbox with per-row backoff; compare-and-set on `updated_at` records conflicts instead of overwriting; new cloud tasks arrive as owner inbox messages; Settings toggle + header status dot; migration `0005_desktop_sync.sql` (updated_at, run_status/model/agent, fix for recursive `tasks_update` RLS); `tests/cloud-sync.test.ts` (7 tests) |
| W19 | Planning chat: edit a message / regenerate the last reply (FEATURE_STATUS Phase 3) | - | Done | `Store.rewindChat` + `replaceFrom` on `chatSend`; Edit / Regenerate controls in `Workspace.tsx`; `tests/sessions.test.ts` (rewind case) |
| W27 | Chat templates + conversation export (FEATURE_STATUS Phase 3) | - | Done | `chat_templates` table (global, SQLite migration 17); `Store.saveChatTemplate`/`deleteChatTemplate`; Templates picker in the planning composer (insert anywhere, save draft as template); `shared/transcript.ts` + `chatExport` IPC saving a session as Markdown; `tests/chat-templates.test.ts` (2 tests) |
| W20 | URL research gate + pre-run cost estimate (§8) | - | Done | `src/main/orchestration/urlResearch.ts` (brief URLs fetched before planning, context block in the planner prompt, never blocks); `src/main/orchestration/costEstimate.ts` (estimate from recorded per-role session costs, unknown roles named not priced); Settings toggle "Research reference URLs"; `tests/urlResearch.test.ts` (7), `tests/costEstimate.test.ts` (3) |
| W21 | Usage dashboard: per-worker breakdown (§22) | - | Done | `analyticsOverview` gains `byAgent` (sessions, cost, time per worker, deleted workers shown as unknown); Analytics panel adds a "By worker" table and the per-model time column; `tests/analytics-agents.test.ts` (2) |
| W22 | Workspace switching in the desktop topbar (§4) | W14, W18 | Done | The switch itself existed (IPC `cloudWorkspace` → `auth.setWorkspace` → `cloudSync.setSession`), but was only reachable in the Memory panel. New topbar `OrgPicker` (hidden when signed out or org-less): Personal or any org of the account, drives cloud-sync target and which org new projects join; `src/renderer/src/components/OrgPicker.tsx` |
| W26 | Workflow + provider manifests: export/import (§26) | - | Done | `src/shared/manifests.ts` (workflow + provider manifest validation, mirroring the agent manifest rules; provider manifests never carry keys); IPC `workflow:export/import`, `provider:export/import`; handlers in `src/main/index.ts` (2 MB cap, imports arrive switched off / keyless); Export + Import buttons in the Workflows panel and Settings › Engines; `tests/manifests.test.ts` (10 tests) |
| W28 | xAI (Grok) + Groq providers (FEATURE_STATUS Phase 2) | - | Done | `api-xai` + `api-groq` registered in `ENGINE_ENDPOINTS`/`ENGINE_LABELS` with env keys `XAI_API_KEY`/`GROQ_API_KEY`; both stream through the existing OpenAI-compatible adapter; `tests/routing.test.ts` asserts registration |
| W29 | Browser tabs (FEATURE_STATUS Phase 10) | - | Done | `browserAutomation.ts`: one sandboxed window per tab in the same session, only the active one visible; `tab new`/`tab <n>`/`tab close` steps in `browserSteps.ts` (1-12); new-tab links open a background tab without stealing focus; `tests/browser-steps.test.ts` (tab parsing) |
| W30 | Resizable panels: app sidebar, code sidebar, bottom panel (FEATURE_STATUS Phase 1) | - | Done | new `src/renderer/src/components/Resize.tsx`: `useDragSize` (pointer drag + arrow-key nudge + double-click reset, persisted in localStorage, min/max clamped), `ResizeHandle` (role=separator, aria-labelled), `sizeVar`; handles wired in `App.tsx` shell and `CodeWorkspace.tsx` (code sidebar x, bottom panel y with dynamic ceiling); sizes applied as CSS custom properties overriding the grid defaults (unlayered rules at the end of `styles.css`); `tests/resize.test.ts` (3 tests) |
| W31 | Accent picker (FEATURE_STATUS Phase 16) | - | Done | `settings.accent` (hex string, '' keeps the theme accent); validated in the saveSettings IPC handler by `normaliseAccent` (src/shared/accent.ts, hex-only, also exports 8 `ACCENT_PRESETS`); App.tsx applies it as `--accent` on `document.documentElement` on top of built-in and plugin themes (re-applied after plugin colours load, removed on cleanup); Settings → Appearance gains preset swatches, a custom colour input and Reset; `tests/accent.test.ts` (3 tests) |
| W32 | GitHub-event workflow triggers: PR list changes, CI failures (FEATURE_STATUS Phase 8) | - | Done | two new Start-step trigger kinds, `github_pr` (the project's PR list changes) and `github_ci` (a CI run fails), polled every 30 s on the existing scheduler tick via the owner's `gh` login (one `gh pr list` / `gh run list` call per tick); `prDigest` / `ciDigest` in `src/main/orchestration/workflows.ts` turn the JSON into a change signature (PRs by number+updatedAt; CI by failed run ids only, so a run that stays red fires once) plus a readable trigger input; an empty payload (no gh, signed out, no repo) never fires, and the first observation only records the baseline; Workflows panel lists both options and demands a project like the other event triggers; `tests/workflows.test.ts` (+5 cases) |
| W33 | Main window `sandbox: true` (FINAL_AUDIT #9, P3) | - | Done | the preload only uses `contextBridge` + `ipcRenderer` (everything else is type-only imports), so it qualifies for the Chromium sandbox; electron-vite now emits the preload as CommonJS (`out/preload/index.cjs`, required for sandboxed preloads since the ESM loader is unavailable there) and the main window runs with `sandbox: true` while keeping `contextIsolation: true` and `nodeIntegration: false`; the automation browser window was already sandboxed with no preload; verified with a full `npm run build` and the whole vitest run |
| W34 | Remote commands target projects by their linked cloud id (FINAL_AUDIT #4, P2) | - | Done | cloud sync already stores the cloud project id per local project in the `cloud_sync` table, so no schema change was needed: `resolveRemoteProject` (src/main/cloud/remote.ts) now matches a phone's `projectId` against that link before falling back to the local id and a unique exact name; an ambiguous link (two local projects joined to one cloud row) throws instead of guessing; the main-process call site joins the link ids onto the project list it passes in; `tests/remote.test.ts` (+2 cases) |
| W35 | Ollama model profiles from `/api/show` (FINAL_AUDIT #5 P2) | - | Done | `cliModels` asks Ollama's `/api/show` for every listed local model (5 s timeout, failures ignored); the reported parameter size (`details.parameter_size`) and context length (`context_length` or `model_info.*.context_length`) ride on `ModelOption.paramsB`/`contextLength`; `deriveProfile` ranks by the real size (>=70b strong, <=8b fast) and uses the real context window, name regexes stay the fallback; `tests/routing.test.ts` (+1) |
| W36 | Per-project device grants (FINAL_AUDIT #6) | - | Done | Migration `0009_per_project_grants.sql` (first numbered 0007, a clash with 0007_actor_defaults): `device_grants.project_id` (null = whole device, unchanged behavior); `can_control_device(device, project)` and the `commands_insert` policy pass `payload.projectId`, failing closed when absent or not a uuid; `CloudClient.grantDevice` accepts `projectId`; `tests/migrations.test.ts` (scoped-grant case: granted project enqueues, other project and unnamed target rejected) |
| W37 | Stemmed lexical retrieval (FINAL_AUDIT #10) | - | Done | Light suffix stemmer in the intelligence tokenizer (`src/main/knowledge/intelligence.ts`): ing/ed/s/e/doubled-consonant stripping above a length floor, applied identically to index and query sides; `INDEX_VERSION` 1→2 so stale indexes rebuild; `tests/intelligence.test.ts` (the audit's "git commit staging" query now ranks `git.ts` first) |
| W38 | Web forgot-password (FINAL_AUDIT #7, client half) | - | Done | `resetPassword` in `web/src/lib/api.ts` (supabase `resetPasswordForEmail`, redirect to the app origin); "Forgot password?" mode on `SignIn.tsx` with a confirmation state and a back link; `.link` button style in `web/src/index.css`. Email invitations stay out of scope: they need an Edge Function with the service key. Web typecheck + vitest green |
| W39 | Chat branching (Phase 3) | - | Done | "Branch from here" on any planning message (`Workspace.tsx`) calls `chatBranch` IPC → `Store.branchConversation`: a new session holding the turns up to that message; the original session and its active pointer are untouched. `conversations` gained `branchedFrom`/`branchedFromMessageId` (migration 34); the sidebar shows "(from Session N)". `tests/store.test.ts` covers copy semantics, active-session preservation and cross-project refusal |
| W40 | MCP secret storage (Phase 5) | - | Done | `src/main/extensions/mcpSecrets.ts`: `env`/`headers` are peeled off each server on save and stored encrypted at rest (Electron `safeStorage`, kv `mcpSecrets`); `writeMcpConfig`/`mcpInspect` rejoin them only in the main process when writing the worker config or testing a connection. One-time plaintext migration on startup; when safeStorage is unavailable the old behaviour is kept and the MCP settings pane shows a visible plain-text warning (`snapshot.mcpPlaintext`). `tests/mcp-secrets.test.ts`: split/join round trip, no secret in the settings blob, migration keeping existing sealed values |
| W41 | Terminal environment variables (Phase 14) | - | Done | Per-project env vars: Project settings → "Environment variables" (`NAME=value` lines, validated and stored as JSON in `projects.envVars`); `TerminalService.open` gained `extraEnv`, merged over `process.env` for new sessions in that project. Values whose name suggests a secret (key/secret/token/password) or that are long are masked in the UI behind a Show values toggle. `tests/project-env.test.ts`: persistence round trip and invalid-name filtering |
| W42 | Human approval gate for deploy phase | - | Done | When `requireDeployApproval` is on (default), a task entering the deploy phase parks in status `approval` with a review summary instead of shipping; `src/main/orchestration/approval.ts` `approvalTransition` maps approve→done (progress note appended) and reject→rework with an owner message, and ignores taps from a stale Inspector whose task has moved on; Approve/Reject buttons on the Inspector task tab (Rail and SimpleMode already had them); `tests/approval.test.ts` |
| W43 | Team invite by email | - | Done | `supabase/functions/invite-member/index.ts` Edge Function: verifies the caller's JWT, requires owner/admin of the target org (checked server-side via the service-role client), invites the email (`inviteUserByEmail`) or finds the existing account, and upserts the membership (ignoreDuplicates, so re-invites are safe); validation mirrors `web/src/lib/invite.ts`. Web: `inviteMember` in `web/src/lib/api.ts` calls the function with the session token; Team page's Add-member-by-UUID modal replaced by an Invite-by-email form. Not deployed: `supabase functions deploy invite-member` steps in docs/cloud-setup.md. `web/src/lib/invite.test.ts` |
| W44 | Mobile push notifications | - | Done | Migration `0008_push_tokens.sql`: per-user Expo push tokens (unique user+token, platform check) with own-rows-only RLS (no update policy: replace-only); `supabase/functions/notify/index.ts` sends a batched push via Expo's push API to all of a user's tokens (caller must be signed in or hold the service key); mobile registers its token on sign-in (`PushRegistration` in `mobile/app/_layout.tsx`, best effort — skips on simulators, denied permissions or a missing EAS projectId) and uploads it via `registerPushToken` in `mobile/src/cloud.ts`. Not deployed and no EAS project exists yet: owner steps (function deploys, EAS projectId, APNs/FCM) in docs/cloud-setup.md. `tests/migrations.test.ts` (+1 RLS case, order/RLS-count updated) |

## Verification baseline (master, after W19)
- typecheck: clean (node + web tsconfigs); mobile `tsc --noEmit` clean
- vitest: 485 passed, 1 skipped (92 files), including 18 executable migration/RLS tests, 12 resource-library tests, 12 security-scanner tests and 4 visual-QA tests
- desktop build: `npm run build` green
- web build: `cd web && npm run build` green
- mobile: `npm ci && npm run typecheck && npm test` green (18 jest tests)
- CI (`.github/workflows/ci.yml`) runs desktop on Windows+Linux, plus separate `web` and `mobile` jobs
- Supabase migrations: apply cleanly, in order, to real PostgreSQL (`0001`–`0004`); not yet applied to a hosted project (external credential)

## Rules for every workstream (from §28)
- Build on existing code; don't rebuild the desktop or replace auth/DB.
- Keep the app buildable: typecheck + vitest pass before a PR.
- No mock data presented as complete; verify the real workflow.
- One reviewable PR per slice; update this table when a PR opens or merges.

## Log
- 2026-11-26: Audit done. W1/W2/W3 launched as parallel sessions. W4–W9 queued
  behind the backend.
- 2026-11-26: W4 scope set: Studios `web/` stays separate from the Agency repo and
  deploys to Cloudflare Pages on workspace/dashboard/app.ventriee.in (one build,
  hostname picks the surface). Deploy steps in `web/README.md`.
- 2026-11-26: W10. Fixed two migrations sharing version `0002` (the Supabase CLI
  treats them as one): `0002_web_dashboard.sql` is now `0003_web_dashboard.sql`.
  Removed the `pgcrypto` extension line (unused; `gen_random_uuid()` is core in
  PG13+), so the schema applies on any modern PostgreSQL. Added
  `0004_ownership_guard.sql`: an org can never lose its last owner, and an admin
  cannot demote or delete an owner row (the old single `for all` policy only
  applied USING to DELETE). Replaced the text-matching schema tests with
  `tests/migrations.test.ts`, which runs all migrations on PGlite and signs in as
  three users to prove cross-org isolation, ownership invariants, audit-log
  append-only, comment access, and remote-command authorization. CI now also
  builds `web/` and typechecks+tests `mobile/`.
- 2026-11-26: W11. The Resource Library was a hardcoded 26-entry list in the
  renderer, which §14 forbids and which could not show installed state. It now
  reads a real registry: skills (enabled = Installed, disabled = Available),
  plugins, MCP servers, workflows, the 16 built-in worker roles, and a curated
  catalogue of external libraries. Library state is read from the open project's
  `package.json` (scoped packages by prefix); with no project open nothing is
  claimed as installed. `discoverResources` ranks by name/capability/description
  with a small intent-to-capability synonym map and shows the matched terms
  ("Matches animation, motion, scroll"). The panel groups by state with counts,
  links installed resources to the panel that manages them, and shows the exact
  install command for a missing library; nothing is executed automatically. New
  files: `src/shared/resources.ts`, `src/main/core/resources.ts`,
  `tests/resources.test.ts`. Also added a Help topic (`resources`).
- 2026-11-26: W12. The security role relied on prompt instructions alone; §11
  wants AI reasoning combined with real tools. Added a deterministic, read-only
  scanner (`scanProject`): nine secret formats with masked evidence, five
  dangerous-code rules (disabled TLS verification, eval/new Function, raw HTML
  injection, wildcard CORS), .env hygiene (real values and not gitignored),
  and the real `npm audit --json` parsed into findings. Walks up to 800 files,
  skips node_modules/dist/data blobs, and says when the report is partial. The
  report's own limits state that a clean result is not proof of security. New
  Security panel (sidebar) shows findings with severity/impact/fix; the security
  worker receives the digest in its task prompt. No writing, fixing or deleting
  is ever performed automatically.
- 2026-11-26: W13. Frontend work was judged only on source text; §10 requires
  evaluation of the rendered interface. After a frontend worker delivers, the
  orchestrator now renders the project's running preview in the sandboxed
  automation browser, screenshots it at desktop and 390×844 mobile widths, and
  collects the page's console errors. Problems (console errors, a failed
  screenshot, a nearly empty page body) send the task straight to rework with
  the specific findings; a pass is recorded in the task review and given to the
  reviewer. Skips are logged explicitly (no preview running, no browser). The
  loop never throws and never fixes anything itself. New files:
  `src/main/checks/visualQa.ts`, `tests/visualQa.test.ts`; orchestrator deps gained an
  optional structural `browser`. Known limit: screenshots live in the browser
  screens folder and the run log; the task review stores the summary, not the
  image.
- 2026-11-26: W16. Planning went straight from brief to plan, so vague briefs
  got invented requirements (§8). Before planning, the UI now asks the
  orchestrator agent (same engine/model and availability check as `makePlan`)
  for 0–5 questions that would materially change the result, each with a
  suggested default. A clear brief returns none and the run starts exactly as
  before. The owner edits answers or clicks "Use defaults"; answers are appended
  to the brief as a "Clarifications" block, which is what the planner sees and
  what the job's `instruction` records, so they stay visible on the run. The
  check returns no questions when the setting is off, no orchestrator is
  enabled (heuristic planner), the engine is unavailable, or the call fails or
  answers junk, so it never blocks a run. Remote/voice/automation runs skip it.
  Known limit: the saved prompt revision is not changed, only the run's brief.
- 2026-11-26: W17. Built-in roles were a fixed list in `roles.ts`; §9 wants a
  user-editable catalogue. Agent templates now carry name, title, description,
  role key, department, instructions, preferred engine/model, skills, MCP
  servers, writesCode, budget, approval requirement and enabled. The 16 built-ins
  are seeded from `ROLE_TEMPLATES` into seven default departments (Project
  Management, Frontend, Backend, Quality, Security, Research, DevOps). Only the
  owner's own templates and edits to built-ins are stored (kv `agentCatalogue`),
  so unedited built-ins keep following the code. Built-ins can be edited,
  disabled or reset, never deleted, so the planner's role keys stay valid.
  The orchestrator's role lookup (`plannableRoles`, `hire`, writesCode, skill
  fallback, planner titles) reads the catalogue: an enabled custom template is
  scheduled and hired with its engine, model, budget, MCP servers and skills; a
  disabled one is neither planned nor hired. `requiresApproval` sends the
  worker's finished task to owner approval (same path as deploy approval).
  Export writes one agent or a department as a `ventriee-agents` v1 JSON
  manifest; import rejects unknown fields, bad role keys, unknown engines and
  unlisted departments, names missing skills/MCP servers, and brings new agents
  in switched off. Manifests are data only. New Agents sidebar panel; the
  Resource Library lists enabled catalogue agents. Limits: the deterministic
  fallback planner still only knows built-in roles; custom roles get the default
  write scope (`scopeFor`); not clicked through in the running app.
- 2026-11-26: W15. Parallel code tasks wrote straight into the project folder, so
  writers whose role scopes overlapped had to wait for each other. Now, when the
  project is a Git repository with a commit, no uncommitted owner changes, the
  run allows more than one session and the new "Isolate parallel code tasks"
  setting is on (default), each code-writing task gets its own `git worktree` on
  branch `ventriee/task-<id>` under `<userData>/worktrees/<project>/<task>`
  (node_modules is linked in, never committed). After the evidence check passes
  the task's changes are committed and merged into the checked-out branch, one
  merge at a time per project, before deploy approval, visual QA and review (so
  the preview and the reviewer see the merged result). A conflict is aborted
  and the task goes to rework with the conflicting files; the rework starts
  from the merged project. If the owner has edited the project meanwhile, the
  merge is skipped and the task's branch is kept (task failed, owner told).
  Worktrees and branches are removed on success, failure and stop; at boot,
  orphans are removed and branches with unmerged commits are kept and reported.
  The run log records which worktree a task used and the merge result. Also
  fixed in `runQueue`: a lone task cooling down in rework ended the run
  instead of retrying. Known limits: stashing uncommitted owner work (with
  approval) is not built, so a dirty project falls back to in-place work;
  intelligence retrieval still indexes the project folder, not the worktree.
- 2026-11-26: W18. Memory gains an organization layer: docs under
  `memory/orgs/<orgId>/` (scope `org`, local to this desktop, never uploaded) are
  visible only to projects whose new `projects.org_id` names that org. A project
  takes the org active in the window that created it; the Memory panel can switch
  the window's org workspace and add the open project to it. Every content change
  to a memory doc (lessons/progress from finished tasks, owner edits, restores)
  writes a `memory_versions` row with time, source and task id; a doc that predates
  history saves its prior state on its first change. The Memory panel shows each
  doc's history and restores any version (restore is itself a new version).
  Routing: finished tasks record model × role × difficulty outcomes
  (`model_outcomes`: passed / rework / failed, tokens, latency) from the worker's
  last session; hard failures before a fallback escalation count against that
  model. `routeModels` adds a measured term once a bucket has 5+ samples: the pass
  rate shrunk toward 50% by 4 phantom samples, ×10, so 5/5 is +2.8 and the cap is
  ±5 (capability fit alone spans ~10). The route reason states it ("measured 5/5
  passed (+2.8)" or "3 measured (<5, ignored)"); Settings' routing preview gains a
  role picker and the measured table. Stats key on the model id, so one model served
  by two providers shares its record. The migration is appended to `db.ts`: a
  sibling migration merged first must stay ahead of it.
- 2026-11-26: W14. Desktop work never reached the cloud, so the web dashboard
  and mobile app had nothing real to show. `CloudSync` (`src/main/cloud/sync.ts`)
  listens to store writes of projects and tasks (`Store.onChange`, not the
  orchestrator) and only marks a row dirty in a local `cloud_sync` table, which
  holds the desktop↔cloud id mapping, the outbox, per-row backoff and conflicts.
  A debounced flush, plus a 60 s tick while signed in, pushes projects first,
  then tasks (title, mapped board status, raw desktop status, model, worker
  name), redacted and checked against a column allowlist; paths, descriptions,
  output, code and memory never leave. Updates are compare-and-set on the new
  `updated_at` column, so a row edited on the web is recorded as a conflict and
  shown in Settings until the owner keeps the desktop version. Tasks created in
  the cloud on a linked project arrive once as an unread owner message, never
  as a runnable task. Migration `0005_desktop_sync.sql` also fixes a 0001 bug:
  any user UPDATE on `tasks` failed with infinite RLS recursion (tasks_update →
  task_assignments → tasks); a definer `is_task_assignee()` replaces the
  subquery. Known limits: deleting a desktop project does not delete its cloud
  copy; there is no "take cloud version" (only keep desktop); a project already
  linked stays in the workspace it was first pushed to.
- 2026-11-27: W20. Two §8 gaps were left after W16's clarifying questions: the
  brief's reference URLs were never looked at, and runs started with no idea of
  what they would cost. When a brief contains http(s) URLs, up to two are now
  fetched before planning (10 s timeout each); title, description and readable
  text become a background block in the planner prompt next to stored memory. A
  failed fetch is logged and planning continues; the gate never blocks a run
  (setting "Research reference URLs", on by default). After planning, the plan
  note carries a cost estimate built from what this studio's past tasks really
  cost per role (sessions joined to tasks); roles with no history are named as
  unknown instead of priced, and a studio with no history gets no estimate at
  all — real spend still shows in Analytics when the run finishes. New files:
  `src/main/orchestration/urlResearch.ts`, `src/main/orchestration/costEstimate.ts`,
  `tests/urlResearch.test.ts` (7), `tests/costEstimate.test.ts` (3).
- 2026-11-27: W19. Reconciled FEATURE_STATUS with the code: "Fallback models"
  and "Intelligent model routing" were stale (W1 shipped capability profiles and
  a fallback chain that escalates a failed task); both are now ✅. The other
  🟡/❌ entries were checked and still hold. Added message edit / regenerate to
  the planning chat: `chatSend` takes an optional `replaceFrom` owner-message id,
  and `Store.rewindChat` deletes that message and every later turn in the same
  session (refused while a reply is streaming, or for a message outside the
  active session). Edit loads the text into the composer with a Cancel banner;
  Regenerate resends the last owner turn. Known limits: old turns are discarded,
  not branched; images attached to the original message are not resent. The UI
  was typechecked and built but not clicked through (needs a signed-in session).
- 2026-11-27: W26. Workflow and provider manifests (§26). `src/shared/manifests.ts`
  validates both formats with the same strictness as the agent manifest: exact
  field sets, size caps (100 workflows / 50 providers per file, 200 nodes, 400
  edges), node kinds limited to the 14 real workflow steps, edge endpoints must
  reference known node ids, schedule minutes clamped to 0-43200. Provider
  manifests never carry keys: the parser refuses `apiKey`/`key` with a message
  telling the owner to enter the key in Settings after import. IPC adds
  `workflow:export/import` and `provider:export/import`; main handlers mirror the
  agent ones (2 MB file cap, JSON parse errors surfaced) and imports arrive
  switched off (workflows) or keyless (providers). The Workflows panel gets
  Export / Import buttons next to the template picker; Settings › Engines gets
  Export providers / Import providers. Known limits: workflow imports always
  arrive disabled and lose their project link (manifests carry no project ids);
  exported providers keep their model list but never their key.
- 2026-11-27: W27. Two Phase 3 gaps closed. Reusable templates: a global
  `chat_templates` table (SQLite migration 17) with a Templates picker in the
  planning composer; "Save current draft as template" names it from the draft's
  first line, picking a template inserts its text into the composer, and the
  trash icon deletes it. Templates are shared across projects on purpose (a
  good brief opener follows you around). Conversation export: "Export transcript"
  above the composer writes the active session to Markdown via a save dialog,
  one `## You` / `## Assistant (model)` heading per turn, `## Session N` title
  when the session has none; empty sessions refuse to export. Known limits: the
  picker lists every template with no search (fine at personal scale), and
  export saves only the active session (per-session export lives in the sidebar
  later if wanted). The UI was typechecked and tested at the store/IPC level
  but not clicked through (needs a signed-in session).
- 2026-11-27: W28. xAI (Grok) and Groq are registered hosted providers:
  `api-xai` (https://api.x.ai/v1) and `api-groq` (https://api.groq.com/openai/v1)
  in `ENGINE_ENDPOINTS`, labelled in `ENGINE_LABELS`, with `XAI_API_KEY` /
  `GROQ_API_KEY` as credential env fallbacks. Both speak the OpenAI chat
  protocol, so they stream through the existing OpenAI-compatible adapter with
  no new code; they appear in Settings > Engines, model discovery, routing and
  the pickers automatically. Known limit: live calls were not run (needs real
  API keys); the adapter path is identical to DeepSeek/Mistral, which do run.
- 2026-11-27: W29. The sandboxed browser is no longer one page per window.
  Each tab is its own sandboxed BrowserWindow in the same session, with only
  the active one visible. Steps gained `tab new`, `tab <n>` (1 to 12) and
  `tab close` (the last tab refuses to close); goto/click/type/screenshot and
  friends always act on the active tab. Links that open new windows
  (target=_blank, window.open) now open a background tab in the same session
  instead of navigating the current page away, and the running tab keeps focus.
  Closing a tab re-points the active tab and re-shows it. Known limits: the
  live watch window shows one tab at a time (switch with `tab <n>`); tab state
  is per run, not persisted between runs; only the parsing is covered by tests
  (driving real windows needs the app running).
- 2026-11-27: W30. The three main panels are drag-resizable: the app sidebar
  (200 to 480 px), the code workspace sidebar (180 to 520 px) and the editor's
  bottom panel (120 px up to the window minus 180 px, so it can never swallow
  the editor). Drag the edge, or focus it and use the arrow keys; double-click
  resets to the CSS default. New `src/renderer/src/components/Resize.tsx`
  exposes `useDragSize` (pointer drag with body-wide capture, keyboard nudges
  in 24 px steps, persisted per panel in localStorage under `ventriee.resize.*`
  and re-clamped to the current bounds on load) and `ResizeHandle`, a
  role=separator element labelled for screen readers. Sizes flow into the
  existing grids as CSS custom properties (`--shell-side-w`, `--code-side-w`,
  `--code-panel-h`), so every layout variant (three-column preview, narrow
  window, no-sidebar shell) keeps working with its old fallback when a panel
  was never resized. Handles are hidden when their panel is hidden (no-sidebar
  shell, closed bottom panel). `tests/resize.test.ts` (3 tests) covers the
  clamp, the CSS-variable helper and the handle markup; both tsconfigs and the
  full vitest run are green.
- 2026-11-27: W31. The accent colour is now owner-settable from Settings →
  Appearance instead of a CSS variable only the code could change. The choice
  is stored as `settings.accent` (#abc to #rrggbbaa hex, empty for the theme's
  own accent) and validated on the main side by `normaliseAccent`, so a stray
  value can never reach the style layer. App applies it by setting `--accent`
  on the document root, above built-in dark/light and plugin themes alike: the
  derived `--accent-soft/-faint/-glow` mixes keep working automatically because
  they are computed from `--accent`. A small palette of eight presets, a custom
  colour picker and a Reset chip cover the UI. `tests/accent.test.ts` (3 tests)
  covers validation and the preset list; both tsconfigs and the full vitest run
  are green.
- 2026-11-27: W32. Workflows can now start from GitHub events. A Start step
  gains two trigger kinds: `github_pr` fires when the project's open-PR list
  changes (new, closed or updated PR), `github_ci` fires when a GitHub Actions
  run fails. Both are polled on the existing 30-second scheduler tick through
  the owner's own `gh` CLI login, one `gh pr list` / `gh run list` call per
  interested project, so no extra credentials and no webhooks. The payload is
  reduced to a change signature: PRs by number and updatedAt, CI by the ids of
  failed runs only, which means a run that stays red does not re-fire on every
  tick, but a second failure does. Empty results (gh missing, signed out, no
  GitHub remote) and the first observation never fire, mirroring how the git
  commit trigger treats its baseline. The digest text ("GitHub PRs open now",
  "GitHub Actions failures" with ids and titles) becomes the workflow input, so
  an If step can branch on it and an AI step can summarise it. The Workflows
  panel lists both options and, like the file/git/run triggers, requires a
  project before the trigger can watch anything. Tests for both digests and the
  new trigger kinds were added to `tests/workflows.test.ts` (13 tests total);
  both tsconfigs and the full vitest run are green.
- 2026-11-27: W33. The main window now runs inside the Chromium sandbox
  (`sandbox: true`), closing the last open item from the security review. The
  gate was the preload: sandboxed renderers cannot use the ESM loader, so a
  preload must be CommonJS. Our preload only ever touched `contextBridge` and
  `ipcRenderer` (its other imports are TypeScript types, erased at build time),
  so the electron-vite preload build was switched to emit `index.cjs`, and the
  window's `webPreferences` point at the new file. `contextIsolation` stays on
  and `nodeIntegration` stays off, so the narrow `window.ventriee` bridge is
  unchanged for the renderer. The automation browser window was already
  sandboxed with no preload. Checked with a full `npm run build` (the CJS
  preload lands in `out/preload/`) and both tsconfigs plus the whole vitest run
  are green; the only risk left is a packaged-installer smoke test, which needs
  a Windows signing environment and is listed in the wrap-up.
- 2026-11-27: W34. A phone can now address a desktop project by its cloud id.
  Cloud sync already stored the cloud project id for every mirrored local
  project in its `cloud_sync` table, so the fix needed no schema change:
  `resolveRemoteProject` first tries the local id, then the linked cloud id
  (joined in by the main process from that table), then a unique exact name, in
  that order. A phone sending the cloud id of a linked project now reaches the
  right desktop project even when several projects share a name; an ambiguous
  link (two local projects joined to the same cloud row) is refused rather
  than guessed, as is an unknown id. Unlinked projects keep working exactly as
  before, so this is purely additive. Two new cases in `tests/remote.test.ts`
  cover the cloud-id match and the ambiguity refusal; both tsconfigs and the
  full vitest run are green.
- 2026-11-27: W35. Local model profiles now come from Ollama itself instead of
  the model name alone. When the model list is built, every Ollama model gets a
  5-second `/api/show` probe; a failure or a server that does not answer is
  ignored and the name-based guess stands. When the probe answers, the reported
  parameter size and context length ride on `ModelOption.paramsB` /
  `contextLength` and drive the capability profile: 70b and above counts as a
  strong model, 8b and below as fast, and the real context window replaces the
  guessed one. This fixes the audit finding that all local models tied because
  Ollama names like `llama3.1:latest` carry no size hint. A reported size
  always outranks the name, so a 70b model named without "70b" is no longer
  treated as a 7b one. `tests/routing.test.ts` (+1) covers strong, fast,
  mid-size and unreported sizes; both tsconfigs and the full vitest run are
  green.
- 2026-11-27: W36. Scoped device grants per project (FINAL_AUDIT #6). Until now
  a device grant authorized the grantee against every project on the device.
  Migration 0007 adds `device_grants.project_id`: null keeps the old whole-device
  meaning (existing rows untouched), a uuid limits the grant to that cloud
  project. `can_control_device` takes the target project and the commands_insert
  policy passes `payload.projectId`; a missing or non-uuid project id fails
  closed (only a whole-device grant or ownership authorizes it). Enforcement
  stays in RLS, so every client (desktop, web, mobile) is covered by the same
  rule. `CloudClient.grantDevice` accepts an optional `projectId`; the desktop
  UI does not yet offer a project picker when granting. Proven on PGlite: the
  granted project enqueues, another project and an unnamed target are refused.
- 2026-11-27: W37. Stemmed lexical retrieval (FINAL_AUDIT #10). The engine was
  BM25 over exact tokens, so inflected queries missed: "git commit staging"
  ranked `plugins.ts` above `git.ts` because the code says "stage"/"commit".
  The shared tokenizer now applies a light suffix stemmer (ing/ed/s/e and a
  doubled final consonant, each above a length floor so short tokens survive)
  identically to the index and query sides; INDEX_VERSION is bumped 1 -> 2 so
  existing indexes rebuild once. Known limit: this fixes inflection, not
  synonyms ("commit code changes" still will not find `git.ts`); that needs
  embeddings, which stay out of scope for the dependency-free engine.
- 2026-11-27: W38. Forgot-password on the web dashboard (FINAL_AUDIT #7, client
  half). "Forgot password?" on the sign-in card switches to a reset mode: one
  email field, a Supabase `resetPasswordForEmail` send with the app origin as
  the redirect, and a confirmation state with a back link. Supabase delivers
  the email and hosts the update form; no server code is involved, so this
  works with the public key. Email invitations remain open: adding a user by
  email needs an Edge Function holding the service key, which cannot ship from
  the client. The reset flow was typechecked and built but not exercised with
  a real inbox (needs a configured Supabase project).
- 2026-11-27: Integration of PRs #54-#70 onto `integration/w20-w38` (merges
  #54..#70, HEAD e553cd1) plus a per-PR bug review. Proof every PR's added
  lines survive the merge: 17/17 OK. Gates: node+web tsc clean, vitest 525
  passed/1 skipped, desktop + web builds green, mobile typecheck + 17 tests
  green. Windows installer built (Ventriee-Studios-0.3.7-setup.exe + portable);
  the packaged app launches, restores the session, and writes nothing to the
  error log. Review fixes committed (7953aee): OrgPicker now re-reads the
  workspace every 15 s and on focus with an unknown-workspace fallback;
  URL-research blocks are explicitly framed as untrusted background, never
  instructions (regression test added); accent validation rejects 5/7-digit
  hex; `checkEventTriggers` is re-entrancy guarded so a hung `gh` call cannot
  double-fire triggers; remote project resolution filters cloud_sync links by
  the signed-in user; W30 drag handles align with the 220px narrow-layout
  sidebar and `.shell` is a positioning context.
- 2026-11-27: Review fixes continued (bf5698d, bca00c4). W35: ollamaShow now
  calls the native `/api/show` root instead of the `/v1` compat layer (the old
  URL 404ed and every model silently fell back to name guesses; regression
  test pins the URL). W38 web: a recovery link now lands on a set-new-password
  screen (ResetPassword.tsx, PASSWORD_RECOVERY event) instead of silently
  signing the user in with the old password still valid. W26: manifest edge
  ids append the branch/case so two edges between the same pair cannot collide
  (deleting one branch no longer deletes both), oversized node/edge lists are
  rejected instead of silently truncated, and provider manifests accept only
  hosted engines (api-custom plus KEYED_API_ENGINES). W29: tab close splices
  the tab out synchronously and destroys the window, so the next step cannot
  hit a dying window. W27: canceling the export dialog no longer toasts
  success, and exporting a fresh project no longer leaves a stray empty
  session. W36: the CloudClient interface gained the projectId field the
  implementation already had. Gates after all fixes: both tsc clean, vitest
  526 passed/1 skipped, desktop + web builds green, web tests 2 passed.





## 2026-11-28 — W45 router fix (branch w45-router-fix)
- Context: a high-difficulty task was routed to granite3.2-vision:2b (a 2B
  vision model) and burned three retries with no files written.
- Fix in `src/shared/routing.ts`: parameter sizes are now parsed from model
  names (2b, 500M, 22m) via `paramsFromName`; non-chat models (guard, embed,
  rerank, whisper, tts, moderation, image, audio) are never routed; small
  vision-only models (<=4B: vision, moondream, smolvlm, vl) score as
  non-coders; hard or code-role tasks drop models under 7B
  (`CODING_FLOOR_B`) whenever a bigger or unknown-size model exists; CLI
  engines stay routable on their provider default with a strong profile.
- Fail fast: when only tiny models remain for a hard task, `routeModels`
  throws `NO_MODEL_ERROR`; `runTask` parks the task as `blocked` with the
  guidance message instead of burning retries, and the Settings routing
  preview shows the reason instead of crashing.
- Tests: `tests/routing.test.ts` gained the hotel reproduction (tiny vision
  pool loses to any strong model), the prompt-guard exclusion, name-size
  parsing, CLI default-model routability, floor behavior, and the fail-fast
  error.
- Gates: node + web tsc clean, vitest 548 passed / 1 skipped, desktop and web
  builds green, web tests 5 passed.

## 2026-11-28 — W46 intent-aware planning chat (branch w46-intent-clarify)
- `src/main/orchestration/intent.ts`: classifies each owner message as prototype / feature /
  fix / question. One cheap model call (30s timeout) with a local heuristic
  fallback (`guessIntent`) when the call fails or returns nothing.
- `PlanningService.sendChat` appends an intent-specific protocol to the chat
  system prompt when `clarifyBrief` is on: prototype/feature get 3-5 focused
  questions (one message, numbered, each with a proposed default) followed by
  a "Here's what I'll do" card (goal / scope / out of scope / done means);
  fix gets reproduction-first, no redesign; question gets a direct answer.
- Tests: `tests/intent.test.ts` covers reply parsing, heuristic guessing,
  model-first classification, failure fallback, and per-intent protocols.
- Gates: node + web tsc clean, vitest 547 passed / 1 skipped, desktop and web
  builds green.
 w46-intent-clarify

## 2026-11-28 — W47 stack picker (branch w47-stack-picker)
- `src/shared/stacks.ts`: three presets (Next.js app; React + Express API
  server; simple static website), each with frontend / backend / database /
  styling / tests, all fields editable; `normalizeStack` fills gaps and clamps
  input, `stackToAnswer` serializes the pick.
- Simple mode shows a "Build it with" card between the plan and "Approve &
  build": preset buttons plus an editable details panel. The pick rides into
  the brief as a clarification answer on assign, so nothing builds until the
  owner presses Approve & build. No IPC or schema changes.
- Tests: `tests/stacks.test.ts` (preset completeness, normalize/clamp,
  answer serialization).
- Gates: node + web tsc clean, vitest 545 passed / 1 skipped, desktop and web
  builds green.
 w47-stack-picker

## 2026-11-28 — W48 planner review of failed attempts (branch w48-planner-review)
- `src/main/orchestration/plannerReview.ts`: when a task is reworked or a QA/evidence check
  fails, the planner model reviews the acceptance criteria against the
  evidence and writes specific fixer notes ("Planner follow-up: ...") that
  lead the next attempt. REVIEW_SYSTEM forbids approving; notes only exist
  for rework (`reviewNotes`); any planner error returns null so the loop
  never blocks on the reviewer.
- `orchestrator.ts`: difficulty escalates to `high` from the third attempt
  (routing floor applies), `plannerFollowUp` runs before the task prompt on
  evidence-failure and visual-QA rework paths, and the worker prompt carries
  the notes so the retry is specific, not a blind rerun.
- Tests: `tests/plannerReview.test.ts` covers the review ask, follow-up
  parsing (fences, minimum length, cap), notes gating, and a fail-then-succeed
  worker simulation.
- Gates: node + web tsc clean, vitest 547 passed / 1 skipped, desktop and web
  builds green.
 w48-planner-review

## 2026-11-28 — W49 outcome report (branch w49-outcome-report)
- `src/main/orchestration/outcome.ts`: `outcomeReport` builds the owner-facing end-of-run
  message: the run verdict (complete / failed with titles / paused), what was
  built (done task titles, capped at 6 with a "+N more"), where to see it
  (preview URL when one is live, otherwise the project folder), and skipped
  items.
- `executeJob` now sends that report instead of three hardcoded one-liners;
  the stopped state is reported distinctly. Paused wording unchanged.
- Tests: `tests/outcome.test.ts` (clean run, failures first, cap + no-preview
  omission, paused + skipped).
- Gates: node + web tsc clean, vitest 546 passed / 1 skipped, desktop and web
  builds green.
 w49-outcome-report

## 2026-11-28 — W45-W49 integration review fixes (integration/w45-w49, 0b9c500)
- Self-review of the integration diff found and fixed: a routing failure in
  runTask leaked the runner entry (queue then skipped the agent forever) and
  parked the task as `blocked`, which dependency promotion would re-run
  futilely; it now cleans up and marks the task `failed` with the reason.
- A stopped run reported "Run complete"; it now says it stopped early.
- A routing failure in assignPrompt aborted the whole assignment; it now
  falls back to the agent's own config.
- Unknown-size vision-only models (moondream2) escaped the 7B floor; unknown
  size now counts as strong only for non-vision models.
- The planner follow-up no longer runs at attempts >= 3.
- guessIntent: question detection wins over the tightened prototype pattern
  ("Why is the build slow?" is a question, not a build order).
- Regression tests added for stopped-run wording, the moondream floor, and
  the intent reorder. Gates: tsc clean, vitest 567/1, builds green, CI green.

## Factory (autonomous loop)

This section is owned by the factory loop. It appends one entry per round and never
rewrites the workstream history above it. Live status: `docs/archive/FACTORY_STATUS.md`.

### Round 1 — 2026-11-29 — audit + legal/compliance risk review (Part 17)

- Part 1 audit written: `docs/archive/CODEBASE_AUDIT.md`, `docs/VENTRIEE_VISION.md`,
  `docs/MASTER_ARCHITECTURE.md`, `docs/archive/IMPLEMENTATION_ROADMAP.md`. The audit
  corrects two stale claims in `ARCHITECTURE.md` (213 IPC handlers, not 400+;
  the Supabase cloud client exists).
- Legal and compliance risk review department: `src/shared/compliance.ts`
  screens licensing, privacy, consent, third-party assets and fonts, payment
  terms, trademark symbols and accessibility, with evidence, risk, corrective
  action and a `legalJudgement` flag. `src/main/checks/complianceScan.ts` is the only
  disk-touching part and reuses `collectFiles`. Panel, IPC and a per-run
  reviewer digest are wired.
- The screen states its own limits in every report: it is not legal advice, and a
  clean result is not a compliance claim.
- Gates: both tsc configs clean, vitest 601 passed / 1 skipped, 27 new tests (24 unit + 3 filesystem).

### Round 2 — 2026-11-29 — creative media provider adapters (Part 12)

- `src/shared/media.ts` defines the provider-agnostic media contract: modalities,
  capability (aspect ratios, pixel limits, duration range, published price), a job
  request/result, and the adapter registry in fallback order.
- `checkMediaJob` refuses a job before any request: wrong modality, unsupported ratio,
  oversized output, out-of-range duration, or a missing key named explicitly. Every
  adapter considered is reported with its reason, so a refusal is never a mystery.
- One adapter's HTTP request is implemented for real: OpenAI images (`gpt-image-1`) via
  an injectable `fetch` and an injectable writer. Luma and Runway are registered as
  `produces: false` with their real reason (create-then-poll video is not written yet).
  No video, audio or 3D capability is claimed.
- `runMediaJob` is check -> brief -> produce. `mediaBrief` is the dry run: brief and
  decision, no network call, no file. The output path is validated inside the project
  before the paid request. Generation sits behind the existing spending cap.
- IPC `media:providers`, `media:brief`, `media:generate`; preload methods; `MediaPanel`
  in the launcher showing each provider's real capability and configured state.
- Gates: both tsc configs clean, vitest 625 passed / 1 skipped, 24 new tests
  (14 contract + 10 adapter/writer).

### Round 3 — 2026-11-29 — jurisdiction-aware compliance rules (Part 17)

- `shared/compliance.ts` now knows where the owner operates. `Jurisdiction` covers EU/EEA,
  UK, US-California, US-federal and elsewhere; the value is stored per project and
  validated on write and on read, so a hand-edited or newer value reads as unset.
- Findings may carry `appliesIn` and `sources` (name + URL). Eight rules cite their real
  primary text: GNU licence pages, GDPR, ePrivacy, PECR, CCPA, the Consumer Rights
  Directive, the UK Consumer Contracts Regulations and WCAG 2.2. Rules that are practice
  questions (claims, trademark, fonts, third-party assets) carry no citation, and the panel
  says so rather than inventing a statute.
- Findings for another regime are listed separately as "not applicable where you operate",
  never dropped. Unset, or "elsewhere", filters nothing at all. The report states how many
  were set aside and for where; nothing claims a use is lawful.
- `CompliancePanel` gained a place picker that rescans and re-groups, a collapsed
  set-aside section, and source links that open in the browser.
- Tests: `tests/compliance-jurisdiction.test.ts` (15), `tests/project-jurisdiction.test.ts`
  (4). Gates: both tsc configs clean, vitest 644 passed / 1 skipped.

### Round 4 — 2026-11-29 — runtime accessibility audit (Part 15/16, R10)

- `src/shared/a11y.ts`: the decision half, pure and dependency-free. Six rules over a page
  snapshot: interactive elements with no accessible name (WCAG 2.4.4 links, 4.1.2 controls),
  form fields with no label (3.3.2), `<img>` with no alt attribute at all (1.1.1), empty
  headings and skipped heading levels (1.3.1, advisory where it is only a jump), a page with
  no `lang` (3.1.1), and text contrast (1.4.3 AA) computed from the colours the browser
  actually painted.
- Accessible names follow HTML-AAM order for the subset that can be checked: aria-labelledby,
  aria-label, native name (input submit value, img alt, element text), then title. Form
  fields are reported under the label rule only, so one defect is not counted twice.
- Contrast is real maths: `parseColor`, source-over `composite`, WCAG relative luminance, the
  4.5 / 3 / 7 thresholds, and the 24px or 18.66px-bold large-text rule. Text over an image,
  a gradient or an unparseable colour is counted as unmeasured, never as passing.
- `src/main/checks/a11yAudit.ts` opens the running preview in the existing sandboxed browser and
  injects `WALK`, a read-only DOM walk. `BrowserAutomation.evaluate` is the one new method
  (page-context JSON). Nothing is fetched outside the browser and nothing is written.
- `runA11yAudit` never throws: no preview, an unreachable page and an unreadable payload each
  come back as `ran: false` with the reason, so a non-audit can never look like a pass.
- Wired as IPC `a11y:audit` + preload method, into the orchestrator as reviewer evidence for
  frontend deliverables (`a11yDigest`, capped at 10 lines, never a gate), and into
  `CompliancePanel` as a "Audit rendered page" button, since it is the same kind of screen.
- Tests: `tests/a11y.test.ts` (29) and `tests/a11y-audit.test.ts` (6), 35 together. They
  caught one real bug: a field with no name was reported twice (name and label). Gates: both
  tsc configs clean, vitest 679 passed / 1 skipped.

### Round 5 — 2026-11-29 — pre-run cost forecast (R11)

- `src/main/orchestration/costEstimate.ts` now owns the one pricing rule the app uses: `forecastPlan` sums
  one task per planned role at that role's measured average cost, read from real sessions
  (`store.roleCostStats()`, joining `sessions.costUsd` to `tasks.role`). No rate table is
  invented, because no provider in this repo publishes per-token prices; a model carries a
  `free` flag, not a rate.
- Unknown stays unknown. A role with no history is named in `unknownRoles` and left out of the
  total; when nothing is priced, `estimatedUsd` is `null` and the card says so. `$0.00` is
  never printed as a stand-in for "no idea". Totals and cap comparisons are done in cents, so
  float drift cannot decide a refusal.
- Hard stop before dispatch on all three paths (`executeJob`, `executeAssignedJob`, manual
  `assignPrompt`): an over-budget plan queues nothing, the job is marked failed with the
  reason, and an unread blocker message explains it in dollars. Equality passes (spending
  exactly what is left is allowed) and a cap of 0 still means off. Unknown tasks are never
  used to prove an overshoot, and the existing per-task cap check in `runQueue` still applies.
- `src/main/orchestration/spend.ts` gained `headroom(...)` so the gate and the preview read the same caps
  and the same spend rather than each computing it.
- Shown before the owner commits: IPC `run:forecast` + preload `costForecast(projectId,
  roles)`, read-only and network-free, in `SimpleMode`'s plan card and `AssignDialog` (which
  also disables and relabels the assign button to "Over budget"). Dispatch re-costs the real
  plan, so the card is a labelled preview.
- Forecast vs actual is recorded, which is what makes the estimate checkable:
  `forecastVsActual` sums the new `store.taskCost(taskId)` and prints "Cost: forecast ~$X,
  actual $Y" in the outcome report. When no engine reported a cost it says the actual is
  unknown rather than zero; when the forecast itself was unknown the line is omitted.
- Tests: `tests/cost-forecast.test.ts` (11) and `tests/orchestrator-forecast.test.ts` (7)
  against a real store, plus 2 new cases in `tests/outcome.test.ts`. They caught a real bug:
  a $1.20 forecast against $1.20 left was refused by floating-point drift. Gates: both tsc
  configs clean, vitest 699 passed / 1 skipped.

### Round 6 — 2026-11-29 — autopilot: one message to a build (R12)

- The owner's R12 to R21 block is now the live queue. R12 landed whole, in its four steps.
- `src/main/orchestration/autopilot.ts` is a sequencer, not a second pipeline: clarify, createPrompt,
  enhance, assign, with `report(stage)` after each finished stage and an injected dependency
  per step. It never throws. Questions stop the run and carry the staged brief, so an answer
  resumes the same text; a failure stops with its stage and the stages that already ran.
- `autopilotAction(guessIntent(text))` gates the run: a question is answered in chat and
  never planned, a fix report is briefed as a repair of the existing project rather than a
  rebuild, everything else is a build.
- IPC `autopilot:run` reuses the same named functions as the existing clarify/prompt/enhance/
  assign handlers, behind `capCheck`, and ends in the orchestrator's own assign path, so the
  existing cost forecast and budget refusal still apply before anything is queued.
- Setting `autopilot` is on by default with a Switch in Settings. Simple mode and the
  developer Workspace both run the chain from the composer; the six-step bar collapses to one
  line ("Step 3 of 6: Improving it"); a stopped run shows its questions and answering resumes.
- Tests: `tests/autopilot.test.ts` (15) and `tests/autopilot-setting.test.ts` (3). Gates: both
  tsc configs clean, vitest 717 passed / 1 skipped.
- Known limit: a stopped run is renderer state, so closing the window mid-flight loses it.
  Re-asking reproduces the same brief from the stored chat.

### Round 7 — 2026-11-29 — dynamic team per project (R13)

- The plan now decides the roster, not only the seed catalogue. The planner answer accepts a
  `team` array; `src/main/orchestration/team.ts` validates it (`checkTeam`): role key must be a slug, never
  the orchestrator, never a role the project already has, at least one real instruction line,
  tier limited to low/medium/high, skills limited to installed ids, at most 4 new roles.
  Anything doubtful is dropped rather than guessed.
- `parsePlanAnswer` validates the team first and lets a task name one of those new roles, so
  a brief that needs a payments or legal specialist can actually be scheduled on one. A role
  that is neither existing nor declared still normalises to a real one, as before.
- `persistPlan` hires declared members before scheduling: a real `agents` row on the project,
  on the owner's orchestrator engine/model, with the member's instructions, skills and
  reasoning effort. The agent catalogue is not touched: a one-off need does not become a
  permanent template the owner never asked for. A role the owner disabled is never revived.
- `writesCode` now answers for plan-hired roles too, from a per-project record, so evidence
  checking, worktree isolation and path claims behave the same after a restart. An unknown
  role is treated as a writer, which is the safe default because its deliverable is checked.
- The owner note names who was hired, so a team change is never silent.
- Tests: `tests/dynamic-team.test.ts` (10: validation, plan parsing, hiring, restart memory,
  disabled role). Gates: both tsc configs clean, vitest 728 passed / 1 skipped.

### Round 8 — 2026-11-29 — prompt improvement at every hop (R14)

- Every task prompt the orchestrator dispatches now goes through one improvement step
  (`src/main/orchestration/promptImprove.ts`). The owner's requirement and acceptance criteria stay in the
  prompt verbatim; the improvement is an extra block beside them, so a bad rewrite can only
  add instruction and can never delete a requirement.
- Real constraint preservation: the hop extracts the clauses that carry an obligation and
  the literals inside them (identifiers, numbers, `900px`, number words like "three"). A
  rewrite that drops a literal, or keeps under 60% of a clause's own words, gets that clause
  put back under "Constraints carried from the original". A paraphrase that keeps the
  meaning passes. Tests caught two real mistakes here: comparing modality words only flagged
  every paraphrase, and "three" was not treated as a literal.
- The rewrite is capped by its own token budget (default 700, settable), never counting the
  verbatim requirement. With no optimizer model configured, or on any engine failure, a
  local pass restates the constraints instead, so the hop works with no paid call at all.
- Wired into `runTask`, the single place a dispatched prompt is built, so planner and manual
  assignment paths both get it. With the setting off the prompt is byte-identical to before.
  Each hop writes one run-log line naming the source, the token count, obligations kept and
  restored, and why no model rewrite happened.
- Settings: "Improve every task prompt" (on by default, older settings rows read as on) and
  the budget, in the Prompt optimizer section.
- Tests: `tests/prompt-improve.test.ts` (17) and `tests/orchestrator-improve.test.ts` (3, the
  real dispatch path with a faked engine). Gates: both tsc configs clean, vitest 748 passed
  / 1 skipped.

### Round 9 — 2026-11-29 — the context compiler (R15)

- One package per dispatch (`src/main/orchestration/context.ts`). Before a worker is called, the task,
  ranked memory, the skills that fit, and the code the index judged relevant are assembled
  once, cut to one token budget, and handed over as a single labelled block. `compileContext`
  is pure: it returns text, the kept skills, per-section token counts, the names it dropped and
  an `overBudget` flag, so the decision is testable without a store or a model.
- Order is need, not convenience: the task itself (counted, never trimmed, it is the owner's
  own text), then `decisions.md` / `architecture.md`, then other memory, then skills, then
  code. A settled decision outranks a code snippet for the same tokens.
- One hard budget, `settings.contextBudget` (default 6000), editable under Prompt optimizer.
  Missing, zero, negative or non-finite values fall back to the default instead of meaning "no
  cap". A block that only partly fits is trimmed at a whole-line boundary and marked as trimmed
  in the package; under 60 tokens of room it is dropped by name rather than cut to uselessness.
  If the task alone does not fit, nothing else is added and the log says so.
- `contextLine` writes one run-log line per dispatch: tokens of budget, per-section counts,
  and what was left out. A thin prompt is explainable after the fact.
- `IntelligenceEngine.compile` (with its own character budget) became `gather(...)`, which
  returns snippets as parts and leaves the single token budget to the compiler. The unused
  `CompiledContext` type is gone.
- Wired into `runTask`, the one place a dispatched prompt is built, so planner assignment,
  manual assignment and rework all get the same package, and the skills named in the prompt
  are exactly the skills that fit the budget. The routing fallback reuses that prompt, which
  is the point of compiling once per dispatch.
- Tests: `tests/context.test.ts` (7) and `tests/orchestrator-context.test.ts` (3, real store,
  faked engine). Gates: both tsc configs clean, vitest 758 passed / 1 skipped.
- Known limit: snippets are ranked by the existing BM25 index and cut afterwards, so an
  unusually small budget can leave the head of a file rather than its best function. The trim
  notice says so, and the 6000-token default fits six snippets comfortably.

### R16 (round 10): parallel code work in isolated worktrees, checked before merge

- The worktree machinery (one Git worktree per code task, serialized merges, conflicts
  returned for rework, orphan recovery on restart) already existed and is unchanged.
  What was missing was the "runs the checks" half of the roadmap sentence: integration
  merged any work that passed the evidence check, so a task that broke the project's
  typecheck or build landed in the folder the owner and the preview use.
- `src/main/checks/checkGate.ts`: `detectChecks` reads the project's own manifest and returns
  only checks the project already ships (`npm run typecheck`, `npm run build`, `cargo
  check`, `go build`). No check is invented and no dependency is added. A test script is
  deliberately not run here: project suites are often longer than a build, and the gate
  is about not merging broken work, not about re-running QA. An empty or unparseable
  manifest yields no checks rather than a guess.
- `runChecks` runs them in the task's worktree before `integrate`, stops at the first
  failure (later checks repeat the same broken state), and returns every command's
  output. A command that cannot be spawned is a failure, never a pass, and the runner
  spawns through `spawnTool` so Windows `.cmd` shims resolve. A 5-minute cap per check
  kills the child and reports the timeout.
- Orchestrator: the gate runs on `workspace.path` (the worktree), not the project, so the
  project is untouched when a check fails. A failure sets the task to `rework` with the
  output in its review, records the model outcome, and sends the worker the failing
  output plus a planner follow-up when attempts remain. Nothing is merged. A project that
  declares no checks keeps the old behaviour and says so in the run log.
- Tests: `tests/check-gate.test.ts` (7, detection, first-failure stop, thrown runner,
  nothing-to-run) and `tests/orchestrator-checkgate.test.ts` (2, real store + real Git +
  a project whose own script exits 1: `a.txt` stays out of the project, the task is sent
  back, and a passing check merges). Gates: both tsc configs clean, vitest 767 passed /
  1 skipped.
- Known limit: the gate runs typecheck/build only. A project whose only verification is
  its test suite gets no gate here; R18 covers suite-level repair after delivery.

### R17 (round 11): lean-code gate

- `src/main/checks/leanGate.ts` is the bloat screen. It reads what the task actually changed and
  names four things: a copied block of six significant lines, a private declaration
  nothing in the change uses, a dependency added to `package.json` that nothing in the
  change imports, and a change larger than 800 added lines.
- Only duplication blocks. The other three are advisory: a declaration can be called from
  a file outside the diff, a dependency can be imported by one, and a big task is not
  wrong by itself. A false block costs a whole rework round, so a fact the diff cannot
  prove never blocks. That split is the roadmap's "deterministic checks first".
- The diff comes from the workspace's own git: `git diff` for tracked files, and untracked
  files are read whole because a studio-written file is untracked until it is staged and
  staging the owner's work is not the gate's job. Lockfiles, images, fonts, archives,
  minified bundles and `node_modules`/`dist`/`build`/`.coverage` are skipped; the scan is
  capped at 6000 added lines and says when it capped.
- Not a Git repository, a missing workspace, or no text change at all comes back as
  `ran: false` with the reason, never as a silent pass.
- Orchestrator: the gate runs after the evidence check and before the project's own
  integration checks, in the task's worktree, so a blocking finding leaves the project
  untouched. The task goes to `rework` with the findings in its review and the same list
  in the worker's message, plus a planner follow-up when attempts remain. Advisory
  findings are appended to the reviewer's evidence, so a human-judgement call is reviewed
  rather than enforced by a regex.
- Tests: `tests/lean-gate.test.ts` (20: duplication within and across files, window and
  trivial-line boundaries, private vs exported declarations, dependency added/used/
  pre-existing/unparseable manifests, oversize, diff parsing, and a real Git workspace
  for untracked files, a tracked working-tree diff, nothing-to-screen, non-repo, missing
  folder and skipped artifacts) and `tests/orchestrator-leangate.test.ts` (1, real store
  and Git: a duplicated first deliverable is blocked with the finding, the repaired retry
  merges, and the project's working tree stays clean). Gates: both tsc configs clean,
  vitest 788 passed / 1 skipped.
- Known limit: the duplication window is exact text after whitespace collapse, so a copy
  where every identifier was renamed passes. That is a reviewer's call, not a regex's.

### Round 12 — 2026-11-29 — self-repair loop on the built project (R18)

- `src/main/orchestration/repair.ts` is the loop, pure over four ports (`check`, `fix`, `roles`,
  `stopped`) so its logic is testable without a store, Git or Electron. `selfRepair`
  runs the checks, turns every failure into one fix task carrying the failing command
  and its output, dispatches them, and runs the checks **again** to prove the fix.
  `fixed` is a check that failed first and passes last; a check that never ran is not
  a pass.
- Bounded and honest: the round limit (default 3, `selfRepairRounds`) is stated in each
  fix brief so a worker knows it is a bounded repair, not an invitation to redesign.
  A summary names what was fixed, what still fails with its first line of output, and
  why the loop stopped. A stop by the owner queues nothing.
- The gate never touches the check: the brief forbids deleting, skipping or weakening a
  test or changing the command. Visual QA is folded into the same shape by `withVisual`,
  so a broken render is repaired by the same loop rather than a second mechanism, and
  routes to the frontend worker.
- `checkGate.detectChecks` gained a `repair` scope: typecheck, build and the project's
  own test script. The merge gate keeps the old narrower scope, because a suite is often
  longer than a build.
- Orchestrator: `repairProject` runs after `runQueue` in all three dispatch paths
  (startRun, orchestrator-mode assignment, manual assignment) in the **project folder**,
  so it sees what the owner actually has. Fix tasks go through `persistPlan` and
  `runQueue`, so the forecast gate, spending caps, worktree isolation and retry limits
  apply unchanged. The outcome report gained a `repair` line; the run log keeps the full
  account.
- Setting `selfRepair` (on by default, read as `!== false` so an older settings row means
  on) with a Switch in Settings, next to the prompt and context budgets.
- Tests: `tests/repair.test.ts` (22: repair scope, gate naming, evidence shape and cap,
  the forbidden-shortcut wording, attempt counting, worker choice, visual routing and
  fold, the loop's pass/fix/limit/stop/nothing-to-run paths, a throwing check and a
  throwing queue, a nonsense round count, and the summary wording),
  `tests/orchestrator-repair.test.ts` (3, real store, Git and a project whose own test
  script fails: the fix task is queued with the failing output, the project is really
  repaired and the rerun proves it; off means nothing runs; an unfixable check is
  reported as still failing), `tests/repair-setting.test.ts` (4) and 2 in
  `tests/outcome.test.ts`. Gates: both tsc configs clean, vitest 819 passed / 1 skipped.
- Known limit: repair is bounded by `selfRepairRounds`; a project whose failure needs a
  scope change (a missing dependency, a wrong architecture) is reported, not escalated.
  R19 (model escalation) is the next item and is the natural place for the second case.

### Round 13 — 2026-11-29 — model escalation (R19)

- `src/shared/routing.ts`: the tier ladder (`TIER_LADDER`, `nextTier`), the trigger
  (`escalationReason`: two failed verifications, or a reviewer confidence below
  `LOW_CONFIDENCE` = 0.5) and `escalateModels`, which re-ranks the pool and keeps only
  models on the nearest tier strictly above the one that failed. The failed model is never
  retried. At the top of the ladder, or when nothing higher exists, the strongest other
  ranked model is used and the log says exactly that instead of claiming a climb. The
  ladder is the profile's `costTier`, which the owner already overrides per model, so no
  model brand is hardcoded.
- `src/main/orchestration/review.ts`: the reviewer may state `confidence` in its JSON verdict (number
  or numeric string, 0-1). Out of range, absent or unparseable reads as "did not say",
  never as low. Stored per task (`tasks.reviewConfidence`, migration plus store read and
  write).
- `src/main/orchestration/orchestrator.ts`: `runTask` computes the trigger before routing. An escalated
  retry gets the tier-up chain; every escalation writes one `escalation` run-log line
  naming the model, both tiers and the reason, so it is recorded rather than silent.
  Ordinary first attempts keep the previous routing.
- Tests: `tests/escalation.test.ts` (14, contract: triggers, ladder steps, one-tier-not-
  top movement, no retry of the failed model, the honest top-of-ladder and no-other-model
  wordings, the reviewer-confidence parser) and `tests/orchestrator-escalation.test.ts`
  (3, real store and a scripted endpoint: two failures escalate to the next tier and the
  log records it, a low-confidence review escalates on the first failure, a confident
  first attempt does not escalate). Gates: both tsc configs clean, vitest 836 passed /
  1 skipped.
- Known limit: escalation moves up the *cost* tier, which is the only capability ladder
  the profiles carry. A provider that offers two models on one tier cannot be escalated
  between them by tier; the pool fallback is used instead and says so, and the budget
  caps still stop a paid escalation in `runQueue`.

### Round 14 — 2026-11-29 — relevant skills only, and keeping the interface minimal (R20, R21)

- R20, `src/main/extensions/skillMatch.ts`: `matchSkills` is the one decision about which skills a
  task's worker sees. It scores a skill by its name (a hit worth 3) and its description (a
  hit worth 1), both against the task's title, description and acceptance. A name hit is
  enough on its own; a description hit only counts for a word of six characters or more,
  so a generic "page" or "test" in a playbook blurb cannot attach it to every task. Plurals
  are folded ("integration tests" matches "test-writer"), and function words are ignored.
  `skillBlocked` refuses a skill the owner switched off *or* one the scan rated
  `DO NOT INSTALL` / `CRITICAL`, reading the stored report rather than trusting the flag
  alone. `MANDATORY_SKILLS` is always included, an owner binding helps but never outranks
  a real name match, and the result is capped at `MAX_TASK_SKILLS` (6) best first, so the
  context compiler's token budget keeps the best skill when it has to cut.
- `src/main/orchestration/orchestrator.ts`: `runTask` replaces the old "every skill bound to the worker"
  filter with `matchSkills`. The run log records both halves of the decision: which
  blocked skill was refused and how many installed skills did not match. A skill bound to
  a worker now means "may use", not "use on every task".
- R21, `src/main/checks/backgroundChecks.ts`: `runBackgroundChecks` turns the security scan, the
  compliance screen and the rendered accessibility audit into one block appended to the
  run's chat outcome, so the checks report in the conversation instead of asking the owner
  to open a page. Every stage is isolated: a stage that throws, or an audit with no preview
  to render, is reported as "did not run" with the reason, never as a pass. The detail
  pages stay behind All pages.
- `src/main/orchestration/outcome.ts` gained `checks`; the planned, assigned and manual dispatch paths
  all pass it. The security scan is now cached once per folder per run
  (`Orchestrator.security`), so the reviewer and the outcome read the same report and the
  owner is not billed twice for the walk.
- A manual run previously closed with no outcome message at all; it now reports the same
  way a planned run does.
- Tests: `tests/skill-match.test.ts` (13, contract: name over description, the incidental
  word, plurals, an off skill, a scan-refused skill, CAUTION not blocked, a mandatory
  skill, a bound skill that must still match, a binding that cannot beat a name hit, the
  cap, empty and stop-word-only tasks, a nonsense limit), `tests/orchestrator-skills.test.ts`
  (3, the real dispatch path with a faked engine: the matching playbook is offered and the
  rest withheld with a log line, a switched-off skill is refused and named, and a
  mandatory skill still reaches the worker while the budget still cuts),
  `tests/background-checks.test.ts` (5) and 2 in `tests/outcome.test.ts`, plus
  `tests/minimal-ui.test.ts` (4, reading App.tsx: the dock carries exactly the workspaces,
  Settings and All pages, every panel is behind All pages, and the grid renders from one
  list). Gates: both tsc configs clean, vitest 863 passed / 1 skipped.
- Known limit: matching is word overlap, not embeddings. A skill whose description shares
  no vocabulary with the task is not offered even when it would help; the run log names
  every skill that was skipped, so the owner can see and bind it.

### Round 15 — 2026-11-29 — stop the test suite filling the disk (driver fix)

The driver reported the gates failing. Both typechecks were clean; `vitest run` failed 39
files with `No space left on device`. The cause was not a broken test but the suite's own
fixtures: every test makes an `mkdtempSync(join(tmpdir(), 'ventriee-…'))` folder and nothing
deletes it, so 25,466 folders and about 13 GB had accumulated in the shared system temp and
`C:` was 100% full with 960 KB free. Git and npm then failed mid-suite.

- `tests/globalSetup.ts`, wired as `globalSetup` in `vitest.config.ts`: at the start of each
  run it deletes `ventriee-*` folders in the system temp older than 30 minutes, so a run in
  progress is never touched and the fixture backlog is bounded instead of growing forever.
  Only this repo's own prefix is considered, because the temp folder and `node_modules` are
  shared with other checkouts.
- Fixtures deliberately stay in the real system temp. Moving them into the repo was tried
  first and broke the premise of two honest tests (`worktrees.test.ts` asserts a folder is
  "not a Git repository", `lean-gate.test.ts` asserts it did not run outside one); inside
  the repo both folders are inside a working tree. The product behaviour was correct, so
  the fixtures moved back rather than the assertions being loosened.
- Cost control in the sweep: a stale folder is removed with `rmdirSync` first, which answers
  in 0 ms, and only falls back to `rmSync` on `ENOTEMPTY`. On Windows `rmSync` retries for
  about 100 ms on a directory another process still holds open, and one locked folder per
  terminal test made a naive sweep cost 77 s. It now costs 73 ms. A folder that stays locked
  is skipped, not retried; the next run gets it.
- `tests/temp-sweep.test.ts` (3): a stale fixture is removed, a fresh one is kept, a foreign
  prefix is untouched, and a stale folder with a file inside is still removed.
- Gates after the fix: both tsc configs clean, `vitest run` 141 files passed / 1 skipped,
  866 tests passed / 1 skipped. A run now leaves about 350 folders and 218 MB, which the
  next run sweeps, instead of accumulating without limit.
- Honest limit: the sweep is a timer, not leak-proofing. The underlying pattern (fixtures
  never deleted by the test that made them) is unchanged, and a fixture still in use by a
  process older than 30 minutes would be skipped rather than collected. Fixing the ~140
  call sites was deliberately out of scope for a one-round driver fix.

### Round 16: R22 video adapter, create-then-poll

- `src/main/engines/mediaPoll.ts` is the shared job runner the video and (later) 3D providers use:
  submit once, wait, poll with backoff to a cap, stop on done, failed or a hard deadline.
  All network calls and the clock are injected, so a timeout, a provider failure and a
  stalled job are tested with no real wait. A timeout cancels first so nothing is left
  spending; a failing cancel never hides the real reason, and one unreadable status is
  retried rather than treated as a dead job.
- `src/main/engines/media.ts`: the Luma adapter is real now. `ray-3.2` text-to-video submits to
  `https://agents.lumalabs.ai/v1/generations`, polls `GET /v1/generations/{id}`, then
  downloads the presigned URL, which is fetched without the key because it carries its own
  signature. Duration is the string the endpoint wants (`5s`/`10s`), resolution is mapped
  from the requested height, and `usage.credits_charged` is recorded when reported.
- `src/shared/media.ts`: `luma-video` reports `produces: true` with its real limits
  (six ratios, 5s or 10s, up to 1080p), reads `LUMA_AGENTS_API_KEY`, and a new
  `durationOptionsSec` refuses a 7s request in words instead of silently rounding it.
  `unitCostUsd` stays `null`: Luma bills in credits, not dollars. `withExtension` learned
  `.mp4`, `.webm` and `.glb`.
- `MediaPanel` gained a Seconds field for video and switches the path extension with the
  modality. No new screen (R21 still holds).
- Tests: `tests/media-poll.test.ts` (10) and `tests/media-luma.test.ts` (12). Three real
  defects were caught by them and fixed: backoff started from the 30s initial wait instead
  of the poll interval, `model/gltf-binary` got no `.glb` extension, and a duration refusal
  test had to name the adapter because OpenAI is tried first for a video job.
- Gates: both tsc configs clean, `vitest run` 889 passed / 1 skipped (143 files).
- Honest limits: Luma has no cancel endpoint, only delete, so a timed-out generation is
  reported and left. The live HTTP round trip needs the owner's `LUMA_AGENTS_API_KEY`; the
  transport is tested against a fake.

## Factory round 17: the reported gate failure was the test suite

The driver reported two `AttachConsole failed` errors and a 5000 ms timeout in
`tests/orchestrator-context.test.ts`. It did not reproduce on an idle machine: the named
test finishes in 434 ms across five runs, and the whole suite passed. Both turned out to be
real, and one of them was a product bug.

- **Timeout:** 144 worker processes on 12 cores, each driving a real SQLite file, real Git
  repositories and spawned shells. The 5 s default measured the machine. `vitest.config.ts`
  now sets `testTimeout` and `hookTimeout` to 30 s, which still fails a genuine hang.
  Confirmed green with ten busy-loops pinning every core. `tests/git.test.ts` reached 31.2 s
  at its own 30 s ceiling under the same load, so it now runs at 60 s like the repo's other
  real-Git suites.
- **`AttachConsole failed` was the app, not the tests.** `node-pty` uses the OS ConPTY by
  default; on kill that ConPTY forks `conpty_console_list_agent`, which dies with that error
  on Windows 11 and prints a stack trace. It happened on every real terminal close too.
  `src/main/editor/terminal.ts` now exports `spawnOptions` and sets `useConptyDll: true`, using
  pty's shipped ConPTY, which never forks the helper.
- **Flag checked before adopting:** with the bundled ConPTY a real shell still starts,
  answers a computed command, resizes (read back as 120), and leaks no process
  (`spawned=3 leaked=0` on both paths). Terminal tests went from 17.6 s to 7.6 s.
- **Regression test:** `tests/terminal.test.ts` spawns a child that uses the service's own
  `spawnOptions`, closes the shell and asserts the child's real stderr. It fails when the
  flag is flipped back to `false`. An in-process assertion would have been useless here,
  because the helper writes to the inherited handle rather than `process.stderr`; that was
  found by watching the first version pass without the fix.
- Gates: both tsc configs clean, `vitest run` 890 passed / 1 skipped, also green under 10x
  CPU contention. No roadmap item this round on purpose: the gate had to be green first.

## Factory round 18: R23 second video adapter and Higgsfield

Two providers were registered as "not connected" with invented reasons. Both now have a
request written against their official API, on the R22 create-then-poll runner.

- **Runway** (`runwayVideo`): `POST /v1/text_to_video` with `gen4.5`, poll `GET
  /v1/tasks/{id}`, download `output[0]`. Runway requires an `X-Runway-Version: 2024-11-06`
  header on every call, so it is sent on submit, poll and cancel. gen4.5 accepts only
  `1280:720` and `720:1280`, so the requested ratio picks one of the two instead of
  pretending to honour a 1:1. Duration is 2-10 whole seconds. `DELETE /v1/tasks/{id}` really
  cancels and Runway refunds it, so a timed-out job is stopped rather than left spending.
  `cost.credits` is recorded as reported.
- **Higgsfield** (`higgsfield`): one lifecycle for both modalities. The credential is a key
  id and secret pair sent as `Authorization: Key <id>:<secret>`, so one variable holds both
  and a rejected 401 says so. Images go to `/higgsfield-ai/soul/standard`, video to
  `/bytedance/seedance-2.5/text-to-video`, both polled at `/requests/{id}/status` and
  cancelled at `/requests/{id}/cancel`. Its lifecycle has four terminal states, not two:
  `failed`, `nsfw` and `canceled` are all refusals, and `nsfw` is reported as what it is
  (content moderation) rather than as a generic failure. 403 means an empty balance and
  429 a full queue; both are named instead of surfacing as "request failed".
- **Pricing became honest in two directions.** `MediaCapability.perSecondUsd` plus
  `mediaPriceUsd` price a timed job from a published per-second rate: Runway is 12 credits
  a second at $0.01 a credit, so a 5s clip shows `$0.60` in the brief and the forecast.
  Higgsfield publishes no per-output or per-second dollar rate here, so its price stays
  `null` and prints as unknown, not free. The old `unitCostUsd` path is unchanged.
- **A silent rounding bug was closed.** Every timed provider takes whole seconds, but
  `refusal` only bounded the range, so `4.5s` was accepted and then `Math.round`ed to `5`.
  It is now refused in words. Found while writing the Runway 2-10s test.
- `MediaPanel`'s empty-state text named only OpenAI; it now names the three video
  variables and the `key id:secret` shape Higgsfield needs.
- Tests: `tests/media-runway.test.ts` (15) and `tests/media-higgsfield.test.ts` (16).
  Two existing assertions in `tests/media.test.ts` and `tests/media-adapter.test.ts` were
  updated because the registry now has five adapters rather than three, so `needsKey` lists
  both image providers.
- Gates: both tsc configs clean, `vitest run` 920 passed / 1 skipped (145 files).
- Honest limits: the live HTTP round trip for Runway and Higgsfield is untested, because
  both need the owner's key; the transport is tested against a fake. Runway output URLs
  expire after 24-48 hours, so the download happens inside the same run. Higgsfield cancels
  only a queued request; a running one returns 400, which the runner swallows so the real
  reason survives. The output extension now follows the served `content-type`, because an
  mp4 written as `.png` would make the preview and the browser window disagree.

## Factory round 19: R24 3D assets

A 3D job now runs on the same create-then-poll runner as video, and the build side that
actually reaches the user was finished too.

- **Adapter** (`meshy-3d`): Meshy's documented text-to-3D is two calls, not one. `POST
  /openapi/v2/text-to-3d` with `mode: preview` returns a task id, then a second POST with
  `mode: refine` and `preview_task_id` returns the finished mesh. Both run through
  `createThenPoll`, requesting `target_formats: ['glb']`. `consumed_credits` is summed
  across the two tasks into the reported cost. Cancel is a `DELETE`, which refunds only a
  still-pending task; a running one answers 409 and the runner lets the real reason win.
  `MODEL_TIMING` allows 8 minutes, because refine is much slower than an image.
- **A limit that is refused, not trimmed.** Meshy rejects a prompt over 800 characters.
  `MediaCapability.maxPromptChars` carries that, and the refusal names the limit and the
  length actually sent (including the appended visual direction). Silently cutting the
  prompt would change what the user asked for.
- **The build side.** `src/shared/threeD.ts` gives a code task that wants 3D the real GLB
  paths with measured sizes, a 5 MB budget, a lazy-loading rule, a reduced-motion rule, and
  the note that an unsized canvas renders nothing. With no model in the project it says so
  and names `MESHY_API_KEY` rather than inventing a path. `src/main/orchestration/orchestrator.ts` appends
  that block only for a code-writing role whose task text wants 3D, and logs whether a model
  was found, so a flat page pays no 3D token cost.
- **Visual QA reads the canvas.** A canvas with no size, no context, or a zero-height
  backing buffer is now a reported defect instead of an invisible one. One root cause per
  canvas: a collapsed canvas trivially has no buffer, so listing both adds nothing.
- **A real matcher miss.** A skill named `threejs-webgl` never matched a task saying
  "three.js" because the two spellings scored as different words. `threejs` now folds to
  `three`.
- Tests: `tests/media-meshy.test.ts` (8), `tests/threeD.test.ts` (18),
  `tests/orchestrator-threeD.test.ts` (3), plus updates to the media, skill-match and
  visual-QA suites. The media-adapter test used `3d` as its example of an impossible
  modality; that case moved to `audio` because 3d now works.
- Gates: both tsc configs clean, `vitest run` 953 passed / 1 skipped (148 files).
- Honest limits: no live Meshy call, since it needs the owner's key and spends credits; the
  transport is faked and the request shapes come from Meshy's published v2 docs. Only
  text-to-3D is wired. Image-to-3D is on Meshy's API but no UI path sends a reference image,
  so it is not claimed here.

## Factory round 20: R25 the lean gate blocks bloat instead of guessing

- **The gap R17 left.** Only duplication blocked. An unused declaration, an unimported new
  dependency and an oversized change were advisory, because a diff alone cannot prove a
  declaration or a package is unused: a file outside the diff may legitimately need it.
  Lowering the bar would have been the wrong fix. Supplying the proof was the right one.
- **Read the project, not just the diff.** `leanGate` joins the diff with every text file
  `collectFiles` can read, manifests excluded, so a name that appears only in its own
  declaration really is only in its own declaration. Word-boundary matching, so `total`
  is not counted as used by `subtotal`.
- **What blocks now.** A private declaration nothing in the project names; a dependency
  nothing imports and the task never mentioned; a change more than twice the size
  `DIFFICULTY_LINES` expects for the planner's own estimate (200/400/800 for low/medium/
  high). Exported API never blocks, a private helper another project file calls is not
  even reported, and a package the task asked for is not a finding.
- **What stays advisory, and says why.** With only the diff read (no project text) those
  rules fall back to advisory, and the summary says the project was too large to read
  whole. A false block costs a whole rework round, so the gate never guesses.
- Tests: 15 new in `tests/lean-gate.test.ts`, 1 new in `tests/orchestrator-leangate.test.ts`
  (real Git worktree, real project tree: the orphan helper blocks, nothing merges, the
  repaired retry is what lands). Gates: both tsc configs clean, `vitest run` 965 passed /
  1 skipped.
- Honest limit: no type checker. The shipped TypeScript 7 only offers an LSP-backed API,
  and a language server per task is more machinery than the gate is worth. "Unused" is
  identifier matching, so a name in a string or comment counts as used. That errs towards
  passing bloat, never towards failing working code.

## Factory round 21: R26 skill ranking behind a pluggable scorer

- **What was wrong with word overlap.** R20 counted matches: three for a name hit, one for
  a description hit. That cannot tell a rare word from a common one, so "add a scroll
  animation" scored the same for the skill about scroll pinning and the one that mentions
  animation in passing.
- **One BM25, not two.** `src/main/knowledge/bm25.ts` is now the only implementation of the maths,
  and both the project index and skill matching call it. `stemToken` moved with it, so the
  index and the skill side always tokenise alike. The index's `retrieve` lost its inline
  copy; behaviour is unchanged and its tests still pass.
- **The seam.** `SkillScorer` is `score(task, skills) -> number[]`, with 0 meaning "does
  not fit". Relevance and order sit behind one interface, so a Jev decision model can
  replace the ranker without touching the gate, the cap, the mandatory list or the caller.
  `bm25SkillScorer` is the default.
- **The gate that had to stay.** BM25 alone would attach a playbook on one common word. A
  name hit still always counts, and a description hit still needs a six-letter word,
  measured before stemming. `matchSkills` reports which ranker decided, and the
  orchestrator logs the matched skills beside the refused and unmatched ones.
- **Failure is not a lost skill set.** A scorer that throws, or returns a short or NaN
  array, falls back to BM25 and the log names the ranker that actually decided.
- Tests: `tests/r26-skill-scorer.test.ts` (17). Gates: both tsc configs clean, `vitest run`
  982 passed / 1 skipped.
- Also fixed: `tests/lsp-real.test.ts` failed the full run at 23.5 s while passing alone in
  2.9 s. The binding timeout was `LspServer.request`'s 20 s default, not the test's 90 s
  ceiling: a cold basedpyright indexing under full-suite load exceeded it. Now 30 s, with
  the reason in a comment.
- Honest limit: still lexical. A skill that shares no vocabulary even through the short
  alias table is skipped and named in the log for the owner to bind.

## Factory round 22: R27 self-repair for projects without scripts

- **The gap.** `detectChecks` read `package.json`, `Cargo.toml` and `go.mod` and nothing
  else, so a project the owner built without a manifest (a plain JS page, a Python script,
  a folder of HTML) had no checks at all. The repair loop then said "the project declares no
  checks" and shipped whatever broke. R27 derives checks from what is installed instead.
- **Only what already exists is used.** `derivedChecks` in `src/main/checks/checkGate.ts` asks
  `findExecutable` (the same lookup the rest of the app uses) whether `node` or `python`
  is on this machine, and only checks files the project already contains. Nothing is
  installed, no dependency is added, and no command writes: `python -m py_compile` would
  leave `__pycache__` behind, so the check is an inline `compile()` through `-c`, which is
  the same syntax check without the bytecode file.
- **`tsc --noEmit` when both halves are there.** A `tsconfig.json`/`jsconfig.json` plus the
  project's own installed `typescript` package, run through `node` so the merge gate never
  depends on a global `tsc` version.
- **Plain JS is checked per file, honestly.** `node --check` parses as CommonJS, so a
  `.js` file written with `import`/`export` would be a false failure unless the manifest
  says `"type": "module"`. Those files are skipped and `.mjs`/`.cjs` are always checked.
  Verified against the real runtime: an ESM file in a `"type": "module"` package passes,
  a broken one fails with Node's own message.
- **Merge gate vs repair pass.** The per-file checks are only derived for the post-delivery
  pass (`scope: 'repair'`); the merge gate gets the whole-project `tsc` only, because it
  runs once per code task and 40 process spawns per merge would cost more than it finds.
  Capped at 40 files either way, with the count in the label.
- **Never a silent pass.** With nothing derivable the outcome stays `ran: false, ok: true`
  and the reason now says "and none could be derived from what is installed".
- Tests: `tests/r27-derived-checks.test.ts` (8: tsconfig plus installed compiler only,
  CJS/MJS detection, ESM-by-manifest, the python compile check without py_compile, nothing
  derivable, merge versus repair scope, and a real `node --check` run that really fails).
  `tests/check-gate.test.ts` passes unchanged. Gates: both tsc configs clean, `vitest run`
  990 passed / 1 skipped.
- Honest limits: HTML gets no derived check here. Its render check already exists as the
  preview plus visual QA, folded into the same repair loop by `withVisual`, so the HTML path
  is covered by the page actually being looked at rather than by a parse. A project with a
  manifest but no scripts is derived from as well, which is the common case for a hand-made
  `package.json`.

## Factory round 23: R28 licence checks from real metadata

- **The gap.** The compliance screen's licensing checks read only the project's own
  `package.json`. Every dependency it ships was unchecked, so a GPL or AGPL package inside
  an MIT project (or a package granting no terms at all) was invisible.
- **Metadata, not guesses.** `src/shared/licenses.ts` normalises a real metadata string to
  one id and one class: permissive, weak copyleft (MPL/LGPL/EPL/CDDL), strong copyleft
  (GPL), network copyleft (AGPL). `licenceOf('(MPL-2.0 OR Apache-2.0)')` is Apache-2.0,
  because a dual licence lets the consumer choose the milder branch; `MIT AND SEE LICENSE
  IN x` is unknown, because one branch states nothing. `-only`, `-or-later` and a trailing
  `+` collapse to the same obligation. `UNLICENSED` and `SEE LICENSE IN` stay unknown, never
  permissive.
- **Compared, not merely listed.** `dependencyLicenceFindings` reports only obligations
  stronger than the project's own declared licence, grouped by licence, so forty GPL
  packages behind MIT are one question rather than forty findings. A dependency that
  declares nothing is reported as unknown. When the project's own licence cannot be read,
  weak copyleft is dropped (there is no comparison to make) but strong and network copyleft
  are still raised, because they can force disclosure.
- **The disk half** (`src/main/checks/licenceScan.ts`) reads each package's installed
  `node_modules/*/package.json` (scoped names included, the copy that actually ships),
  falls back to `package-lock.json` for packages not installed, and reads the project's own
  licence from `package.json` or from a `LICENSE` SPDX tag or heading line. It also reports
  a bundled `.woff2`/`.ttf`/`.otf`/`.eot` with no licence file beside it.
- **Wired, not duplicated.** `scanComplianceProject` passes the extra findings into
  `buildComplianceReport`, so the existing panel, jurisdiction split, reviewer digest and
  orchestrator evidence all carry them with no new screen.
- Tests: `tests/r28-licences.test.ts` (25: normalisation, dual and conjunctive expressions,
  unknown stays unknown, severity and citation per class, grouping, the cap, lockfile
  fallback, installed-over-lockfile, LICENSE SPDX tag, LICENSE heading, font beside-file
  licence, an unreadable manifest, and the real dependency tree of this repo).
- Gates: both tsc configs clean, `vitest run` 1015 passed / 1 skipped.
- Honest limits: no licence *text* is read, so a package whose metadata misstates its
  licence is believed; compatibility between two dependencies is not analysed; a licence
  that only appears transitively and is neither installed nor pinned is not seen.

## Factory round 24: R29 US state privacy statutes

Five states were added to the jurisdiction picker, each only where the statute could be
read and cited by section. Virginia, Colorado, Connecticut, Utah and Texas join California.

- **Every citation was checked against the statute text**, not a summary. Virginia § 59.1-577
  (rights) and § 59.1-578 (controller duties) from `law.lis.virginia.gov`; Colorado
  § 6-1-1306 (rights) and § 6-1-1308 (notice) from `colorado.public.law`; Connecticut
  § 42-518 (rights) and § 42-520 (notice) by section in chapter 743jj; Utah § 13-61-201
  (rights) and § 13-61-302 (notice); Texas Bus. & Com. Code § 541.051 (rights) and
  § 541.102 (notice). Connecticut and Utah publish on hosts this machine could not reach, so
  those two URLs were taken from the official statute hosts and confirmed by search snippets
  of the same sections rather than by reading the page.
- **The trap was a shared rule with different triggers.** The missing-notice finding now
  applies in every cited US state as well as the EU/UK, because all six require a notice.
  The new finding is the opt-out duty, which is a US-state rule: tracking with no
  "do not sell or share", opt-out link or Global Privacy Control mention. It is never
  claimed under `us-fed`, where there is no comprehensive statute to cite, and a federal
  owner sees it under the "not applicable where you operate" heading.
- **Nothing was invented for the states not added.** No rule is cited to New York,
  Washington or any other state, and the report's limits now say exactly which six are
  covered and that the revenue/volume thresholds that decide whether a statute applies at
  all are the owner's or a lawyer's question.
- Test: `tests/r29-us-states.test.ts` (9). It pins the picker to the citable set, checks
  every applied state has a distinct HTTPS primary source by section, checks the notice
  rule gained the states while keeping the EU/UK rule, checks the opt-out rule is silent
  for federal, and checks the three real opt-out wordings that clear it.
- Gates: both tsc configs clean, `vitest run` 1024 passed / 1 skipped.
- Honest limits: it reads text, so an opt-out control implemented in a component the scan
  cannot identify as one is missed; a tracker loaded by a tag manager string counts the
  same as one loaded inline; the thresholds are not evaluated.

## Factory round 25: R30 the chat page under autopilot

- **The right column became a component instead of being deleted.** R30 said hide the
  Environment / Development prompt / Assign column while autopilot runs, but hiding it in
  place would have stranded Assign. `components/BuildPanel.tsx` holds the column exactly as
  it was, `Workspace.tsx` renders it inline with autopilot off, and `panels/BuildPage.tsx`
  opens it from All pages, so the control stayed and the chat page got clean.
- **No second grid column left empty.** `.plan.solo` collapses the layout to one centred
  column, and the progress line (`StageStrip`) already collapsed the six-step bar to
  "Step n of 6" under autopilot, which is all the page should show.
- **Two panels had quietly forked the design.** Compliance and Media each carried a hex
  severity map with its own colours; both now read `.sev-critical` … `.sev-low` from the
  token set in `styles.css`. Inline error/note styles became `.err-text` and
  `.section-note`, and the media job form is a wrapping grid so a narrow modal no longer
  squeezes the number inputs.
- Tests: `tests/r30-chat-page.test.ts` (4) and `tests/r30-visual.test.ts` (6). The first
  renders the strip both ways and asserts the source renders the column only when autopilot
  is off; the second asserts one severity definition, no hex map left, and the new classes.
- Gates: both tsc configs clean, `vitest run` 1034 passed / 1 skipped.
- The screenshot check (`scripts/checks/r30-check.mjs`) exists and is honest: it stops with
  "AUTH REQUIRED" on a fresh profile, because IPC refuses everything but auth until a real
  Supabase session exists. Capturing those four screens is owner-gated, not skipped.

## Factory round 26: R31 area 1, the orchestrator ponytail pass

- **The file got smaller without changing a single behaviour.** `src/main/orchestration/orchestrator.ts`
  went from 2482 to 2416 lines, and the whole diff is 88 insertions against 149 deletions
  across 19 files. Every removal was dead weight: a `Runner` interface that only wrapped an
  `AbortController`, an `isProjectOpen` dep no code read, a public `isRunning` with zero
  callers, a re-export block and `phaseLabel` that nothing imported, an unused `_creds`
  parameter on `ensureRoster`, an unused `job` on `queueAssignedTasks`, and a
  `previousTask` dependency chain hard-wired to `null`.
- **Two copies became one.** The manual-mode refusal in `assignPrompt` was a twelve-line
  clone of `refuseRun`; the closing block of a manual run and of an assigned run (repair
  pass, job status, outcome message) is now `closeAssignedRun`. The
  `failed || rework` filter, previously written inline seven times, is one
  `needsAttention(task)`.
- Seventeen test fixtures stopped declaring the removed dep, which is where most of the
  deleted lines come from. No test was weakened or deleted.
- Gates: both tsc configs clean, `vitest run` 1034 passed / 1 skipped, and
  `--noUnusedLocals --noUnusedParameters` reports nothing in the file.
- Not merged on purpose: `executeJob`'s close block and `closeAssignedRun` still differ in
  when `extractLessons` runs. Folding them together would change behaviour, which R31
  forbids, so it stays a note rather than a refactor.

## Factory round 27: R31 area 2, the rest of src/main

- **Fifteen same-shape lookups became one helper.** Every IPC handler that needs a project
  wrote `store.project(id)` then threw `'Project not found'`. Nineteen copies across
  `index.ts` are now one `projectFor(id)`. The per-window permission check that must run
  first is untouched and still runs first.
- **Duplicated plumbing, merged.** The create/select/open-window handlers each repeated
  memory bootstrap, roster ensure and preview rescan: now `activateProject`. The four
  providers in `engines.ts` each hand-built the same success object: now `answered(...)`.
  `preview.ts` duplicated the same seven profile fields in `get` and `rescan`: now
  `fromProfile`, and its five store-and-notify triples are `publish`. `media.ts` had four
  copies of the read-response-or-refuse preamble: now `responseBody`.
- **Dead weight removed.** `readFileSafe`, `roleByName`, `FILE_BLOCK_HINT`, `const DOC`,
  `CliResult.ignoredInput`, and a set of unused imports the compiler flagged. Each was
  checked for callers across `src`, `tests` and `scripts` before deletion.
- Deliberately kept: `estimatePlanCost` and `MemorySecrets`, which only the test suite uses.
  Deleting them would mean deleting real tests, which R31 forbids.
- `git diff --shortstat`: 15 files changed, 149 insertions(+), 222 deletions(-), a net 73
  fewer lines with identical behaviour.
- Gates: both tsc configs clean, `vitest run` 1034 passed / 1 skipped.

## Factory round 28: R31 area 3, src/shared

- **Three severity summarisers became one.** `summarizeA11y` and `summarizeCompliance` were
  the same four-line count loop as `security.ts:summarize`. That function now accepts any
  `Array<{ severity: Severity }>`, and both other names are aliases of it, so the public API
  and the tests that call it are unchanged.
- **Two copies of the severity order deleted.** `a11y.ts` and `compliance.ts` each declared
  their own `['critical','high','medium','low']` for digest sorting; both now use the
  `SEVERITY_ORDER` that the renderer panels and `backgroundChecks.ts` already sort by.
- **Contrast measured once per report.** `buildA11yReport` called `contrastFindings` a second
  time only to read its measured/unmeasured counters. A private `allFindings(snapshot,
  contrast)` now serves both the public `auditSnapshot` and the report builder, so the maths
  runs once.
- **One package.json reader.** `declaredCopyleft` and `missingLicense` shared their
  find-and-parse preamble via a new private `declaredLicence(files)`.
- **Dead exports removed**, each confirmed zero-caller across `src/`, `tests/` and `scripts/`:
  `ChatRequest`, `TaskPatch`, `MessageInput` (plus the `Task`/`Message` type imports),
  `WCAG_SOURCE`, `MEDIA_MODALITIES`.
- `git diff --shortstat`: 6 files changed, 32 insertions(+), 60 deletions(-), a net 28 fewer
  lines with identical behaviour.
- Gates: both tsc configs clean, `vitest run` 1034 passed / 1 skipped.

## Factory round 29: R31 area 4, renderer components and panels

- **One finding card** for security, compliance and the rendered-page audit. Three copies of
  the severity-chip/title/location/evidence markup collapsed into `FindingCard` in
  `shell.tsx`; panels pass only their own lines as children.
- **One severity sort**, `bySeverity` in `src/shared/security.ts`, replacing the same
  one-line `SEVERITY_ORDER.indexOf` comparator in five places (both panels, `backgroundChecks`
  twice, the a11y and compliance digests). It copies before sorting, so caller arrays are
  untouched.
- **One composer auto-grow**, `useAutoGrow(ref, draft, max)`, replacing the same
  `useEffect` in `CommandBar`, `SimpleMode` and `Workspace`. Each keeps its own height cap.
- **One questions form**, `QuestionsForm` in `Clarify.tsx`, replacing the near-identical
  clarify and autopilot panels. Input ids are unchanged so the labels still bind.
- **Dead code:** `IconGrip` and 15 CSS rules with no class anywhere in the app (including a
  `.ws-toggle`/`.ws-tab` pair defined twice). `scripts/checks/ui-check.mjs` was counting `.mem-row`,
  a class the memory panel never rendered; it now counts `.mem-item`.
- `git diff --shortstat` (`src/` and `scripts/`): 28 files changed, 261 insertions(+), 312
  deletions(-), a net 51 fewer lines with identical behaviour.
- Gates: both tsc configs clean, `vitest run` 1040 passed / 1 skipped (new
  `tests/r31-renderer.test.ts` added 6).

## Factory round 30: R31 area 5 (part 1), the office subfolder and store

Net removal: 9 files changed under `src/renderer/src/office/` and `store.ts`, 30
insertions(+), 453 deletions(-), a net 423 fewer lines with identical behaviour. This was
the office-life dead-code pass, the richest remaining vein in the renderer.

- **Office-life effects deleted.** `Character` carried a full coffee-cup / watering / cigar
  system that no code path ever started: `setCupSpot`, `setCarryingCup`, `setCupOnDesk`,
  `hasCupOnDesk`, `isCarryingCup`, `startWatering`, `isWatering`, `stopWatering`,
  `startSmoking`, `isSmoking`, `stopSmoking`, the `deskCup`/`cupSpot`/`carryingCup`/
  `waterT`/`smokeT`/`steamT` state, `paintCup` (with its "clean-cup sideboard" docstring
  for a scene that no longer exists), and the `drawCup`/`carryOffset`/`handOffset` helpers.
  `updateFx` only renders the cheer now. The `cheer` path is untouched and still called by
  `OfficeFloor`.
- **Uncalled `Character` methods deleted.** `getAnimation`, `getDeskTile`, `sitInPlace`,
  `isSitting`, `faceDirection`, `repositionTo`, `getThoughtLayout`, `isSittingAtDesk`,
  `isCheering`, and the `pendingWork` field (its one consumer, `updateWalk`, only ever saw
  it null because no caller set it). `CharacterAnimation` merged into `AnimState` from
  `CharacterSprite` (same union).
- **Portrait-bust pipeline deleted.** With `paintCastPortrait` gone (it had no callers),
  the whole portrait-recipe compiler was dead: `paintPortrait`, `getBuf`, `bufCache`,
  `compose`, `drawClothing`, `collarNeck`, `bodyShape`. `composeScene` and the shared
  `drawHeadGroup`/`outlinePass` stay. `PORTRAIT_W/H` stay (the scene sprite still uses them).
- **Other dead exports.** `Camera.focusOn` (nothing called it; `manualOverride` never true
  now, left alone to avoid touching nudge behaviour), `TiledMapRenderer.getAllSpawnPoints`/
  `getAllZones`, `themeLoader.loadTheme` (dead wrapper over `OFFICE_THEME`), and `store.ts`
  `activeAgent` (unused helper). `ThoughtBubble.getLayout` (only consumer was the removed
  `getThoughtLayout`) and `isHidden` on both bubbles.
- Gates: both tsc configs clean (web run with `--noUnusedLocals --noUnusedParameters`),
  `vitest run` 1040 passed / 1 skipped.

## Factory round 31: R31 area 5 (part 2), the rest of the renderer

Net removal: 7 files changed, 9 insertions(+), 15 deletions(-), a net 6 fewer lines with
identical behaviour. Round 30 already took the office subfolder and the store's dead weight,
so this part covered `App.tsx`, `shell.tsx`, `store.ts`, the whole `editor/` folder,
`styles.css` and the helper hooks. The yield was small because the files were clean.

- **`clearChatStream` deleted from the store.** A zustand action that nothing in `src`,
  `tests` or `scripts` ever called. Its `chatStream` sibling `appendChat` is used by
  `App.tsx` for live chunks; the clear path was orphaned.
- **Nine over-exported symbols un-exported**, each verified zero-import across `src/`,
  `tests/` and `scripts/` before the change: `TestsState` (`TestsPanel.tsx`), `Conflict`
  (`conflicts.ts`), `SupportedLanguage` (`monaco.ts`), `toMonacoTheme`, `toLanguageConfiguration`,
  `applyContributions`, `themeName` (`extensions.ts`), `VadOptions` (`voice/audio.ts`) and
  `SpeakerConfig` (`voice/speaker.ts`). All are used only inside their own file, so the
  `export` keyword was leaking API surface nothing consumed.
- **Surveyed, nothing to remove:** `App.tsx` and `shell.tsx` render the dock, launcher,
  dialog and card pieces that round 29 moved there, with every import and export live; a
  dead-CSS scan over `styles.css` (class names checked against every `.tsx`/`.ts` file)
  found only the dynamic `sev-*`/`tone-*`/`vx-*`/`gutter-*`/`is-*`/`feed-*`/`git-*`
  classes and the Clerk `.cl-*` styles, all of which are applied at runtime or style a
  library's own DOM. The `editor/` folder's components, `useAutopilot` and the voice files
  all carry live code with no second copy anywhere.
- Gates: both tsc configs clean, `vitest run` 1040 passed / 1 skipped.

## Factory round 32: R31 area 6, src/preload

Net removal: 1 file changed, 22 insertions(+), 65 deletions(-), a net 43 fewer lines with
identical behaviour. The preload surface is a flat map of every IPC channel to
`ipcRenderer.invoke`/`.on`, so the only real duplication was the listener glue.

- **One `subscribe` helper replaces thirteen identical `onX` blocks.** Each `onUpdate`,
  `onTermData`, `onDebug`, `onTermExit`, `onTests`, `onNotebook`, `onLsp`, `onPatch`,
  `onOutput`, `onChatChunk`, `onVoiceChunk`, `onWorkflowEvent` and `onBrowserEvent` repeated
  the same listen/unsubscribe boilerplate. Now each is `subscribe(IPC.<channel>)`. Contextual
  typing from `VentrieeApi` infers the payload type per channel, so the `(cb) => () => void`
  contract is unchanged and every IPC channel, payload shape and unsubscribe return is
  identical.
- **`onAuthLocked` stays as-is**: it takes no payload (`const listener = () => cb()`), so
  it does not fit the generic helper and was not forced into it.
- Gates: both tsc configs clean, `vitest run` 1040 passed / 1 skipped.

## Factory round 33: R31 area 7, tests

Net removal: 10 files changed under `tests/`, 14 insertions(+), 52 deletions(-), a net
38 fewer lines across the touched files plus two small shared fixtures that replace nine
duplicated copies. All tests unchanged in intent, none weakened.

- **One shared `vi.mock('electron', …)` block.** The orchestrator suites built a Store,
  and each mocked `electron.safeStorage` with the identical ten-line factory.
  `tests/fixtures/electron.ts` exports `mockElectron()`; `orchestrator-context`,
  `-improve`, `-skills` and `-threeD` call `vi.mock('electron', () => mockElectron())`.
  The `credentials.test.ts` mock spies on a `storage` object, so it stays as it is.
- **One shared `git` helper.** Five suites ran real Git and each defined the identical
  `git(cwd, ...args)` wrapper. `tests/fixtures/git.ts` exports it; `lean-gate`,
  `orchestrator-checkgate`, `-leangate`, `-repair` and `-worktrees` import it and each
  drops its now-unused `import { execFileSync }`.
- **`routing.test.ts`** imported `CODING_FLOOR_B` without using it; removed.
- Gates: both tsc configs clean, `vitest run` 1040 passed / 1 skipped.
- Honest limit: only byte-identical blocks were merged. The media `deps` helpers differ
  by provider key, the Orchestrator constructions differ in injected services, and the
  117 temp-dir sites have 108 distinct prefixes, so those stay per-test.

## Factory round 34: re-verification of the COMPLETE state

No roadmap item was started. Re-verified the documented COMPLETE state (R1-R31) by
running the gates fresh:

- `npx tsc --noEmit -p tsconfig.web.json`: clean
- `npx tsc --noEmit -p tsconfig.node.json`: clean
- `npx vitest run --maxWorkers=2`: 160 files passed, 1 skipped (1105 passed / 1 skipped).

Environment note recorded in FACTORY_STATUS.md: under default parallelism the suite OOMs
(`Out of memory, malloc failed`, `The paging file is too small`) on five tests that pass
in isolation and under `--maxWorkers=2`. Same load class as round 17, not a product defect.

## Built-in conductor (workstream C)

A tiny instruction model that ships inside the app and runs on CPU, so the
studio keeps planning, routing and recovering even when every big-model engine
is down. It never writes product code; the big models still do the real work.

**What it does**
- `plan(intent)` → a short task list (title, kind, prompt, needs).
- `route(task, engines)` → one engine + model with a reason.
- `recover(task, error, tried)` → retry / fallback / ask / wait.
- `compress(context, budgetTokens)` → a smaller context for the worker model.

Every call is grammar-constrained to JSON (LlamaJsonSchemaGrammar) and the
output is validated; invalid output falls back to the existing deterministic
router/planner, so a bad reply never breaks a run.

**Files**
- `src/main/conductor.ts` — model lifecycle (lazy load, 90 s idle unload, queue).
- `src/main/conductor-core.ts` — schemas, validators, deterministic fallbacks.
- `src/main/conductor-prompt.ts` — the fixed system prompt.
- Wire-in: `src/main/orchestration/orchestrator.ts` (route/recover/compress when available).
- Settings: "Built-in conductor" switch + GPU auto/off + status line in Run policy.

**RAM numbers (measured, Qwen2.5-0.5B-Instruct Q4_K_M on CPU)**
- Context 2048 tokens, one sequence, `batchSize 256`, flash attention enabled,
  threads = min(4, physical cores), mmap on, no mlock. The KV cache is
  quantized to q8 (confirmed `kvCacheType` = `Q8_0`); q8 requires flash
  attention, which is also what keeps the delta low.
- Measured RSS: ~72 MB before load, ~280 MB loaded, peak during `plan()` ~636 MB
  (target < 700 MB). After `unload()` the native session/context/model/llama are
  disposed in order and RSS returns to ~168 MB (within 150 MB of the baseline).
- The model loads lazily on first use and unloads after 90 s idle. A
  ~0.5–3B Q4/Q8 GGUF runs comfortably on a 4–8 GB laptop.

**How to drop in a model file**
- Put a GGUF named `conductor.gguf` in `resources/models/` (dev) or
  `models/conductor.gguf` next to the executable (packaged; `extraResources`).
  The release pipeline fetches and verifies the exact build via
  `scripts/fetch-conductor-model.mjs` (URL + SHA-256 in that one script).
- If the file is missing the conductor reports `available: false` with a reason
  and the app keeps working with the deterministic planner/router.

**Guards after the model answers**
- `needs` is filtered to earlier task titles (`sanitizePlanNeeds`).
- `recoverGuard`: auth errors → ask; rate limit/quota/5xx → fallback to an
  untried engine (or wait if none); never retries the same engine more than once.

**Tests** — `tests/conductor.test.ts` (23): schemas, fallback ladder order,
`sanitizePlanNeeds`, `recoverGuard`, idle unload with fake timers, missing-model
path, and a real-model test guarded with `describe.skipIf(!existsSync(model))`
that also asserts RSS after unload returns within 150 MB of the baseline.

## 2026-11-29 — VS Code-style code UI (branch vscode-ui)

Goal: the Office page has no terminals, and the Code page works like VS Code
(same layout/UI/shortcuts) without copying Microsoft branding; the app theme stays.

- V1: removed the two left terminal panes (Terminal 1 / Terminal 2) from the Office
  page; the floor now spans that area. Dead `.office-terminals` / `.with-terminals`
  CSS removed; App.tsx dropped its now-unused TerminalView import.
- V2: terminal escape replies (`[?1;2c` and similar device-attributes responses) no
  longer render as text. `src/shared/terminalClean.ts` strips DA request/reply
  escapes from terminal output in the display path; `tests/terminal.test.ts` covers it.
- V3: Code workspace layout reworked toward VS Code:
  - Activity bar: thin vertical icon column (Explorer → Search → Source Control → Run
    and Debug → Extensions → Testing, then Graph/Agents/Outline/History/GitHub; bottom
    Accounts/Manage). Active item has a left accent bar; clicking the active view
    collapses the sidebar; Ctrl+B toggles it.
  - Sidebar: resizable (drag), caps view title header; views unchanged.
  - Editor tabs: preview tab (italic, replaced on single click, pinned by double-click
    or edit), dirty dot that becomes an X on hover, middle-click close, split right,
    breadcrumbs under tabs, title-action icons (save/reload/save-copy/ask/preview) at
    the right of the tab row instead of the old toolbar strip; Save stays Ctrl+S.
    Clean empty-state watermark with shortcut keys.
  - Bottom panel: Problems / Output / Debug Console / Terminal tabs, maximise button,
    plus multi-terminal (a "＋ New terminal" picker per terminal slot).
  - Status bar: left = branch + sync, errors/warnings count (opens Problems), terminal/
    tasks/commands/saved; right = Ln/Col, Spaces/Tabs, EOL, encoding, language mode,
    notifications bell. Items are clickable.
- V4: shortcuts added in the code keydown map: Ctrl+Shift+P (already), Ctrl+P
  (already), Ctrl+B, Ctrl+J, Ctrl+`, Ctrl+\, Ctrl+W, Ctrl+Tab, Ctrl+Shift+E/F/G/D/X,
  Ctrl+, (palette stand-in for settings), F1.
- V5: reused existing views, Monaco setup, terminal component, git/github panels,
  debugger and tests panel; no new dependencies. `src/shared/vscode.ts` holds the pure
  activity/shortcut/preview data so it can be tested without mounting the UI.
- V6: `tests/vscode-layout.test.ts` (activity order/labels, caps titles, shortcut map,
  preview rule) and `tests/code-ui.test.ts` gained a rendered activity-bar check.
- Gates: node + web tsc clean; relevant vitest green (code-ui, resize, keybindings,
  vscode-layout, terminal escape, minimal-ui, simple-mode, office-moods,
  preview-lifecycle, r30-chat-page).

## 2026-11-29 — VS Code UI Round 2 (branch vscode-ui, V8-V14)

- V8: the Code page's Terminal tab rendered an empty xterm with no prompt. Root cause:
  a spawn race. The shell prints its prompt in the same burst that spawns it, which is
  sent before the `termOpen` IPC reply resolves and `slot.id` is set, so the first chunk
  was discarded. Fixed by buffering output by pty id (`pending`) until the slot claims
  it, then replaying it. Also filtered DA replies in the input path (`onData` → `termWrite`)
  so they are never sent to the shell to be echoed. Tests: `tests/terminal.test.ts` adds a
  "normal prompt passes through unchanged" case (real ConPTY + PowerShell burst) and a
  stripped-DA-before-prompt case. Verified empirically that `cleanTerminalOutput` does not
  alter a real PowerShell startup burst.
- V9: activity bar highlighted two items after switching views (Run and Debug + GitHub).
  Extracted `activityActive(id, sidebar, panel)` so exactly one item is active and it
  matches the shown view. Test added in `tests/vscode-layout.test.ts`.
- V10: Explorer rebuilt (`src/renderer/src/editor/Explorer.tsx`): pill buttons removed;
  hover icon actions (New File, New Folder, Refresh, Collapse All) in the section header;
  collapsible OPEN EDITORS + FOLDER sections; indent guides via `--guide-left`; file icons;
  F2 rename; Delete key delete (confirm); right-click context menu (New File, New Folder,
  Rename, Delete, Copy Path, Reveal in System Explorer, Open in Integrated Terminal).
  Reveal reuses `revealFile`; Open in Integrated Terminal reuses the Run panel with
  `cd "<folder>"`.
- V11: tabs now drag to reorder (reorders the `tabs` Map, whose insertion order is the
  visible order) and have a right-click menu (Close, Close Others, Close to the Right,
  Close Saved, Copy Path). Preview single-click/double-click pin, dirty dot → x on hover,
  Ctrl+W, Ctrl+Tab and middle-click were already present.
- V12: the panel now remembers its last tab; Ctrl+J restores it and Ctrl+` opens Terminal.
  Problems lists real Monaco diagnostics with click-to-go; Output shows run/agent output;
  panel drag-resize was already present.
- V13: status bar EOL is now a clickable CRLF/LF toggle (`nextEol`); the git branch button
  opens Source Control; the "TS: N files, N packages" count only shows for a project with
  TypeScript/JavaScript sources.
- V14: the Explorer has collapsible OPEN EDITORS + FOLDER sections; Source Control already
  renders STAGED CHANGES + CHANGES.
- Gates: node + web tsc clean; relevant vitest green (terminal, vscode-layout, code-ui,
  resize). Not clicked through in the running app.


## Round 4 — complete the IDE (V19–V26)

- V19: Search view committed earlier (match/whole-word/regex toggles, include/exclude,
  grouped counts, click-to-open at line, Replace / Replace All in open tabs).
- V20: Source Control finalised: per-file stage/unstage plus a discard action (↶), the
  commit box commits on Ctrl+Enter, clicking a change opens a side-by-side Monaco diff
  (`gitDiff` → `DiffView`), and the branch picker (switch/create) lives in the view.
- V21: Settings editor (`SettingsView.tsx`) opens in the editor area on Ctrl+; searchable,
  live-applying rows for font size, tab size, word wrap, minimap, theme, auto save
  (off/afterDelay) and format on save, with a Modified marker. `autoSave` became
  `'off' | 'afterDelay'` in `AppSettings` (main sync, palette toggle and editor honour it).
  Note: a JSX parser quirk (`value={a ?? 13}` combined with an inline arrow using
  `e.target`) threw TS1005; fixed by extracting handlers and a `clamp` helper.
- V22: Monaco editor essentials (Ctrl+F/H/G/D, Ctrl+Shift+O, Shift+Alt+F, Alt+Up/Down,
  Shift+Alt+Down, Ctrl+/, Alt+Click) are left to Monaco; `tests/vscode-layout.test.ts`
  now pins that our shortcut map never claims them.
- V23: auto save (afterDelay) and format on save are honoured; dirty state survives tab
  switches (models stay alive in the tab map).
- V24: Ctrl+K then Ctrl+S opens the keyboard-shortcuts page (chord in the keydown
  handler). The page lists every command + keybinding, searchable, with record/reset/import.
- V25: toasts moved to the bottom-right (VS Code style); the bell already opened the
  notifications list.
- V26: welcome page when no file is open: New File (reuses the create-file modal), Open
  Folder (`pickFolder` → `createProject` with the empty template on the existing folder),
  Clone Git Repository (new `project:clone` IPC: `git clone --depth 1` into a chosen
  parent, then opens it as a project) and recent projects (`selectProject`), plus shortcut
  hints.
- Gates: node + web tsc clean; vitest green (vscode-layout, keybindings, code-ui,
  terminal). Clone and the welcome page are not clicked through in the running app.

## Round 5 — review of V19–V26 in the running app (V27–V31)

- V27: Settings and Keyboard Shortcuts now open as editor-area tabs, not overlays. Both
  render inside `.code-editor-body` with an opaque background (Welcome hidden; Monaco
  hidden), appear as "Settings" / "Keyboard Shortcuts" pseudo-tabs in the tab strip
  (active accent bar, close X), and close on Ctrl+W. `KeybindingsModal` was converted
  from a Modal to the same full-bleed `settings-view` layout used by Settings.
- V28: Search redesigned like VS Code: Match Case (Aa) / Whole Word (ab) / Regex (.*)
  toggles are icon buttons inside the right end of the search input; a chevron at the
  left toggles a Replace row with Replace / Replace All (Replace All is a project-wide
  `FileService.replaceAll` over all matching files, with a confirm showing match/file
  counts); include/exclude globs are full-width inputs under a "…" toggle, empty by
  default; search runs as you type (debounced 300 ms). Tests: `tests/files.test.ts`
  covers replace-across-files (counts, matchCase, include).
- V29: Source Control matches VS Code: commit message box + Commit (Ctrl+Enter) at the
  top, then STAGED CHANGES and CHANGES. Fetch/Pull/Push, Set Remote… and Create Branch…
  moved into a "…" menu in the view title bar; the branch dropdown/forms were removed
  from the body. The status-bar branch item now opens a quick pick to switch branches or
  create one (guarded when the working tree is dirty).
- V30: Welcome "Recent" now shows each project as the project name with its path after a
  space in a dimmer, smaller style; capped at 5.
- V31: sidebar views keep consistent padding; the search view uses the same 10px left
  padding as the explorer/other views.
- Gates: node + web tsc clean; vitest green (files, vscode-layout, code-ui).

## 2026-11-29 — VS Code-style IDE complete (branch vscode-ui)

- Code page is a complete VS Code-class IDE: vertical activity bar with single-active
  highlight, resizable side bar with collapsible sections, preview-tab editor (italic
  preview, double-click/edit pins, dirty dot, Ctrl+W, Ctrl+Tab, middle-click, drag
  reorder, right-click menu with role=menu/menuitem), breadcrumbs, bottom panel
  (Problems/Output/Debug Console/Terminal, multi-terminal, maximise, drag-resize),
  and a status bar (branch, Errors/Warnings count, Ln/Col, Spaces, encoding, EOL,
  language mode, bell).
- Views: Explorer (hover icon actions, F2 rename, Delete with confirm, context menu,
  indent guides, file icons, 22px rows), Search (Aa/ab/.* toggles, replace-all
  across files with count confirm, include/exclude globs, debounced 300ms), Source
  Control (commit box Ctrl+Enter, STAGED/CHANGES, per-file stage/unstage/discard,
  side-by-side Monaco diff, "…" menu), Settings editor (Ctrl+,) and Keyboard
  Shortcuts (Ctrl+K Ctrl+S) opened as editor tabs, Welcome page with Recent.
- Shortcuts follow VS Code (command palette, quick open, Ctrl+B/J/`/\/W/Tab,
  Ctrl+Shift+E/F/G/D/X, Ctrl+,); Monaco essentials stay Monaco-owned (a test pins
  our map never claims them). Auto save (off/afterDelay) and format-on-save honoured.
- Terminal prompt bug fixed at the source: a pending buffer replays the first chunk
  after termOpen resolves; device-attributes replies are filtered in the input path.
- Gates: node + web tsc clean; vitest 1065 passed / 1 skipped (full suite); the
  vscode-layout, code-ui, terminal, resize and r31-renderer suites all green.

## Round 6 — review of V19–V26 in the running app (V32–V34)

- V32: Settings and Keyboard Shortcuts previously were two independent booleans, so both
  could be true and both rendered stacked on top of each other. They are now a single
  `specialTab: 'settings' | 'keys' | null` state, and every transition funnels through a
  shared `nextSpecialTab` helper. Opening one replaces the other; activating a file editor
  clears it. The monaco surface and Welcome gate on `!specialTab`. Tests pin the mutual-
  exclusion, toggle and close rules.
- V33: the Keyboard Shortcuts table is now built from the same canonical `SHORTCUTS` map the
  key handler implements (via `shortcutTableRows`), so a working key can never show "–".
  Keys were added for Explorer (Ctrl+Shift+E), Source Control (Ctrl+Shift+G), Extensions
  (Ctrl+Shift+X), Close editor (Ctrl+W), Keyboard Shortcuts (Ctrl+K Ctrl+S); added the
  missing "View: Toggle Panel" (Ctrl+J) and "View: Command Palette" (Ctrl+Shift+P) commands.
  Tests: every handler-map key appears in the table, no key outside the map is shown, and no
  command is listed twice.
- V34: when a Settings or Keyboard Shortcuts tab is active the breadcrumb row shows the tab
  name instead of "Open a file to begin".
- Gates: node + web tsc clean; vitest green (vscode-layout — 24 tests).

## 2026-12-09 — Release finish pass (branch finish/release, from master a7764a6)
- Cloud: 0001-0013 were already live. 0014_task_push adds triggers that push on
  task assignment and on in_review/completed, via pg_net and two Vault secrets
  (set live). `notify` rejected every call (env key differed from the legacy
  service JWT); it now accepts a gateway-verified service_role JWT. Live check:
  trigger path returned `{"ok":true,"sent":1}` from Expo.
- Ported from ef6d9e8 (never merged; conflicts with the Kokonut redesign): live
  voice partials and the launch splash. Its liquid-glass shell is superseded.
- Signed-in desktop E2E (dev build, owner account, driven over CDP) found and fixed:
  - a saved session Supabase rejects was kept forever ("check your connection"
    on every launch); 400/401/403 now clear it;
  - CLI engine errors said only "Exit code 1"; they now carry the CLI's last
    line, and Claude Code's JSON result parses even after a stderr warning;
  - with autopilot on, "reply with pong" or "thanks" started a build; chat
    replies, greetings and thanks now count as questions ("go" still builds);
  - no Stop for a run started from Chat outside Office: Runs page has Stop;
  - Code status bar truncated every item; Dashboard said "Done in" for a
    stopped run and centred the wrapped project path.
- Not fixed, owner decisions: the planner prompt requires 4-12 tasks, so a
  one-line edit becomes a multi-stage run; the fallback plan is a generic
  6-stage template.
- Gates: tsc clean, vitest 1153 passed / 2 skipped, desktop build + smoke (no
  errors), web build + 24 tests.
