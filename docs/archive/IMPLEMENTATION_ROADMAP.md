# Implementation Roadmap

The order work actually happens in, derived from what the audit found missing. Each item is
sized as one verifiable round: it lands with tests, both typechecks clean, and no new
dependency unless listed under "Needs the owner".

Status of each item lives in `docs/archive/FACTORY_STATUS.md`, which is the live tracker.

## Done

| # | Item | Where |
|---|---|---|
| R1 | Intent classification, clarification, planning, planner critique | `intent.ts`, `clarify.ts`, `planner.ts`, `plannerReview.ts` |
| R2 | Orchestration with evidence, review, rework, retries, stop | `orchestrator.ts` |
| R3 | Provider adapters (6 CLI + 14 HTTP) and routing | `engines.ts`, `shared/routing.ts` |
| R4 | Security review (secrets, patterns, audit, env) | `shared/security.ts`, `securityScan.ts` |
| R5 | Visual QA in a real browser | `visualQa.ts` |
| R6 | Memory, project intelligence, outcome report, spend caps | `memory.ts`, `intelligence/`, `outcome.ts`, `spend.ts` |
| R7 | Legal and compliance risk review | `shared/compliance.ts`, `complianceScan.ts`, `panels/CompliancePanel.tsx` |
| R8 | Creative media provider adapters, capability checks, dry-run brief | `shared/media.ts`, `media.ts`, `panels/MediaPanel.tsx` |
| R9 | Jurisdiction-aware compliance rules, per-finding sources | `shared/compliance.ts`, `complianceScan.ts`, `panels/CompliancePanel.tsx` |
| R10 | Runtime accessibility audit of the rendered preview | `shared/a11y.ts`, `a11yAudit.ts`, `panels/CompliancePanel.tsx` |
| R11 | Pre-run cost forecast, budget hard stop, forecast vs actual | `costEstimate.ts`, `spend.ts`, `outcome.ts`, `orchestrator.ts`, `AssignDialog.tsx`, `SimpleMode.tsx` |

## Next, in order

Added by the owner after round 4. These are the core of the master prompt and are required
before STATUS: COMPLETE. Do them in order, one per round, each with tests.

### R12. Autopilot: one message to a finished result
Today the chat stops at every step (Chat, Prompt, Enhance, Assign) and waits for a click.
Add an autopilot path (on by default, a Settings switch turns it off) that runs intent,
clarify (only when something critical is missing), URL research, prompt enhancement,
planning, team and model assignment, build, QA, security, compliance and the outcome
report without per-step clicks. It stops only for: missing credentials, spend over the
cap, destructive or legally sensitive actions, and genuine blockers. The chat shows one
calm progress line per stage instead of the step bar when autopilot is on.

Pass 2 spent three rounds only reading files. Do R12 as these steps, one per round, and do
not re-read whole large files: read the line ranges named here.

- **R12a** `src/main/orchestration/autopilot.ts` (new, under ~120 lines): `runAutopilot(deps, input)`, a
  sequencer with injected functions `{ clarify, createPrompt, enhance, assign, report }`.
  Order: clarify (stop and return `{ stoppedAt: 'clarify', questions }` when it returns
  questions), createPrompt, enhance, assign, then `report(stage)` after each stage. Any
  thrown error stops with `{ stoppedAt, error }`. Unit tests with fakes in
  `tests/autopilot.test.ts`. No wiring yet.
- **R12b** Setting `autopilot: boolean`, default true: `src/shared/types.ts` (near
  `simpleMode`, about line 742), the defaults in `src/main/core/store.ts`, and a Switch in
  `src/renderer/src/panels/SettingsPanel.tsx` next to "Simple mode".
- **R12c** Wire it in `src/main/index.ts`. The handlers to reuse are `IPC.clarifyBrief`
  (about line 1045), `IPC.chatSend` (1401), `IPC.promptCreate` (1410),
  `IPC.promptEnhance` (1418) and `IPC.assignPrompt` (1437). Move each handler body into a
  named function the handler calls, then bind those functions as the autopilot deps.
  `SimpleMode.tsx` lines 40 to 75 already chain promptCreate then assignPrompt in the
  renderer: copy that order and its arguments. Run autopilot after the chat reply when
  the setting is on and `intent.ts` classifies the message as a build request.
- **R12d** Renderer: with autopilot on, `Workspace.tsx` hides the six-step bar and shows
  the current stage as one line; clarify questions still appear and answering them
  resumes the run.

### R13. Dynamic team per project
The planner decides the roster for each project (roles, count, skills, model tier) from
the specification, instead of always using the seeded team. Reuse the worker records and
roles.ts; persist the generated team; the owner can still edit it.

### R14. Prompt improvement at every hop
Every task prompt the orchestrator dispatches passes through a constraint-preserving
improvement step (reuse planning.ts enhancement) with a token budget, and the original
requirement text is kept verbatim inside it. Human and AI prompts alike.

### R15. Context compiler
Before every engine call, build the smallest sufficient context package: the task, the
relevant memory, intelligence-index hits, prior decisions, relevant skills and files,
with a token estimate and a hard budget. Use it on model switches so the new model does
not reread the project. Reuse memory.ts and intelligence/.

### R16. Parallel code work in isolated worktrees
Independent code tasks in one project run in parallel, each in its own git worktree
(reuse worktrees.ts), merged by a controlled integration step that runs the checks and
stops on conflicts.

### R17. Lean-code gate
After a code task, check the diff for bloat: duplicated logic, dead code, unneeded new
dependencies, oversized changes for the task. A failing diff goes back for rework with
the specific findings. Deterministic checks first; model review only for what they miss.

### R18. Self-repair loop on the built project
After delivery, run the project's own typecheck, tests, build and visual QA. Each failure
becomes a fix task with evidence, routed to a suitable worker, retested, with retry
limits and a final report of anything still failing.

### R19. Model escalation
When a task fails verification twice, or the model reports low confidence, route the
retry one tier up (routing.ts), within the budget. Record each escalation.

### R20. Relevant skills only
Each task gets only the skills that match it (by name and description against the task),
never blocked skills, capped by a token budget.

### R21. Keep the interface minimal
New pages (Compliance, Media and any later ones) are reachable only from the All pages
grid, never as dock items. Background checks report in the chat outcome, not as new
screens.

## Gaps pass (owner-added after R21, required before STATUS: COMPLETE)

R12 to R21 are done. These close the gaps their own "Known limits" admit. One per round,
each with tests; split big ones into verified steps.

### R22. Video adapter: create-then-poll jobs
`src/shared/media.ts` registers luma-video and runway-video as incapable. Add the shared
create-then-poll job runner (submit, poll with backoff and a timeout, download the result
into the project's assets folder, record cost when the provider reports it) and a real
adapter for Luma's official generation API. Test against a fake transport, including
timeout, failure and cancel. Live calls need the owner's key.

**Done.** `src/main/engines/mediaPoll.ts` (`createThenPoll`, `VIDEO_TIMING`), the ray-3.2 adapter in
`src/main/engines/media.ts`, `durationOptionsSec` for providers that take a short list of lengths.
Tests: `tests/media-poll.test.ts`, `tests/media-luma.test.ts`. Limits: Luma has no cancel
endpoint, so a timed-out job is reported and left; credits are recorded, not dollars.

### R23. Second video adapter and Higgsfield
Runway's official API on the R22 runner, then Higgsfield's official API (image and video)
if it documents one. If an API is not public or needs terms the owner must accept,
register it as incapable with that exact reason instead of guessing endpoints.

**Done.** Runway `gen4.5` (submit, poll, refund-cancelling delete) and Higgsfield (one
request lifecycle for SOUL images and Seedance 2.5 video) in `src/main/engines/media.ts`; a
published per-second rate for Runway in `mediaPriceUsd`. Tests: `tests/media-runway.test.ts`,
`tests/media-higgsfield.test.ts`. Limits: no live round trip without the owner's keys;
Higgsfield can only cancel a queued request.

### R24. 3D assets
A 3D adapter (text or image to GLB) on the same runner for one provider with an official
API, plus the build side: when a plan needs 3D, the frontend worker gets the GLB path and
the relevant 3D skills (Three.js / React Three Fiber), and visual QA checks the canvas
renders. Optimisation guidance: file-size budget and lazy loading.

### R25. Lean-code gate that blocks bloat, not only duplication
Use the installed TypeScript compiler API to find declarations the diff adds and nothing
uses, new dependencies the task text never asked for, and changes far larger than the
task's difficulty. Each becomes a blocking finding with the evidence. Keep false-positive
tests: exported API used elsewhere, type-only usages, test files.

**Done.** `src/main/checks/leanGate.ts` screens the diff against every text file in the project
(`collectFiles`), so "nothing uses it" is a fact rather than a guess, and the three former
advisory rules block when the walk covers the project. `DIFFICULTY_LINES` turns the
planner's own estimate into a size budget; more than twice it blocks. A partial walk or an
unestimated task keeps those findings advisory, because a false block costs a whole rework
round. The orchestrator passes the task's difficulty and text. Tests:
`tests/lean-gate.test.ts` (20 new assertions), `tests/orchestrator-leangate.test.ts`.
Limits: no TypeScript type checker (the installed TypeScript 7 exposes an LSP-backed API,
and a second compiler process per task is not worth it); unused detection is identifier
word matching, so a name only used in a string or a comment counts as a use.

### R26. Skill matching by ranking, behind a pluggable scorer
Replace word overlap with BM25 over each skill's name, description and headings (reuse
the intelligence index's BM25). Put it behind a `SkillScorer` interface so a Jev scorer
can replace it later. Tests: a skill that shares no exact words but clearly fits ranks.

**Done.** `src/main/knowledge/bm25.ts` holds the maths (`bm25`, `docOf`, `stemToken`) and both the
project index and skill matching now call it, so a tuning change reaches both instead of
drifting into two copies. `SkillScorer` is the seam: `score(task, skills) -> number[]`,
where a score of 0 means "does not fit", so a ranker that knows synonyms can match where
BM25 cannot. `bm25SkillScorer` is the default. The relevance gate (a name hit, or a
six-letter word in the description) stays, because BM25 alone attaches a playbook on one
common word. A name token counts three times, so a skill named for the thing still
outranks one that mentions it. A scorer that throws falls back to BM25 and the run log
records which ranker decided. Tests: `tests/r26-skill-scorer.test.ts` (17), plus the
existing `tests/skill-match.test.ts` and `tests/orchestrator-skills.test.ts` unchanged in
intent. Limits: still lexical, not embeddings. A skill that shares no vocabulary even
through the small alias table (`threejs`/`three`, `navbar`/`navigation`, `auth`/
`authentication`, `a11y`/`accessibility`) is not offered; the alias table is deliberately
short, because a synonym list that grows quietly starts matching things nobody meant.

### R27. Self-repair for projects without scripts
When a project has no typecheck/build/test scripts, derive safe checks from what is
installed and present: `tsc --noEmit` when a tsconfig exists, `node --check` for plain JS,
`python -m py_compile` for Python, and an HTML render check through the preview. Never
install anything. State plainly when nothing applies.

**Done.** `derivedChecks` in `src/main/checks/checkGate.ts` is the fallback `detectChecks` takes
when a project declares nothing: the project's own installed `tsc --noEmit` against its
tsconfig, `node --check` for CommonJS files (module files are skipped unless the manifest
says `"type": "module"`, or they would fail on correct code), and one `python -c` compile()
call per Python file so no `__pycache__` is written. The executable lookup is injected, so
the derivation is tested without a toolchain. Per-file checks belong to the repair pass
only, capped at 40 files; the merge gate gets the whole-project `tsc`. Tests:
`tests/r27-derived-checks.test.ts` (8). Limits: HTML has no command check derived because
its real check is the rendered page, which visual QA already performs and `withVisual`
folds into the same loop; Python is syntax-checked, not type-checked.

### R28. Licence checks from real metadata
Read each dependency's licence from its installed package metadata and the lockfile,
normalise to SPDX, and flag copyleft or unknown licences against the project's own
licence. Fonts: flag fonts loaded from files with no licence file next to them. Only
report what the metadata says; unknown stays unknown.

**Done.** `src/shared/licenses.ts` is the pure screen: `licenceOf` normalises a real
metadata string (`MIT`, `(MPL-2.0 OR Apache-2.0)`, `GPL-2.0+`, `Python-2.0`, the old
array-shaped `licenses`) to one id and one class (permissive, weak copyleft, strong
copyleft, network copyleft), where an `OR` takes the least restrictive branch and an `AND`
with an unknown half is unknown. `dependencyLicenceFindings` compares each dependency with
the project's own licence and reports only the stronger obligations, grouped by licence so
forty GPL packages are one question. `fontLicenceFindings` reports a bundled font with no
licence file beside it. `src/main/checks/licenceScan.ts` is the disk half: installed
`node_modules/*/package.json` per package (scoped names included), the lockfile only for
packages that are not installed, and the project's own licence from `package.json` or a
`LICENSE` SPDX tag / heading. Wired into `scanComplianceProject`, so the existing report,
panel and reviewer digest carry it. Tests: `tests/r28-licences.test.ts` (25). Limits: no
licence *text* is read, so a package whose metadata misstates its licence is believed;
licence compatibility between dependencies is not analysed; transitive-only licences are
not reconciled (the lockfile covers what is installed or pinned).

### R29. Compliance coverage
Add the US state privacy laws you can cite precisely by statute name (Virginia, Colorado,
Connecticut, Utah, Texas) to the jurisdiction rules, each with its source. Anything you
cannot cite precisely gets `legalJudgement` instead of a guess.

### R30. Chat page when autopilot is on
With autopilot on, the Chat page is chat plus one progress line: hide the right panel
(Environment, Development prompt, Assign); its details stay reachable from All pages.
Give the Compliance and Media pages a visual pass in the existing design (glass cards,
tokens in styles.css), and check them in the running app with screenshots.

### R31. Ponytail pass over the project
One area per round, in this order: `src/main/orchestration/orchestrator.ts`; the rest of `src/main`;
`src/shared`; `src/renderer/src/components` and `panels`; the rest of `src/renderer`;
`src/preload`; `tests`. Each round is a net removal of lines and changes no behaviour:
dead code, unused exports, duplicated logic merged into its one copy, single-caller
wrappers, options nothing sets, "for later" code, comments that restate the code.
Public IPC names, stored data formats, settings keys, validation at trust boundaries,
error handling that prevents data loss, security checks and accessibility all stay.
Each finished area is recorded in `docs/archive/FACTORY_STATUS.md` with its
`git diff --shortstat`.

## Later, not scoped

- A real provider rate card, so a first-ever run can be priced before any history exists.
- A video media adapter (see "Needs the owner").

## Needs the owner (not code)

| Item | Why it is the owner's |
|---|---|
| Cloud sync and remote | Requires a Supabase project, keys and RLS configuration. The client is implemented. |
| Paid provider use | Requires keys and a budget decision. |
| Media provider choice | Which provider to connect first, and its terms. |
| Legal sign-off | Every compliance finding that needs a legal decision. The screen names them; it cannot answer them. |
| Signing and distribution | Certificates and store accounts for shipping builds. |

## Deliberately not on this roadmap

- Multi-tenant abstractions, seats, billing: the product is one owner on one machine.
- Vector embeddings for retrieval: BM25 is honest, dependency-free and adequate at this size.
  Revisit only if retrieval measurably misses.
- A second orchestrator, a second provider layer, or a second scanner shape.
