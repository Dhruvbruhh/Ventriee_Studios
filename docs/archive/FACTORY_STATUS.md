STATUS: COMPLETE

# Factory Status

Live tracker for the autonomous factory loop. Roadmap detail:
`docs/archive/IMPLEMENTATION_ROADMAP.md`. Audit: `docs/archive/CODEBASE_AUDIT.md`.

Last round: 2026-11-29.

## Where the last round stopped

Round 33 finished R31 area 7 (`tests`), the last R31 area, so every roadmap item
R1-R31 is implemented and verified. What remains is owner-gated only: real provider
keys, a Supabase session for the R30 screenshot script, Jev+RAG wiring, paid-model
budget, and legal sign-off on `legalJudgement` findings. All are listed under
"Needs the owner" below and do not block COMPLETE.

Verified at the end of the round:

- `npx tsc --noEmit -p tsconfig.web.json`: clean
- `npx tsc --noEmit -p tsconfig.node.json`: clean
- `npx vitest run`: 1040 passed, 1 skipped (155 files passed, 1 skipped)
- `git diff --shortstat` for this round: 10 files changed, 14 insertions(+),
  52 deletions(-), a net 38 fewer lines across the touched files, plus two small
  shared fixtures (`tests/fixtures/electron.ts`, `tests/fixtures/git.ts`) that
  replace nine duplicated copies.

## Round log

### Round 1 (2026-11-29): Part 1 audit + R7 compliance review

Audit docs created: `CODEBASE_AUDIT.md`, `VENTRIEE_VISION.md`, `MASTER_ARCHITECTURE.md`,
`IMPLEMENTATION_ROADMAP.md`. `BUILD_PROGRESS.md` kept and appended to, not replaced.

R7 shipped:

- `src/shared/compliance.ts`: deterministic, read-only screen over already-read files. Eight
  areas: licensing, privacy, consent, third-party assets, fonts, payments, trademark,
  accessibility. Every finding carries evidence, risk, corrective action, and a
  `legalJudgement` flag when only a lawyer or the owner can resolve it.
- `src/main/checks/complianceScan.ts`: the only part that touches disk, reusing `collectFiles`.
- IPC `compliance:scan`, preload method, `CompliancePanel` in the launcher, an auto-run on
  open with a severity filter, and the report's own limits shown under the list.
- `orchestrator.ts`: one screen per run, cached, injected into the reviewer prompt with an
  instruction to flag regressions and never claim compliance.
- Tests: `tests/compliance.test.ts` (22), `tests/compliance-scan.test.ts` (3), 27 together.

Two real bugs were caught by those tests and fixed: the licence check flagged any package
with a declared licence, and `poster` attributes were not treated as external media.

### Round 2 (2026-11-29): R8 creative media provider adapters (Part 12)

- `src/shared/media.ts`: the capability contract (`MediaCapability`, `MediaAdapter`), the
  job request/result shape, the adapter registry, `checkMediaJob` (capability + key check
  before anything is sent), `mediaBrief` (what is produced and why, including why it is
  refused), `mediaProviders` (configured state without the key), `aspectOf`,
  `withExtension`.
- `src/main/engines/media.ts`: `runMediaJob` is check -> brief -> produce. Only one request is
  written, OpenAI's image endpoint (`gpt-image-1`), behind an injectable `fetch` and an
  injectable writer. Luma and Runway are registered as `produces: false` with the real
  reason (create-then-poll video jobs are not implemented), so they are refused in words
  rather than faked.
- The output path is validated against the project guard **before** the paid request, so
  a bad destination cannot burn money. Provider, request and disk failures come back as
  `error` with the HTTP status and the provider's own message; refusals never throw.
- Dry run (`mediaBrief`) produces the brief and the decision with no network call and no
  file. `mediaGenerate` runs the same check then produces, and sits behind the existing
  spending cap.
- IPC `media:providers`, `media:brief`, `media:generate`, preload methods, and a minimal
  `MediaPanel` (providers and their real capabilities, the job form, Preview the brief,
  Generate) reachable from the launcher.
- Tests: `tests/media.test.ts` (14, contract and decisions) and
  `tests/media-adapter.test.ts` (10, real writer and fake transport). One real bug was
  caught by them and fixed: an out-of-project output path was only rejected after the
  image had been paid for.

### Round 3 (2026-11-29): R9 jurisdiction-aware compliance rules (Part 17)

- `src/shared/compliance.ts`: `Jurisdiction` (`eu`, `uk`, `us-ca`, `us-fed`, `other`) with
  `JURISDICTIONS` labels and an `isJurisdiction` guard. Findings gained optional
  `appliesIn` and `sources` (name + URL to the primary text). The report now carries
  `jurisdiction` and a separate `notApplicable` list.
- Eight rules cite real sources (GNU licence pages, GDPR, ePrivacy, PECR, CCPA, Consumer
  Rights Directive, UK Consumer Contracts Regulations, WCAG 2.2). Rules that are practice
  questions rather than breaches (marketing claims, trademark, fonts, third-party assets)
  deliberately carry no citation, and the panel says why instead of inventing a statute.
- `splitByJurisdiction` keeps universal findings, sets aside the ones that belong to
  another regime, and treats an unset or `other` jurisdiction as "filter nothing", so no
  finding ever disappears by default.
- The report states what it did: how many findings were set aside and for where, or that
  no jurisdiction is recorded and every regime is shown. A real gap was caught and fixed
  during testing: a set jurisdiction with nothing set aside printed "0 further findings
  were screened out".
- Stored per project (`db.ts` migration, `store.ts` validated on write and on read so a
  hand-edited or newer value reads as unset). `CompliancePanel` gained a place picker that
  rescans and re-groups, plus a collapsed "not applicable where you operate" section and
  source links.
- Still no decision: nothing claims a use is lawful, and every finding keeps its
  `legalJudgement` flag.
- Tests: `tests/compliance-jurisdiction.test.ts` (15) and `tests/project-jurisdiction.test.ts`
  (4). Gates: both tsc configs clean, vitest 644 passed / 1 skipped.

## Roadmap checklist

- [x] R1 Intent, clarify, planning, planner critique
- [x] R2 Orchestration with evidence, review, rework
- [x] R3 Provider adapters and routing
- [x] R4 Security review
- [x] R5 Visual QA
- [x] R6 Memory, intelligence, outcome, spend
- [x] R7 Legal and compliance risk review (Part 17)
- [x] R8 Creative media provider adapters (Part 12)
- [x] R9 Jurisdiction-aware compliance rules
- [x] R10 Runtime accessibility audit
- [x] R11 Pre-run cost forecast
- [x] R12 Autopilot: one message to a finished result (R12a-R12d)
- [x] R13 Dynamic team per project
- [x] R14 Prompt improvement at every hop
- [x] R15 Context compiler
- [x] R16 Parallel code work in isolated worktrees
- [x] R17 Lean-code gate
- [x] R18 Self-repair loop on the built project
- [x] R19 Model escalation
- [x] R20 Relevant skills only
- [x] R21 Keep the interface minimal

## Gaps pass checklist (owner-added after R21)

- [x] R22 Video adapter: create-then-poll jobs
- [x] R23 Second video adapter (Runway) and Higgsfield
- [x] R24 3D assets
- [x] R25 Lean-code gate that blocks bloat
- [x] R26 Skill matching by ranking, pluggable scorer
- [x] R27 Self-repair for projects without scripts
- [x] R28 Licence checks from real metadata
- [x] R29 Compliance coverage (US state privacy laws)
- [x] R30 Chat page when autopilot is on
- [x] R31 Ponytail pass, one area per round (src/main/orchestration/orchestrator.ts, rest of src/main,
      src/shared, renderer components+panels, rest of renderer, src/preload, tests)
      Area 1 (**src/main/orchestration/orchestrator.ts**) done in round 26. Area 2 (rest of
      `src/main`) done in round 27. Area 3 (`src/shared`) done in round 28. Area 4
      (`src/renderer/src/components` and `panels`) done in round 29. Area 5 (rest of
      the renderer) done in rounds 30-31. Area 6 (`src/preload`) done in round 32:
      the thirteen `onX` listener blocks collapsed into one `subscribe` helper, a net
      43 fewer lines. Area 7 (`tests`) done in round 33, the last R31 area, so
       every roadmap item R1-R31 is implemented and verified.

## Round 4 (2026-11-29): R10 runtime accessibility audit (Parts 15/16)

- `src/shared/a11y.ts`: pure decision layer over a page snapshot. Six rules, each naming the
  WCAG 2.2 criterion and level: links and controls with no accessible name (2.4.4 A, 4.1.2 A),
  form fields with no label (3.3.2 A), `<img>` rendered with no alt attribute (1.1.1 A), empty
  headings and skipped levels (1.3.1, advisory for a jump), a page with no `lang` (3.1.1 A),
  and text contrast (1.4.3 AA).
- The contrast check is real maths, not a heuristic: `parseColor` (hex, rgb/rgba,
  transparent), source-over `composite`, WCAG relative luminance, the 4.5/3/7 thresholds and
  the 24px or 18.66px-bold large-text rule. Backdrops are composited down to the white canvas;
  text over an image, gradient or unparseable colour counts as unmeasured, never as passing.
- Accessible names use the HTML-AAM order for the subset that can be checked (labelledby,
  aria-label, native name, title). `input type=submit` takes its name from its value; a
  decorative `alt=""` is a name but a missing attribute is a finding.
- `src/main/checks/a11yAudit.ts` opens the running preview in the existing sandboxed browser and
  injects a read-only DOM walk. `BrowserAutomation.evaluate` is the only new browser method.
  The walker collects facts only, so every judgement is testable without a DOM.
- Never throws, and never lets a non-audit look like a pass: no preview, an unreachable page
  or an unreadable payload comes back as `ran: false` with the reason.
- Wired as IPC `a11y:audit` + preload, into the orchestrator as reviewer evidence for frontend
  deliverables (capped digest, not a gate; a clean audit never claims conformance), and into
  `CompliancePanel` as an "Audit rendered page" button.
- Tests: `tests/a11y.test.ts` (29) + `tests/a11y-audit.test.ts` (6). One real bug caught: a
  form field with no name was reported twice (name rule and label rule).

## Round 5 (2026-11-29): R11 pre-run cost forecast (§8)

- `src/main/orchestration/costEstimate.ts` gained `forecastPlan`, which is now the one pricing rule the app
  uses. It sums one task per planned role at that role's measured average, taken from
  `store.roleCostStats()` (real `sessions.costUsd` joined to `tasks.role`). No rate table is
  invented because none exists: a provider publishes a `free` flag, not per-token prices.
- Unknown prices stay unknown. A role with no recorded history is named in `unknownRoles` and
  excluded from the total. When nothing at all is priced, `estimatedUsd` is `null` and the
  text says "unknown, not zero"; `$0.00` is never printed as a stand-in. Money is summed and
  compared in cents, so float noise cannot decide a refusal.
- Hard stop before dispatch, in all three dispatch paths: `executeJob` (start a run),
  `executeAssignedJob` (orchestrator-mode assignment) and `assignPrompt` manual mode. A plan
  whose priced total exceeds what is left of today's daily or project cap queues nothing:
  the job is marked `failed` with the reason, an unread `blocker` message explains it, and
  the run log records it. Spending exactly what is left is allowed; a cap of 0 is off.
  Unknown tasks cannot *prove* an overshoot, so they never trigger a refusal and are still
  bounded by the existing per-task cap check in `runQueue`.
- `src/main/orchestration/spend.ts` gained `headroom(...)`, the shared shape for "caps plus today's spend",
  used by both the gate and the IPC preview so they cannot disagree.
- Visible in the plan card before the owner commits: IPC `run:forecast` + preload
  `costForecast(projectId, roles)`, read-only and network-free, shown in `SimpleMode`'s plan
  card and in `AssignDialog` (which also disables the assign button and relabels it
  "Over budget"). The dispatch path re-costs the real plan, so the card is a preview.
- Forecast vs actual lands in the outcome report: `forecastVsActual` sums
  `store.taskCost(taskId)` (new per-task query) and prints
  "Cost: forecast ~$X, actual $Y". When engines reported no cost it says the actual is
  unknown rather than zero, and when the forecast was unknown the line is omitted.
- Tests: `tests/cost-forecast.test.ts` (11: arithmetic, per-task counting, unknown roles,
  unknown total, empty plan, cap refusal, equality pass, project cap, cap-offs, no refusal on
  unknown) and `tests/orchestrator-forecast.test.ts` (7: real-store pricing, today's-spend
  refusal, project-scope isolation, forecast-vs-actual, unreported cost, no forecast, and a
  full manual-mode refusal that asserts no task was queued). `tests/outcome.test.ts` gained
  2 for the cost line. A real bug was caught and fixed by these tests: `$1.20` against `$1.20`
  left was refused because of floating-point drift, now compared in cents.

## Round 6 (2026-11-29): R12 autopilot, one message to a build

The owner added R12 to R21 to the roadmap after round 4; this round cleared R12 whole.

- **R12a** `src/main/orchestration/autopilot.ts`: `runAutopilot(deps, input)` runs clarify, createPrompt,
  enhance, assign in that order and calls `report(stage)` after each finished stage. It never
  throws. A stop is a result: `{reason:'questions'}` with the questions and the brief (so an
  answer resumes the same text), or `{reason:'error', stoppedAt, error, stages}` with the
  stages that already ran. `autopilotLine` turns a result into one calm sentence, and
  `autopilotAction(intent)` decides skip, fix or build, so a question is never turned into
  work. An existing prompt doc can be passed in, so a hand-made prompt is enhanced rather
  than duplicated.
- **R12b** Setting `autopilot` in `AppSettings`, defaulting to true in `store.ts`, with a
  Switch next to Simple mode. Read as `!== false` everywhere so an old settings row that
  predates the field still means on.
- **R12c** IPC `autopilot:run`. The handler is built from the same named functions the
  existing `clarifyBrief`, `promptCreate`, `promptEnhance` and `assignPrompt` handlers use, so
  the two paths cannot drift. It reads the local intent first: a question returns `skipped`
  before any spend or provider call, a fix report is briefed as a repair of the existing
  project, anything else as a build. It runs through `capCheck`, so a spent-out day stops it
  before the first model call, and the assign step is the orchestrator's own plan path, which
  re-forecasts cost and refuses an overshoot before anything is queued.
- **R12d** Renderer: `useAutopilot` runs the chain from the composer and keeps a stopped run,
  so answering resumes. `AutopilotStatus` shows one line, or the questions when there are any.
  `Workspace`'s six-step bar becomes one line ("Step 3 of 6: Improving it") while autopilot is
  on. Regenerating an old turn never starts a run.
- Tests: `tests/autopilot.test.ts` (15: stage order, reports once per stage, resume from a
  supplied prompt, questions stop before prompt, error staging, non-Error rejection, the
  intent gate against the real classifier, and the line wording) and
  `tests/autopilot-setting.test.ts` (3: on by default, survives a reopen, does not clobber
  other settings).
- Honest limit: the run does not survive an app restart mid-flight. A stopped run lives in
  the renderer, so closing the window loses the staged brief. Re-asking reproduces it.

## Round 7 (2026-11-29): R13 dynamic team per project (Part 6)

- `src/main/orchestration/team.ts`: `checkTeam` validates the planner's proposed team. Role key must be a
  slug, never the orchestrator, never a role the project already has, at least one real
  instruction line, tier low/medium/high, skills limited to installed ids, at most 4 new roles.
  `reasoningFor(tier)` maps tier to reasoning effort; routing still picks the actual model,
  so no model brand is hardcoded into a role.
- `parsePlanAnswer(raw, validRoles, skillIds)` accepts a `team` array, validates it first, and
  lets a task be scheduled on one of those new roles. A role that is neither existing nor
  declared normalises to a real one exactly as before.
- `persistPlan` hires the declared members before scheduling: a real project agent on the
  owner's orchestrator engine, with its instructions, skills and reasoning effort. The agent
  catalogue is untouched, so a one-off specialist never becomes a permanent template. A role
  the owner disabled is never revived by a plan.
- `writesCode(role, projectId)` answers for plan-hired roles from a per-project record, so
  evidence checks, worktree isolation and path claims behave the same after a restart. An
  unknown role counts as a writer, the safe default because its deliverable is checked.
- The owner note names who was hired (`teamLine`), so a team change is never silent.
- Tests: `tests/dynamic-team.test.ts` (11). Gates: both tsc configs clean, vitest 728
  passed / 1 skipped.

## Round 8 (2026-11-29): R14 prompt improvement at every hop (Part 4)

- `src/main/orchestration/promptImprove.ts` is the hop. `improveRequirement` always emits the owner's
  `description` and `acceptance` verbatim, then an "Improved instructions" block. The
  requirement block can only gain instruction; it can never lose a requirement.
- Two sources for the improved block. With an optimizer model configured (the existing
  Settings → Prompt optimizer field), `IMPROVE_SYSTEM` asks for one tightened instruction.
  With no model, or a model that fails, an unusable rewrite or a thin one, a local pass
  restates the constraints instead. No paid call is required for the hop to work.
- Constraint preservation is real, not a claim. `hardConstraints` pulls the clauses that
  carry an obligation (must/never/only/at most/exactly/required...) and records the
  literals inside them (backticked identifiers, numbers, `900px`, and number words like
  "three"). `lostObligations` flags a rewrite that dropped a literal outright, or kept
  fewer than 60% of the clause's own words, so a paraphrase that keeps the substance
  ("never log the key" → "Do not ever write the key to a log") passes while a dropped rule
  does not. Restored clauses are re-inserted under "Constraints carried from the original".
  Comparing only modality words flagged every paraphrase (caught by tests), and a number
  written as a word was not treated as a literal (also caught).
- Token budget: `promptImproveBudget` (default 700) caps the rewrite only, never the
  verbatim requirement. `trimToBudget` keeps whole lines in order and cuts a single
  over-long paragraph at a word boundary. A missing, zero, negative or non-finite budget
  falls back to the default rather than disabling the cap.
- Wired into `runTask`, the one place every dispatched task prompt is built, so planner and
  manual assignment both go through it. `taskPrompt` takes the improved block and uses it
  in place of the raw Task/Acceptance section; with the hop off the prompt is byte-identical
  to before. Each hop writes one run-log line: source, token count, budget, obligations
  kept, how many were restored, and why no model rewrite happened.
- Failure never blocks work: a missing engine, a thrown error or an empty rewrite falls
  back to the local pass, and the hop is wrapped so that a bug in it leaves the original
  prompt untouched.
- Settings: `promptImprove` (on by default, read as `!== false` so an older settings row
  means on) and `promptImproveBudget`, with a Switch and the explanation in the existing
  Prompt optimizer section of Settings.
- Tests: `tests/prompt-improve.test.ts` (17: constraint extraction, paraphrase tolerance,
  literal loss, budget trimming, verbatim guarantee, restore path, thin and fenced rewrites,
  nonsense budgets) and `tests/orchestrator-improve.test.ts` (3: the real dispatch path with
  a faked engine, asserting the worker prompt carries the requirement verbatim plus the
  restored constraints, the local pass with no key, and byte-identical old shape with the
  hop off). Gates: both tsc configs clean, vitest 748 passed / 1 skipped.
- Honest limit: the hop runs before dispatch, so a rework retry (which re-enters `runTask`)
  gets a fresh improvement rather than reusing the first. That is deliberate, the retry
  brief usually differs, but it costs one optimizer call per attempt when one is configured.

## Round 9 (2026-11-29): R15 context compiler (§6)

- `src/main/orchestration/context.ts`: `compileContext(input)` is the one place a worker's context is
  assembled. It takes the task, ranked memory docs, chosen skills and index hits, and returns
  a single package: text, the skills that fit, a token count, the budget, per-section counts,
  the names it left out, and an `overBudget` flag. Pure, so it is testable without a store.
- Order is the order a worker needs: the task (counted, never trimmed: it is the owner's own
  text), then files whose whole point is a settled decision (`decisions.md`,
  `architecture.md`), then other memory, then skills, then code. Memory beats code for the
  budget, because a decision outranks a snippet.
- One hard budget: `settings.contextBudget`, default 6000 tokens, editable in Settings under
  Prompt optimizer. A missing, zero, negative or non-finite value falls back to the default
  rather than meaning "no cap". A block that does not fit gets one trim at a whole-line
  boundary and says so in the package (`[trimmed to fit the context budget; read ... in
  full]`), so a worker never mistakes half a note for the whole of it. A block with less than
  60 tokens of room is dropped by name instead of cut to uselessness.
- When the task alone exceeds the budget, `overBudget` is set and the package carries nothing
  else. That is logged, not silent: the run log says how many tokens the task needed.
- `contextLine(pkg)` writes one run-log line per dispatch: total of budget, tokens per
  section, and what was left out. So a thin prompt is always explainable after the fact.
- `IntelligenceEngine.compile` (which had its own char budget) is replaced by
  `gather(root, query, topN, snippetChars)`, which returns snippets as parts and leaves the
  single token budget to the compiler. `CompiledContext` in `shared/types.ts` is removed
  because nothing used it any more.
- Wired into `runTask`, the one place every dispatched task prompt is built, so planner
  assignment, manual assignment and rework all get the same package. The same package feeds
  `taskPrompt`, including its skill list, so the skills named in the prompt are exactly the
  skills that fit the budget. `taskPrompt`'s context section is retitled "Context for this
  task" since it now carries decisions and code, not only memory.
- On a model switch the package is not rebuilt from a different source: the routing fallback
  reuses the prompt already assembled, which is the point of compiling once per dispatch.
- Tests: `tests/context.test.ts` (7: section order, task never trimmed, partial fit inside
  budget, drop-by-name with the log line, nonsense budgets, per-section accounting, empty
  input) and `tests/orchestrator-context.test.ts` (3, real store and faked engine: decisions
  and memory and code all reach the worker prompt in one labelled package, the owner budget
  is honoured and the log records it, and two dispatches keep the same prompt shape so a
  fallback model gets the same brief). `tests/intelligence.test.ts` compile tests were
  replaced by `gather` tests.
- Honest limit: code snippets are ranked by the existing BM25 index and cut after the fact,
  so a very small budget can leave the worker with the head of a file rather than the most
  relevant function. The trim notice says so, and 6000 tokens is enough for six snippets.

## Round 10 (2026-11-29): R16 checks before merge (closing the R16 gap)

The worktree machinery already existed: one worktree per code task, serialized merges,
conflicts back to rework, orphan recovery. What was missing from the roadmap sentence was
"runs the checks" at integration, so a task that broke the project's build still landed.

- `src/main/checks/checkGate.ts`: `detectChecks` reads the project's own manifest and returns only
  checks the project ships (`npm run typecheck`, `npm run build`, `cargo check`, `go build`).
  Nothing is invented, no dependency is added, and an empty/unparseable manifest yields no
  checks rather than a guess. `runChecks` runs them, stops at the first failure, and captures
  each command's output; a command that cannot be spawned is a failure, never a pass.
- Spawned through `spawnTool`, so Windows `.cmd` shims resolve; 5-minute cap per check.
- Orchestrator: the gate runs in the task's **worktree** before `integrate`, so a failing
  check leaves the project untouched. The task goes to `rework` with the output in its review,
  the model outcome is recorded, and the worker gets the failing output plus the planner
  follow-up. A project with no declared checks keeps the previous behaviour, stated in the log.
- Tests: `tests/check-gate.test.ts` (7) and `tests/orchestrator-checkgate.test.ts` (2, real
  store and Git, project script exits 1). Gates: both tsc configs clean, vitest 767/1 skipped.
- Honest limit: typecheck/build only. A project whose only verification is its test suite gets
  no gate here; R18 covers suite-level repair after delivery.

## Round 11 (2026-11-29): R17 lean-code gate

- `src/main/checks/leanGate.ts`: `leanCheck(files)` is the pure screen; `leanGate(root)` reads the
  workspace's own `git diff` plus untracked files (a studio-written file is untracked until
  staged, and staging the owner's work is not the gate's job). Four findings: a copied block
  of six significant lines, a private declaration nothing in the change uses, a dependency
  added to `package.json` that nothing in the change imports, and a change over 800 added
  lines.
- Only duplication blocks. The other three are advisory because the diff cannot prove them:
  a declaration or dependency may be used by a file outside the diff, and a big task is not
  wrong by itself. A false block would cost a whole rework round. Advisory findings are
  appended to the reviewer's evidence, so a judgement call is reviewed, not enforced.
- Untouched by the screen: lockfiles, images, fonts, archives, minified bundles,
  `node_modules`/`dist`/`build`/`.coverage`. Scanned at most 6000 added lines, and the
  summary says when it capped.
- Never a silent pass: not a Git repository, a missing workspace, or no text change comes
  back as `ran: false` with the reason.
- Orchestrator: runs after the evidence check and before the project's own integration
  checks, inside the task's worktree, so a block leaves the project untouched. A blocking
  finding sets the task to `rework` with the findings in the review and in the worker's
  message (plus a planner follow-up while attempts remain).
- Tests: `tests/lean-gate.test.ts` (20) + `tests/orchestrator-leangate.test.ts` (1, real
  store and Git: the duplicated first deliverable is blocked, the repaired retry merges).
  Gates: both tsc configs clean, vitest 788 passed / 1 skipped.
- Known limit: duplication is exact text after whitespace collapse, so a copy with every
  identifier renamed passes. That is a reviewer's call, not a regex's.

## Round 12 (2026-11-29): R18 self-repair loop on the built project

- `src/main/orchestration/repair.ts`: `selfRepair(ports, rounds)` is the loop over four ports
  (`check`, `fix`, `roles`, `stopped`), so the decision logic is testable without a store,
  Git or Electron. It runs the project's checks, turns each failure into a fix task
  carrying the failing command and its output, dispatches them, and runs the checks again
  to prove the fix. `fixed` means failed first and passes last; a check that never ran is
  never counted as a pass.
- Bounded: `rounds` (default 3 via `selfRepairRounds`), and each fix brief states how many
  attempts remain, so a worker knows it is a bounded repair rather than a redesign. The
  brief forbids deleting, skipping or weakening a test, and forbids changing the command.
- Routing per gate: typecheck/tests/build go to `backend`, a broken render goes to
  `frontend`, falling back to `assistant` and then to any real worker. `withVisual` folds
  visual QA problems into the same shape, so a page that fails to render is repaired by
  the same loop, and a broken page counts as a real failure even in a project with no
  command checks.
- `checkGate.detectChecks(root, scope)` gained `repair`, adding the project's own `test`
  script. The merge gate keeps the narrower typecheck/build scope.
- Orchestrator `repairProject` runs after `runQueue` in all three dispatch paths, in the
  project folder itself. Fix tasks go through `persistPlan` and `runQueue`, so the cost
  forecast, spending caps, worktree isolation and retry limits apply unchanged. The
  outcome report carries the repair summary; the run log carries the full account.
- Setting `selfRepair` (on by default, `!== false` so an older row means on) with a Switch
  in Settings.
- Tests: `tests/repair.test.ts` (22), `tests/orchestrator-repair.test.ts` (3, real store,
  Git and a project whose test script fails: the fix is queued as a real task with the
  failing output, the project is really repaired and the rerun proves it), 
  `tests/repair-setting.test.ts` (4) and 2 in `tests/outcome.test.ts`.
- Known limit: repair is bounded by the round count. A failure that needs a scope change
  (a missing dependency, a wrong architecture) is reported as still failing rather than
  escalated; R19 is the item that adds escalation.

## Round 13 (2026-11-29): R19 model escalation

- `src/shared/routing.ts` gained the tier ladder and the escalation rule. `TIER_LADDER`
  is `free → low → medium → high`, the profile's existing `costTier`, which the owner
  already overrides per model, so no model brand is hardcoded. `nextTier` steps one rung.
- `escalationReason(attempts, confidence)` is the trigger: two failed verifications, or a
  reviewer confidence below `LOW_CONFIDENCE` (0.5), which escalates even on the first
  failure. A missing, out-of-range or non-numeric confidence is "did not say", never low.
- `escalateModels` re-ranks the pool with the existing router and keeps only models on the
  nearest tier strictly above the failed one; the failed model is never retried, and the
  router's own ranking decides order inside the tier (so the owner's cost preference
  still applies). At the top of the ladder, or when nothing above it exists, the strongest
  other ranked model is used and the line says so instead of claiming a climb.
- `src/main/orchestration/review.ts`: the reviewer may state `confidence` in its JSON verdict (number or
  numeric string, 0-1); the prompt now asks for it. Stored per task via a new
  `tasks.reviewConfidence` column (migration, store read and write). So a low-confidence
  review survives a restart and still escalates the retry.
- `src/main/orchestration/orchestrator.ts`: the trigger is computed from the stored `attempts` and
  `reviewConfidence` before routing. An escalated retry takes the tier-up chain; one
  `escalation` run-log event records the failed model, both tiers and the reason. A
  confident first attempt keeps the previous routing unchanged.
- Tests: `tests/escalation.test.ts` (14) and `tests/orchestrator-escalation.test.ts`
  (3, real store and a scripted endpoint). Gates: both tsc configs clean, vitest 836
  passed / 1 skipped.
- Known limit: escalation moves up the cost tier because that is the only capability
  ladder the profiles carry. Two models on one tier cannot be escalated between; the pool
  fallback is used and named. Spending caps in `runQueue` still stop a paid escalation.

## Round 14 (2026-11-29): R20 relevant skills only, R21 minimal interface

- **R20** `src/main/extensions/skillMatch.ts`: `matchSkills` decides the skills for one task. Name
  hit 3, description hit 1, scored against title + description + acceptance. A name hit
  stands alone; a description hit must be a word of six characters or more, so a generic
  "page" or "test" cannot attach a playbook to every task. Plurals fold, function words
  are dropped, and `MAX_TASK_SKILLS` (6) caps the list best first so the token budget cuts
  the worst, not the best. `skillBlocked` refuses an owner-switched-off skill and one the
  scan rated DO NOT INSTALL or CRITICAL, reading the stored report as well as the flag.
  Mandatory skills are always in; an owner binding adds one point but never outranks a
  real name match.
- `runTask` now calls it in place of the "every bound skill" filter, and logs both halves:
  refused skills by name, and how many installed skills did not match.
- **R21** `src/main/checks/backgroundChecks.ts`: security, compliance and the rendered
  accessibility audit report as one block in the run's chat outcome. Each stage is
  isolated; a stage that throws or an audit with no preview says "did not run" with the
  reason and is never counted as a pass. `outcome.ts` gained `checks`, all three dispatch
  paths pass it, and a manual run now closes with an outcome message at all. The security
  scan is cached once per run, so the reviewer and the report share one walk.
- Tests: `tests/skill-match.test.ts` (13), `tests/orchestrator-skills.test.ts` (3),
  `tests/background-checks.test.ts` (5), `tests/minimal-ui.test.ts` (4) and 2 in
  `tests/outcome.test.ts`. Gates: both tsc configs clean, vitest 863 passed / 1 skipped.
- Known limit: matching is word overlap, not embeddings. A useful skill that shares no
  vocabulary with the task is skipped, and the run log names it so the owner can bind it.

## Round 15 (2026-11-29): stop the test suite filling the disk (driver fix)

The driver reported a failing gate. Both typechecks were already clean; `vitest run` failed
39 files with `No space left on device`. The cause was the suite itself: every test makes an
`mkdtempSync(join(tmpdir(), 'ventriee-…'))` folder and nothing removes it, so 25,466
folders and about 13 GB had piled up in the shared system temp and `C:` had 960 KB free.

- `tests/globalSetup.ts`, wired as `globalSetup` in `vitest.config.ts`, deletes `ventriee-*`
  folders in the system temp older than 30 minutes at the start of each run. Only this
  repo's prefix is touched, because the temp folder and `node_modules` are shared with
  other checkouts, and the window means a run in progress is never disturbed.
- Fixtures stay in the real system temp on purpose. Moving them into the repo was tried and
  broke two honest tests (`worktrees.test.ts` and `lean-gate.test.ts` both assert a folder
  is outside a Git repository; inside the repo it is not). The product behaviour was
  correct, so the fixtures went back rather than the assertions being weakened.
- The sweep removes with `rmdirSync` first and only falls back to `rmSync` on `ENOTEMPTY`:
  on Windows `rmSync` retries for ~100 ms on a directory another process still holds open,
  and one locked folder per terminal test made a naive sweep cost 77 s against 73 ms.
- Tests: `tests/temp-sweep.test.ts` (3: stale removed, fresh kept, foreign prefix kept,
  stale-with-content removed). Gates: both tsc configs clean, vitest 866 passed / 1 skipped.
- Honest limit: this bounds the leak, it does not remove it. Fixtures are still never
  deleted by the test that made them, and a fixture held by a process older than 30 minutes
  is skipped rather than collected. Fixing the ~140 call sites was out of scope for a
  driver fix.

## Round 16 (2026-11-29): R22 video adapter, create-then-poll

- `src/main/engines/mediaPoll.ts`: `createThenPoll(spec, io)` is the shared job runner video and 3D
  providers need. Submit once, wait, poll with exponential backoff to a cap, and stop on
  done, failed, or a hard deadline. Every network call and the clock are injected, so
  timeout, failure and a stalled provider are tested with no real wait. A submit failure,
  an unreadable status, a provider failure and a timeout are results, never throws. A
  timeout calls the optional `cancel` first, so a stalled job is not left running and
  spending; a failing cancel never hides the real reason. One unreadable status is
  tolerated and retried, not treated as a dead job.
- `src/main/engines/media.ts`: the Luma adapter is real. `lumaVideo` submits one ray-3.2
  text-to-video generation to `https://agents.lumalabs.ai/v1/generations`, polls
  `GET /v1/generations/{id}`, then downloads the presigned URL, which is fetched without
  the key because it carries its own signature. Held to the endpoint's own rules:
  `duration` is a string (`5s`/`10s`), resolution maps from the requested height
  (540p/720p/1080p), and the visual direction is appended to the prompt as it is for images.
  Credits are recorded when the provider reports them (`usage.credits_charged`) and stay
  unknown when it does not.
- `src/shared/media.ts`: `luma-video` now reports `produces: true` with its real limits
  (six aspect ratios, 5s/10s only, up to 1080p), labelled "Luma video (Ray 3.2)", reading
  `LUMA_AGENTS_API_KEY`. A new `durationOptionsSec` lets a provider accept a short list
  rather than a range, so a 7s request is refused in words before anything is sent instead
  of being silently rounded. `unitCostUsd` stays `null` because Luma bills in credits whose
  dollar value depends on the account plan; the price is unknown, not zero.
  `withExtension` learned `.mp4`, `.webm` and `.glb`.
- `MediaJobResult.cost` carries what the provider said it charged, so a run can state the
  real charge beside the estimate.
- `MediaPanel`: a Seconds field for video, and switching to video gives the path the mp4
  extension. Minimal, no new screen (R21 holds).
- IPC unchanged in shape: `media:generate` now reaches a real video adapter through the
  same check-then-produce path and the same spending cap.
- Tests: `tests/media-poll.test.ts` (10) and `tests/media-luma.test.ts` (12), plus updated
  assertions in `tests/media.test.ts`. Three real bugs were caught by these tests and
  fixed: backoff started from the 30s initial wait rather than the poll interval (so the
  first gap after the first status read was a minute), `model/gltf-binary` produced no
  `.glb` extension, and the duration refusal test had to name the adapter because OpenAI
  is tried first for a video job and refuses it as "does not produce video".
- Live calls need `LUMA_AGENTS_API_KEY` in the environment; the transport is tested against
  a fake, so the only untested part is the live HTTP round trip.
- Honest limits: no cancel. Luma has a delete endpoint, not a cancel, so a timed-out
  generation is reported and left rather than deleted. A presigned URL expires after an
  hour, so the download happens immediately after completion inside the same run.

## Round 17 (2026-11-29): the driver's failing gate was the suite, not the product

The driver reported `AttachConsole failed` twice plus a 5000 ms timeout in
`tests/orchestrator-context.test.ts`. Neither reproduced on an idle machine: the
named test finishes in 434ms, five runs out of five, and the full suite passes.
Both were load artifacts, and both were real enough to fix.

- **The timeout was the 5s default against real I/O.** 144 worker processes on 12
  cores drove down a real SQLite file, real Git repositories and spawned shells
  for each test. `vitest.config.ts` now sets `testTimeout`/`hookTimeout` to 30s.
  A genuine hang still fails, it just needs half a minute. Verified by breaking the
  machine on purpose: ten busy-loops pinning every core now leave the suite green
  (`890 passed / 1 skipped`).
- **`tests/git.test.ts` had the same problem at its own ceiling.** It runs about
  twenty real `git` processes and reached 31.2s under the same load, so its 30s
  was raised to 60s, matching the other real-Git suites in the repo.
- **`AttachConsole failed` was a real product bug, not test noise.** `node-pty`
  spawns the OS ConPTY by default; on kill the OS ConPTY forks
  `conpty_console_list_agent`, which calls `AttachConsole` and dies on Windows 11,
  printing a stack trace. That happens in the real app on every terminal close,
  and in tests it read as a crash. `src/main/editor/terminal.ts` now exposes
  `spawnOptions` and passes `useConptyDll: true`, using pty's shipped ConPTY,
  which never forks that helper.
- Checked before switching, so this is not a blind flag: with the bundled ConPTY a
  real shell still starts, still echoes a computed answer, still resizes (`resize`
  then read `WindowSize.Width` back as 120) and still leaves no orphan process
  (`spawned=3 leaked=0`, checked with the same three shells on both paths).
  Terminal tests also dropped from 17.6s to 7.6s.
- New test in `tests/terminal.test.ts` actually guards it. The helper writes to
  the inherited stderr handle, so patching `process.stderr` inside the test runner
  cannot see it: the test spawns a child that uses the service's own
  `spawnOptions`, closes the shell, and asserts its real stderr. Confirmed to fail
  when the flag is flipped back to `false` and pass when restored.
- No roadmap item was started this round, deliberately. A round that leaves the
  gate red poisons every round after it.

## Round 18 (2026-11-29): R23 second video adapter and Higgsfield

- `src/main/engines/media.ts`: two real adapters on the R22 runner. **Runway** (`gen4.5`):
  `POST /v1/text_to_video`, poll `GET /v1/tasks/{id}`, download `output[0]`, with the
  required `X-Runway-Version: 2024-11-06` header on every call. gen4.5 only makes
  `1280:720` or `720:1280`, so the requested ratio picks one instead of pretending to
  honour 1:1; 2-10 whole seconds; `DELETE /v1/tasks/{id}` cancels a timed-out job and
  Runway refunds it. **Higgsfield**: one lifecycle for both modalities, credential as
  `Authorization: Key <id>:<secret>` (one variable holds both), images to
  `/higgsfield-ai/soul/standard`, video to `/bytedance/seedance-2.5/text-to-video`, polled
  at `/requests/{id}/status` and cancelled at `/requests/{id}/cancel`. Its four terminal
  states are all handled: `nsfw` is reported as content moderation, 403 as an empty
  balance, 429 as a full queue.
- `src/shared/media.ts`: `MediaCapability.perSecondUsd` + `mediaPriceUsd` price a timed job
  from a published per-second rate, so a 5s Runway clip shows `$0.60` (12 credits/s at
  $0.01) in the brief and forecast. Higgsfield publishes no dollar rate, so it stays
  unknown, never free. Two adapters replaced their "not connected" entries; the registry
  now has five (`openai-images`, `luma-video`, `runway-video`, `higgsfield-image`,
  `higgsfield-video`).
- A real bug was caught while testing: `refusal` bounded a duration but never checked it
  was whole, so `4.5s` was accepted and then rounded to `5`. It is refused in words now.
  The download also takes the extension from the served `content-type`, so a webm served
  for an mp4 request is written as `.webm` rather than mislabelled.
- `MediaPanel`'s empty state names the three video variables and Higgsfield's key shape.
- Tests: `tests/media-runway.test.ts` (15) and `tests/media-higgsfield.test.ts` (16).
  Two assertions in `tests/media.test.ts` and `tests/media-adapter.test.ts` were updated
  for the five-adapter registry, not weakened.
- Gates: both tsc configs clean, vitest 920 passed / 1 skipped.
- Honest limits: no live HTTP round trip for either provider (both need the owner's key;
  the transport is faked). Runway's output URLs expire in 24-48 hours, so the download
  happens inside the same run. Higgsfield can only cancel a queued request; a running one
  answers 400, which the runner swallows so the real reason survives.

### Round 19 (2026-11-29): R24 3D assets

A 3D job now runs on the same create-then-poll runner as video:

- `src/shared/media.ts`: `MediaCapability` gained `maxPromptChars`, because Meshy rejects a
  prompt over 800 characters instead of trimming it. The refusal names the limit and the
  actual length rather than sending a request that would fail.
- New adapter `meshy-3d` (text to GLB, `MESHY_API_KEY`). Meshy's documented flow is two
  calls: `mode: preview` returns a task id, then `mode: refine` with that id returns the
  final model. `src/main/engines/media.ts` does both through `createThenPoll`, asks for
  `target_formats: ['glb']`, sums `consumed_credits` into the reported cost, and cancels
  with `DELETE` (which only refunds a task still pending, so a running one answers 409 and
  the runner lets the real reason win).
- `src/main/engines/mediaPoll.ts`: `MODEL_TIMING` (20 s poll, 8 min cap) because a refined mesh
  takes far longer than an image.

The build side, which was the half of R24 that actually reaches the user:

- `src/shared/threeD.ts`: `wants3D` decides whether a task is about 3D at all, and
  `threeDGuidance` writes the block the worker reads: the real GLB paths with measured
  sizes, a 5 MB budget that says plainly when a model is over it, a lazy-loading rule, a
  reduced-motion rule, and a note that a canvas with no size renders nothing. With no model
  in the project it says so and names `MESHY_API_KEY` instead of inventing a path.
- `src/main/checks/threeD.ts`: `findModels` walks the project for `.glb`/`.gltf`, skipping
  `node_modules`, `dist` and `build`; `readCanvases` reads each canvas's box, backing buffer
  and existing context.
- `src/main/checks/visualQa.ts`: visual QA now reports a canvas with no size, no context, or a
  zero-height buffer as a real defect. It reports one root cause per canvas, because a
  collapsed canvas trivially has no drawing buffer and listing both says nothing extra.
- `src/main/orchestration/orchestrator.ts`: a code-writing task whose text wants 3D gets the block
  appended to its prompt, and the event log records whether a model was found.
- `src/main/extensions/skillMatch.ts`: `threejs` folds to `three`, so a skill named `threejs-webgl`
  now matches a task that says "three.js". That was a real miss: the two spellings produced
  different tokens.

Tests: `tests/media-meshy.test.ts` (8), `tests/threeD.test.ts` (18),
`tests/orchestrator-threeD.test.ts` (3), plus updates to the media, skill-match and
visual-QA suites.

- Gates: both tsc configs clean, vitest 953 passed / 1 skipped.
- Honest limits: no live Meshy call (it needs the owner's key and spends credits; the
  transport is faked, and the request shapes come from Meshy's published v2 docs). Only
  text-to-3D is wired; image-to-3D exists in Meshy's API but no UI path sends a reference
  image yet, so it is not claimed. `maxPromptChars` is enforced by refusal, not by trimming,
  because silently cutting a prompt changes what the user asked for.

## Round 20 (2026-11-29): R25 lean-code gate that blocks bloat

Round 11 shipped the gate with only duplication blocking. Every other rule was advisory
because the diff alone cannot prove a declaration or a dependency is unused. This round
supplies the proof instead of lowering the bar.

- `src/main/checks/leanGate.ts`: `leanCheck(files, options)` takes the whole project's text
  (`options.project`), the task's own text, and the planner's difficulty. `leanGate(root,
  options)` builds that text from `collectFiles` (the existing project walker), leaving
  manifests out: a package naming itself in `package.json` is not a use.
- **Dead code now blocks** when the whole project was read and the name appears only in
  its own declaration. Word-boundary matching, so `total` is not "used" by `subtotal` or
  `grandTotal`. An export is still never blocked (it is the file's public surface), and a
  private helper another project file calls is not reported at all. With only the diff
  read, the finding stays advisory and says so.
- **A new dependency now blocks** when nothing in the project mentions it and the task
  never asked for it. A package the task named is not a finding at all, which is the
  difference between "bloat" and "what was requested".
- **Oversized now blocks** against the task's own size: `DIFFICULTY_LINES` is 200/400/800
  added lines for low/medium/high, and more than twice the estimate is a blocking finding
  that names both numbers. With no estimate the old 800-line advisory remains rather than
  failing work nobody sized.
- The partial-walk notice is in the summary: `(the project is too large to read whole, so
  unused code is advisory)`. A cap that hides proof is stated, never silently a pass.
- `orchestrator.ts` passes `task.difficulty` and the task's title, description and
  acceptance, so the gate judges the change against what was actually asked.
- Tests: 15 new in `tests/lean-gate.test.ts` (blocking and advisory paths, false-positive
  cases: export, cross-file caller, longer-identifier neighbour, task-named dependency,
  unestimated size) and 1 new in `tests/orchestrator-leangate.test.ts` (a real Git worktree
  and a real project tree: the orphan helper blocks, the file is not merged, the retry is
  what lands). Gates: both tsc configs clean, vitest 965 passed / 1 skipped.
- Honest limits: no TypeScript type checker. The installed TypeScript 7 only exposes an
  LSP-backed API, and spawning a language server per task is not worth it, so "unused" is
  identifier word matching: a name mentioned in a string or a comment counts as used, which
  errs towards passing bloat rather than blocking correct code. Type-only usages are real
  uses here, which is the same direction.

## Round 21 (2026-11-29): R26 skill ranking behind a pluggable scorer

R20 matched skills by word overlap with a hand-scored name/description split. It worked,
but it could not tell a rare word from a common one: a task that said "scroll" scored the
same for a skill that is about scroll pinning and one that mentions "animation" in passing.

- `src/main/knowledge/bm25.ts` (new): `bm25(query, docs, options)`, `docOf(tokens)` and
  `stemToken`. One implementation of the maths, no clock, no store, no disk.
  `intelligence/index.ts` now calls it instead of its own copy, so the project index and
  skill matching cannot drift apart. `stemToken` moved here for the same reason, and the
  index keeps a local `const stem = stemToken` so the rest of the file reads as before.
- `src/main/extensions/skillMatch.ts`: `SkillScorer` is the seam, `score(task, skills) -> number[]`.
  A score of 0 means "does not fit", so the scorer owns relevance as well as order: a
  ranker that knows synonyms can match where BM25 cannot. `bm25SkillScorer` is the
  default and reports `id: 'bm25'`. `matchSkills` returns `scorer` so the run log says
  which ranker decided.
- The relevance gate survives, deliberately. BM25 on its own would attach a playbook to
  every task that shares one common word; a name hit still always counts, and a
  description hit still needs a distinctively long (six-letter) word. Length is measured
  before stemming, so "spacing" is distinctive even though it stems to "spac".
- A name token counts three times, so a skill named for the thing still outranks one that
  merely mentions it. The alias table gained four entries that people genuinely write as
  different words (`navbar`/`navigation`, `auth`/`authentication`, `a11y`/`accessibility`)
  and stays short on purpose: a synonym list that grows quietly starts matching things
  nobody meant.
- A scorer that throws, or returns a short or NaN array, never costs the worker its
  skills: the default scores instead, a non-finite score counts as no fit, and the log
  names the scorer that actually decided.
- `orchestrator.ts` logs which skills matched and by which ranker, best first, beside the
  existing "refused" and "did not match" lines.
- Tests: `tests/r26-skill-scorer.test.ts` (17: the shared BM25 maths, rare-word beats
  common-word, repeated-term weighting, empty query, stemming, the ranker id, ranking by
  a rare word, matching through an alias and through a plural, name beats description,
  the incidental-word refusal still holding, a custom scorer, a throwing scorer falling
  back, a NaN score treated as no fit, a custom scorer still capped best first).
  `tests/skill-match.test.ts` and `tests/orchestrator-skills.test.ts` pass unchanged in
  intent.
- Also fixed, because it blocked the gate: `tests/lsp-real.test.ts` failed on the full run
  at 23.5 s while passing alone in 2.9 s. The test's own 90 s ceiling was never the
  binding one; `LspServer.request` defaulted to 20 s, and a cold basedpyright indexing the
  workspace under full-suite load exceeded it. The default is now 30 s, with the reason in
  a comment. That is the same load class as Round 17, not a product defect.
- Gates: both tsc configs clean, vitest 982 passed / 1 skipped (150 files, 149 passed).
- Honest limits: still lexical. A useful skill that shares no vocabulary even through the
  short alias table is skipped, and the run log names it so the owner can bind it. BM25
  has no notion of a field's importance beyond the name weighting, and no headings are
  indexed separately because a skill's stored record carries only name and description.

## Round 33 (2026-11-29): R31 area 7, tests

Ponytail pass over `tests/`. No behaviour change, no test weakened. Tests are not
covered by either tsc config, so the compiler cannot find dead imports there; a scan
over all 154 test files found exactly one genuinely unused named import.

- **One shared `vi.mock('electron', …)` block.** The orchestrator suites built a
  Store, and each mocked `electron.safeStorage` with the identical ten-line factory.
  `tests/fixtures/electron.ts` now exports `mockElectron()`; `orchestrator-context`,
  `-improve`, `-skills` and `-threeD` call `vi.mock('electron', () => mockElectron())`.
  The `credentials.test.ts` mock is different (it spies on a `storage` object), so it
  stays as it is.
- **One shared `git` helper.** Five suites ran real Git and each defined the identical
  `git(cwd, ...args)` wrapper with the same name/email/signing options.
  `tests/fixtures/git.ts` now exports it; `lean-gate`, `orchestrator-checkgate`,
  `-leangate`, `-repair` and `-worktrees` import it, and each also drops the now-unused
  `import { execFileSync } from 'node:child_process'`. `git.test.ts` keeps its
  `new GitService()`, and `git-editor.test.ts` keeps its different local wrapper.
- **`routing.test.ts`** imports `CODING_FLOOR_B` but never uses it; removed.
- Net removal: 10 files changed, 14 insertions(+), 52 deletions(-), a net 38 fewer lines
  across the touched files, plus the two small fixtures that replace nine duplicated
  copies. `git diff --shortstat` over the whole commit is 12 files (10 modified + 2 new
  fixtures), +19/-52.
- Gates: both tsc configs clean, `vitest run` 1040 passed / 1 skipped.
- Honest limits: consolidation stops at what is truly identical. The media suites'
  `deps` functions differ only by provider key, the `new Orchestrator({...})` blocks
  differ in their injected services (worktrees vs not, custom stores), and the remaining
  repeated import headers are per-file requirements, so none of those are merged. The
  temp-dir `mkdtempSync(join(tmpdir(), …))` idiom is 117 sites across 81 files with 108
  distinct prefixes, so sharing a helper for it would save little and churn a lot; it is
  left as the deliberate per-test fixture it is.

## Next round starts here

R31, the ponytail pass, area by area in the brief's order, one area per round and each
round a net removal of lines:

1. `src/main/orchestration/orchestrator.ts`. Done, round 26.
2. The rest of `src/main`. Done, round 27.
3. `src/shared`. Done, round 28.
4. `src/renderer/src/components` and `panels`. Done, round 29.
5. The rest of `src/renderer`. Done, rounds 30-31.
6. `src/preload`. Done, round 32.
7. `tests`. Done, round 33.

All roadmap items R1-R31 are now implemented and verified. Remaining work is the
owner-gated items under "Needs the owner".

R30 needs one owner-gated step: run `node scripts/checks/r30-check.mjs` on a signed-in profile to
capture the chat page under autopilot, the Build page, Compliance and Media. The script
stops with "AUTH REQUIRED" rather than pretending it checked anything.

Two honest gaps carried forward from R11:

- The forecast prices a plan from measured per-role history, not from a provider rate card.
  No provider in this repository publishes per-token rates, so a role with no history is
  reported as unknown. A first-ever run therefore shows "unknown, not zero" and is bounded
  only by the per-task cap check already in `runQueue`.
- The plan-card forecast shown before dispatch prices the selected team (one task per
  selected role), while an orchestrator plan may expand into more tasks. The dispatch path
  re-forecasts the real plan and refuses there, so the card is a preview and the gate is
  authoritative.

## Needs the owner

- Jev + RAG: the owner wants retrieval paired with TypeSafe AI's Jev decision model (filtering, reranking, answerability gating, routing with structured probabilities). Which Jev package or API to use is the owner's choice; until then keep retrieval pluggable so a Jev scorer can sit in front of it.

- An OpenAI API key (or another provider's key) to generate a real image end to end. The
  image adapter is implemented and tested against a fake transport; the live HTTP call is
  the only untested part.
- A Luma API key in `LUMA_AGENTS_API_KEY`, a Runway key in `RUNWAY_API_KEY`, or Higgsfield
  credentials in `HIGGSFIELD_API_KEY` (as `key id:secret`) to generate real video or a
  Higgsfield image end to end. All four adapters are implemented and tested against a fake
  transport; the live HTTP round trip is the only untested part.
- A Supabase project and keys if cloud sync or remote should be exercised for real. This
  also gates the R30 screenshot pass: `scripts/checks/r30-check.mjs` cannot create a project until
  a real session exists, because every non-auth IPC channel refuses without one. Sign in
  once in the window it opens, then re-run.
- Paid provider keys and a budget decision for any non-local model work.
- Legal sign-off on every finding marked `legalJudgement`.

## Known limits carried forward

- The compliance screen still never decides which law applies. Jurisdiction only groups
  findings by regime; every finding keeps its `legalJudgement` flag where a lawyer is needed.
- The jurisdiction list is coarse for Europe (EU/EEA, UK) and now names six US states
  (California, Virginia, Colorado, Connecticut, Utah, Texas) plus US-federal. No rule is
  cited to any other state's statute, and whether a statute applies at all depends on that
  statute's revenue or volume threshold, which the screen does not evaluate.
- Accessibility is now checked twice: statically for alt text (`compliance.ts`) and at
  runtime for names, labels, heading order, page language and rendered contrast
  (`a11yAudit.ts`). The runtime pass covers one viewport of one rendering, and automated
  checks catch a minority of real barriers: keyboard traps, focus order and screen-reader
  announcements still need a person.
- Dependency licences are now read from real metadata (installed `package.json`, else the
  lockfile) and classified against the project's own licence. The licence *text* is never
  read, so a package whose metadata misstates its licence is believed, and compatibility
  between two dependencies is not analysed.
- Media: OpenAI images, Luma video (Ray 3.2), Runway video (Gen-4.5) and Higgsfield (SOUL
  images, Seedance 2.5 video) are implemented; audio and 3D adapters are still registered as
  incapable. Video is a multi-minute job, so a generate request holds the IPC call until the
  provider finishes or the 10-minute deadline cancels the wait. Prices are shown as unknown
  where the provider publishes none (Luma credits, Higgsfield, OpenAI per-image); Runway is
  the only one with a published dollar rate, 12 credits a second at $0.01 a credit.
- The lean-code gate now proves unused declarations and dependencies against the whole
  project, and sizes a change against the planner's difficulty estimate. It still has no
  type checker, so a name mentioned in a string or comment counts as a use, and the
  installed TypeScript 7 exposes only an LSP-backed API. A copied block whose identifiers
  were all renamed remains invisible to it.
- Self-repair only fixes what the project's own commands and a rendered page can show. It
  runs after a run finishes, so a project with no `typecheck`, `build` or `test` script
  and no preview gets no repair pass at all, and that is stated rather than passed over.
- Escalation moves up the cost tier, the only capability ladder the model profiles carry.
  A reviewer only escalates when it states a confidence; a reviewer that stays quiet is
  treated as neutral, not as unsure.
- Skill matching is lexical BM25 over name and description behind a `SkillScorer`
  interface, not embeddings: a skill that shares no vocabulary with its task (even
  through the short alias table) is not offered. The run log names every skipped skill
  so the owner can bind it, and the cap plus the token budget still apply.
- The background checks are read-only evidence, not a release gate. Security is
  pattern-based, compliance never decides law, and a clean accessibility audit is not
  conformance. Each stage can be absent and then says it did not run.


## Round 22 (2026-11-29): R27 self-repair for projects without scripts

- `src/main/checks/checkGate.ts`: `detectChecks(root, scope, lookup)` falls back to
  `derivedChecks` when the project declares no check of its own, so a folder with no
  `package.json` scripts, no `Cargo.toml` and no `go.mod` is still verifiable. `lookup` is
  the existing `findExecutable` by default and is injected in tests.
- What is derived, and only when it can actually run:
  - `tsc --noEmit -p <tsconfig|jsconfig>` when the config file exists **and** the project
    ships `node_modules/typescript`, run through `node` so no global version is assumed.
  - `node --check <file>` for `.cjs`, `.mjs`, and `.js` files that the runtime would treat
    as CommonJS. A `.js` file written with `import`/`export` is skipped unless the manifest
    declares `"type": "module"`, because `node --check` would otherwise report a module
    file as a syntax error. Verified against the real runtime both ways.
  - One `python -c` call for every `.py` file, using `compile()` rather than
    `python -m py_compile`, so the check writes no `__pycache__` into the owner's project.
- Nothing is installed, no dependency is added, no command writes to the project. Per-file
  checks run only in the repair scope (`scope: 'repair'`); the merge gate gets the
  whole-project `tsc` only, so a merge is not 40 processes. Capped at 40 files, and the
  label carries the count.
- Nothing derivable stays `ran: false, ok: true` with a reason that now names the gap
  ("and none could be derived from what is installed") rather than an empty pass.
- Tests: `tests/r27-derived-checks.test.ts` (8). Gates: both tsc configs clean,
  vitest 990 passed / 1 skipped.
- Honest limits: a plain HTML project gets no derived command check. Its real check is the
  rendered page, which visual QA already looks at and `withVisual` folds into the same
  repair loop, so that path is covered by looking rather than by parsing. Python is
  syntax-checked, not type-checked, because no type checker is assumed to be installed.

## Round 23 (2026-11-29): R28 licence checks from real metadata

- `src/shared/licenses.ts` (new, pure): `licenceOf` maps a real metadata string to one id
  and one class (permissive, weak copyleft, strong copyleft, network copyleft).
  `-only`, `-or-later` and a trailing `+` collapse to the same obligation;
  `(MPL-2.0 OR Apache-2.0)` takes the milder branch because a consumer may choose, while
  an `AND` with an unknown half is unknown. `UNLICENSED`, `SEE LICENSE IN x`, an empty
  field and an unrecognised id stay unknown, never permissive. The old array-shaped
  `licenses` field is read too, since old packages still publish it.
- `dependencyLicenceFindings` compares each dependency with the project's own licence and
  reports only stronger obligations, grouped by licence, so forty GPL packages are one
  question with one citation. `fontLicenceFindings` reports a bundled font file with no
  licence file beside it.
- `src/main/checks/licenceScan.ts` (new, the only part that touches disk): reads each package's
  installed `node_modules/<name>/package.json` (scoped names included, because that is the
  copy that ships), falls back to `package-lock.json` only for packages that are not
  installed, and reads the project's own licence from `package.json`, an SPDX tag in
  `LICENSE`, or the licence name in its heading. Capped at 400 packages and 60 fonts, so a
  large tree cannot freeze the scan.
- Wired into `scanComplianceProject`, which passes the findings to
  `buildComplianceReport` as `extra`, so the existing panel, jurisdiction split, reviewer
  digest and orchestrator evidence carry them with no new screen and no new IPC.
- A real miss was caught by running it on this repository: the project's own licence lives
  in a `LICENSE` file with no `package.json` field, so every dependency was compared
  against nothing. `LICENSE` reading fixed that, and the screen now correctly reports one
  real MPL-2.0 dev dependency (lightningcss) and nothing else.
- Two judgement calls the tests pin down: weak copyleft in a project whose licence cannot
  be read is dropped, because there is no comparison to make, while strong and network
  copyleft are still raised because they can force source disclosure; and a permissive
  dependency beside an unknown project licence is never a finding.
- Tests: `tests/r28-licences.test.ts` (25). Gates: both tsc configs clean, vitest 1015
  passed / 1 skipped.
- Honest limits: metadata only, so a package that misstates its licence is believed;
  licence compatibility between two dependencies is not analysed; a package that is neither
  installed nor pinned in the lockfile is not seen; the review-before-merge gate does not
  block on a licence finding, it reports it.

## Round 24 (2026-11-29): R29 US state privacy statutes

- `src/shared/compliance.ts`: `Jurisdiction` gained `us-va`, `us-co`, `us-ct`, `us-ut` and
  `us-tx`, and `JURISDICTIONS` offers them in the same picker. Only states whose statute
  could be read are offered; nothing is cited to a state that has no rule here.
- Every citation is a section of the act itself, read before it was written down:
  Virginia § 59.1-577 (rights) and § 59.1-578 (controller duties); Colorado § 6-1-1306
  (rights) and § 6-1-1308 (notice); Connecticut § 42-518 (rights) and § 42-520 (notice);
  Utah § 13-61-201 (rights) and § 13-61-302 (notice); Texas Bus. & Com. Code § 541.051
  (rights) and § 541.102 (notice). California keeps its existing Attorney General citation.
- Two rules, split by what actually triggers them. The missing-notice finding now applies in
  all six states as well as the EU/UK, because all six require a notice (it was EU/UK only).
  The new `privacy:no-opt-out` finding is the US-state duty: a tracker with no "do not sell
  or share" link, opt-out wording or Global Privacy Control mention. It is never claimed
  under `us-fed`, since there is no federal comprehensive statute to cite; a federal owner
  sees it under "not applicable where you operate", not deleted.
- Recognising an opt-out is text-based: `OPT_OUT` accepts do-not-sell, do-not-share,
  opt-out, "your privacy choices", Global Privacy Control and GPC.
- `COMPLIANCE_LIMITS` now names the six covered states and says the revenue/volume
  thresholds that decide whether a statute applies at all are the owner's or a lawyer's
  question. No state's applicability is decided by the screen.
- Tests: `tests/r29-us-states.test.ts` (9: picker equals the citable set, every applied
  state has a distinct HTTPS source by section, no opt-out rule under federal, the notice
  rule gained the states and kept EU/UK, three real opt-out wordings clear it, and a state
  owner's report names the state and its coverage limit). `tests/compliance.test.ts` and
  `tests/compliance-jurisdiction.test.ts` still pass unchanged: their fixtures trip the
  EU/UK rules and their jurisdiction is EU or unset.
- Gates: both tsc configs clean, `vitest run` 1024 passed / 1 skipped.
- Honest limits: an opt-out control that the scan cannot recognise as one (a component named
  something else) is missed; a tracker string is treated the same wherever it appears; and
  the statutes' applicability thresholds are not evaluated.

## Round 25 (2026-11-29): R30 the chat page under autopilot

- The right column of the Chat page is now its own component,
  `src/renderer/src/components/BuildPanel.tsx`, holding exactly what it held before:
  `EnvironmentSection`, the development prompt (versions, compare, enhance, copy, save,
  restore, Assign) and `BackgroundSection`, plus its two dialogs.
- `Workspace.tsx` renders it inline only when autopilot is off. With autopilot on the page
  is the chat, one progress line and the composer: `.plan.solo` drops the second grid
  column and centres the thread at 860px, so there is no empty gutter where the panel was.
- `src/renderer/src/panels/BuildPage.tsx` opens the same component from All pages
  (`panel: 'build'`, label "Build"), so nothing that moved became unreachable. The dock
  still has its six items.
- Compliance and Media got the design pass: both carried their own copy of a hex severity
  map, and both now use one set of token-based classes (`.sev-critical`, `.sev-high`,
  `.sev-medium`, `.sev-low`) defined once in `styles.css`. Inline `style={{ color: … }}`
  on errors and notes is now `.err-text`/`.section-note`/`.section-block`, and the Media
  job form is a wrapping grid (`.media-form`) instead of one flex row that squeezed the
  number fields.
- Tests: `tests/r30-chat-page.test.ts` (4: one progress line renders under autopilot, the
  six-step bar returns when it is off, the column renders only when off, and it is still
  in All pages) and `tests/r30-visual.test.ts` (6: the severity classes exist once, no
  panel keeps a hex map, both use the classes, no inline error colour remains, the media
  grid and the Build page column are styled).
- Gates: both tsc configs clean, `vitest run` 1034 passed / 1 skipped.
- Screenshot check written but not run: `scripts/checks/r30-check.mjs` drives the real app and
  captures the chat page, the Build page, Compliance and Media. Every non-auth IPC channel
  refuses until a real Supabase session exists, so it stops with "AUTH REQUIRED" on a fresh
  profile. That verification is under "Needs the owner".

## Round 26 (2026-11-29): R31 area 1, src/main/orchestration/orchestrator.ts

Ponytail pass over the orchestrator: 2416 lines, no behaviour change, all tests unchanged.

- Deleted the `Runner` interface and the `isProjectOpen` dep. The runners map now holds
  plain `AbortController`s, which is all it ever stored: `{ controller }` added nothing.
- Deleted `phaseLabel` and the re-export block at the bottom of the file (`roleByName`,
  `modelFor`, `newId`) and the two imports that only fed it: nothing in `src` or `tests`
  imported them.
- Deleted `isRunning`, a public method with zero callers anywhere, and the dead
  `memoryDocs` local in `reviewTask`.
- `ensureRoster(project)` lost an unused `_creds` parameter and `queueAssignedTasks` lost
  its unused `job`. Same call, eight fewer arguments across the code base.
- The manual-mode refusal in `assignPrompt` was a copy of `refuseRun`'s twelve lines;
  it now calls `refuseRun(job, project, '', forecast)`, which takes the summary string
  instead of the whole plan.
- `queueAssignedTasks` carried a `previousTask` chain that was hard-wired to `null`, so
  every task was inserted `ready` and then the `if (index > 0)` block re-wrote the same
  `dependsOn: []`. Both branches and the update call are gone.
- The closing block of a manual run and of an assigned run (repair, job status, outcome
  message in the chat) is now one `closeAssignedRun`; the two callers pass only what
  differs (skipped list, forecast).
- The `status === 'failed' || status === 'rework'` filter appeared seven times as an
  inline predicate next to a comment naming it; it is now `needsAttention(task)` with the
  comment moved to the declaration.
- `git diff --shortstat`: 19 files changed, 88 insertions(+), 149 deletions(-). Most of
  the deletions are the seventeen test fixtures that built the removed `isProjectOpen` dep.
- Gates: both tsc configs clean, `vitest run` 1034 passed / 1 skipped. A
  `--noUnusedLocals --noUnusedParameters` run reports nothing in `orchestrator.ts`.
- Honest limits: this pass did not touch behaviour, so the known duplication between
  planned runs (`executeJob`'s own close) and `closeAssignedRun` remains; merging those
  two would change when `extractLessons` runs, which is a behaviour change and out of scope
  for R31.

## Round 27 (2026-11-29): R31 area 2, the rest of src/main

Ponytail pass over every other file in `src/main`. No behaviour change, every test unchanged.

- `src/main/index.ts`: the fifteen copies of `const project = store.project(id)` followed by
  `if (!project) throw new Error('Project not found')`, plus four inline
  `if (!store.project(id)) throw ...` guards, became one `projectFor(id)` helper next to
  `projectOf`. The "select this project first" permission check in `projectRoot` still runs
  before it, unchanged.
- `src/main/index.ts`: the create, select and open-window handlers each repeated
  `memory.bootstrap` + `orchestrator.ensureRoster` + `preview.rescan`; that trio is now
  `activateProject(project)`.
- `src/main/index.ts`: the six export/import IPC handlers already shared the dialog helpers
  added earlier this round; the six per-handler error strings are untouched.
- `src/main/engines/engines.ts`: the four providers built the same
  `{ ok, text, tokens, costUsd: 0, externalId, command }` success object by hand; it is now
  `answered(text, command, extra)`. `fail(...)` is reused for the model-lookup refusal
  instead of a fifth inline copy of the same object.
- `src/main/preview/preview.ts`: `get()` and `rescan()` each spread `emptyState()` into the same
  seven artifact-profile fields, now `fromProfile(id, profile)`. Five
  `state.set + onChange + return` triples became `publish(projectId, next)`.
- `src/main/orchestration/planning.ts`: four call sites repeated the engine/model/endpoint triple; one
  private `engine(choice)` returns it, endpoint default included.
- `src/main/engines/media.ts`: Luma, Runway, Higgsfield and Meshy each carried the same
  read-response-then-word-a-refusal preamble; now one `responseBody` helper. Each
  provider's own status-to-message mapping is unchanged.
- `src/main/engines/cli.ts`: removed `ignoredInput` from `CliResult`; nothing ever set or read it.
- Deleted as dead, each verified zero-caller across `src/`, `tests/` and `scripts/`:
  `readFileSafe` (cli.ts), `roleByName` (roles.ts), `FILE_BLOCK_HINT` (deliver.ts) and
  `const DOC` (artifact.ts), plus the unused imports and locals the compiler flagged
  (`preview.ts`'s `sep`, `mcpSecrets.ts`'s `pub`, unused type imports in `store.ts`,
  `preload/index.ts` and `shared/ipc.ts`).
- Kept on purpose: `estimatePlanCost` and `MemorySecrets` are test-facing API, so deleting
  them would mean deleting their tests. The remaining single-file exports are all used
  inside their own file.
- `git diff --shortstat`: 15 files changed, 149 insertions(+), 222 deletions(-).
- Gates: both tsc configs clean (the node config is also clean with
  `--noUnusedLocals --noUnusedParameters`), `vitest run` 1034 passed / 1 skipped.
- Honest limit: duplication was hunted by script (repeated windows across files and inside
  one file) plus the compiler's unused checks, so a duplicate that differs in wording still
  stands. Round 26's `executeJob`/`closeAssignedRun` overlap stays out of scope, as merging
  it would change when `extractLessons` runs.

## Round 28 (2026-11-29): R31 area 3, src/shared

Ponytail pass over all 23 files in `src/shared`. No behaviour change, every test unchanged.

- **One severity summariser instead of three.** `a11y.ts:summarizeA11y` and
  `compliance.ts:summarizeCompliance` repeated the four-line count loop in
  `security.ts:summarize`. `summarize` now takes `Array<{ severity: Severity }>`, so it
  accepts security, accessibility and compliance findings alike, and the two other names
  are plain aliases (`export const summarizeA11y = summarize`). Both public names stay, so
  `tests/a11y.test.ts:261` and `tests/compliance.test.ts:193` still assert the same thing.
- **Two hand-written severity orders removed.** `a11y.ts` declared
  `const ORDER: Severity[] = ['critical','high','medium','low']` for its digest sort and
  `compliance.ts` declared the identical constant. Both now import `SEVERITY_ORDER` from
  `security.ts`, which is already the one copy the renderer panels and
  `main/backgroundChecks.ts` sort by.
- **`buildA11yReport` no longer runs the contrast pass twice.** `auditSnapshot` and then
  `buildA11yReport` each called `contrastFindings(snapshot)`; the report only wanted the
  measured/unmeasured counts from the second call. The rule list moved into a private
  `allFindings(snapshot, contrast)` that both entry points share, so contrast is measured
  once per report. `auditSnapshot` stays public and unchanged for the test suite.
- **One package.json reader in `compliance.ts`.** `declaredCopyleft` and `missingLicense`
  each did the same find-`package.json`-then-`JSON.parse` dance with their own try/catch.
  Now one private `declaredLicence(files)` returns `{ file, licence } | null` and both read
  it. Same behaviour, including "no package.json means no finding" and the `licenses` array
  fallback.
- **Dead exports deleted, each verified zero-caller across `src/`, `tests/` and `scripts/`
  before removal:** `ChatRequest` (`types.ts`, 10 lines), `TaskPatch` and `MessageInput`
  (`ipc.ts`, plus the now-unused `Task` and `Message` imports), `WCAG_SOURCE` (`a11y.ts`),
  and `MEDIA_MODALITIES` (`media.ts`). None was reachable from the preload API, the
  renderer or a test.
- Kept on purpose: the other exports the scan flagged as unused elsewhere (`isInteractive`,
  `mediaPriceUsd`, `measuredTerm`, `MODEL_BUDGET_BYTES`, `COMPLIANCE_LIMITS`,
  `LICENCE_SOURCES`, the manifest and resource types) all have a caller inside their own
  file, and the test-facing helpers (`parseColor`, `auditSnapshot`, `maskSecret`,
  `humanBytes`, `summarizeA11y`, `summarizeCompliance`, …) would take their tests with them.
- `git diff --shortstat`: 6 files changed, 32 insertions(+), 60 deletions(-), a net 28
  fewer lines.
- Gates: both tsc configs clean, `vitest run` 1034 passed / 1 skipped.
- Honest limit: this folder is mostly type declarations and hand-written rule tables, which
  cannot shrink without losing a rule, so the saving is small. Duplication was found by a
  script comparing normalised 4-line and 6-line windows across every file in the folder; a
  duplicate that differs in wording (e.g. `agents.ts` and `manifests.ts` both define a
  `fail`/`text`/`noExtra` trio) still stands because their error handling genuinely differs.

## Round 29 (2026-11-29): R31 area 4, renderer components and panels

Net removal: 28 files changed under `src/` and `scripts/`, 261 insertions(+), 312
deletions(-), a net 51 fewer lines. The insertions are concentrated in `shell.tsx`
(+106/-11), which now owns five shared pieces that replaced copies in eight components and
panels. Counting docs and the new test too, the commit is 32 files, +409/-318.

- **One finding card.** `CompliancePanel` had two copies (`Item`, `A11yItem`) of the same
  severity-chip/title/location/evidence card and `SecurityPanel` had a third (`Finding`).
  All three now render `FindingCard` from `shell.tsx`; the panels pass only their own lines
  as children. `CompliancePanel`'s private `State` chip went with them.
- **One severity sort.** The identical
  `[...findings].sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity))`
  appeared in both panels, in `backgroundChecks.ts` twice, and in the `a11y`/`compliance`
  digests. `src/shared/security.ts` now exports `bySeverity(findings)`, which copies before
  sorting, and all five call sites use it. `SEVERITY_ORDER` stays public (the filter bar
  renders in that order).
- **One composer auto-grow.** `CommandBar` (140px), `SimpleMode` (180px) and `Workspace`
  (190px) each carried the same `useEffect` measuring `scrollHeight`. Now
  `useAutoGrow(ref, draft, max)` in `shell.tsx`; the three caps are arguments, so each
  composer keeps its own height.
- **One questions form.** `Clarify.tsx:ClarifyPanel` and `AutopilotStatus.tsx:AutopilotQuestions`
  were the same label/input/Continue/Use-defaults/cancel form with different strings. Now
  `QuestionsForm` in `Clarify.tsx` takes `heading`, `idPrefix`, `answersTitle`, `cancelLabel`;
  the autopilot panel omits the heading. Input ids (`clarify-0`, `autopilot-0`) are unchanged,
  so labels still bind.
- **Dead code deleted:** `IconGrip` (last icon with no caller anywhere in `src`, `tests` or
  `scripts`, removed with its `DotsSixVertical` import). 15 CSS rules with no class in any
  `.tsx`/`.ts` file: `.account-button`, `.auth-account`, `.brand-text`, `.brand-sub`,
  `.tb-divider`, `.project-btn`, `.project-dot`, `.project-caret`, `.mem-row`, `.mem-head`,
  `.mem-actions`, `.self-end`, `.resource-card-cat`, plus the `.ws-toggle`/`.ws-tab` pair in
  both of its duplicate definitions and their `prefers-reduced-motion` line.
  `scripts/checks/ui-check.mjs` counted `.mem-row` rows to prove the memory panel lists the docs; it
  now counts `.mem-item`, the class the panel actually renders, so that check tests the live
  markup instead of a class that was never on screen.
- Kept on purpose: `.brand-name` (read by `scripts/checks/smoke.mjs` and `scripts/checks/multiwin-check.mjs`),
  `.sev-*`, `.tone-*`, `.vx-*`, `.gutter-*`, `.test-*`, `.drag-x`/`.drag-y` (all built from
  a template literal, so the scan cannot see them), and `.ws-live` (used by `App.tsx`).
- **One test changed.** `tests/r30-visual.test.ts` asserted the `on sev-${s}` class came from
  `CompliancePanel`; it now comes from the shared `SeverityFilter`. The test reads
  `shell.tsx` too and still proves both panels render the filter and the class has one home.
  Nothing was weakened.
- `tests/r31-renderer.test.ts` added: `bySeverity` ordering and input immutability, and
  source contracts that the card, the sort, the grow hook and the questions form each have
  one home and no panel grew a second copy.
- Honest limit: this folder is mostly JSX with per-screen wording, so most of what looks like
  duplication differs in a string or a prop and must stay. A normalised 4-line window scan
  across the folder was run twice; the four consolidated pieces and the dead CSS were the
  whole yield.

## Round 31 (2026-11-29): R31 area 5 (part 2), the rest of the renderer

Net removal: 7 files changed, 9 insertions(+), 15 deletions(-), a net 6 fewer lines with
identical behaviour. Round 30 took the office subfolder and the store's dead weight, so this
part covered `App.tsx`, `shell.tsx`, `store.ts`, the whole `editor/` folder, `styles.css` and
the helper hooks. The yield was small because the files were clean.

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
  dialog and card pieces round 29 moved there, with every import and export live; a dead-CSS
  scan over `styles.css` found only the dynamic `sev-*`/`tone-*`/`vx-*`/`gutter-*`/`is-*`/
  `feed-*`/`git-*` classes and the Clerk `.cl-*` styles, all applied at runtime or styling a
  library's own DOM. The `editor/` folder, `useAutopilot` and the voice files carry live code
  with no second copy anywhere.
- Gates: both tsc configs clean, `vitest run` 1040 passed / 1 skipped.

## Round 34 (2026-12-01): re-verification of the COMPLETE state

No roadmap item was started this round. Re-verified the documented COMPLETE state
(R1-R31, all areas) by running the three gates fresh:

- `npx tsc --noEmit -p tsconfig.web.json`: clean
- `npx tsc --noEmit -p tsconfig.node.json`: clean
- `npx vitest run --maxWorkers=2`: 160 files passed, 1 skipped (1105 passed / 1 skipped).

One environment note worth recording. The full suite under **default** parallelism failed
five tests (`terminal`, `worktrees`, `notebook`, `orchestrator-worktrees`) with `Out of
memory, malloc failed` and `The paging file is too small for this operation to complete`.
All five pass in isolation, and the whole suite passes with `--maxWorkers=2`. This is the
same load class as Round 17, not a product defect: the shared SQLite file, real Git
repos and spawned shells hit the machine's paging limit when ~160 workers start at once.
On this machine the gate is verified with `--maxWorkers=2`; a future round on a box with
a larger paging file can use the default.
