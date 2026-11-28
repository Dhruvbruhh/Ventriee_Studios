STATUS: IN_PROGRESS

# Factory Status

Live tracker for the autonomous factory loop. Roadmap detail:
`docs/IMPLEMENTATION_ROADMAP.md`. Audit: `docs/CODEBASE_AUDIT.md`.

Last round: 2026-11-29.

## Where the last round stopped

Completed R10, the runtime accessibility audit (master prompt Parts 15/16). Everything is
committed and green.

Verified at the end of the round:

- `npx tsc --noEmit -p tsconfig.web.json`: clean
- `npx tsc --noEmit -p tsconfig.node.json`: clean
- `npx vitest run`: 679 passed, 1 skipped (119 files, 118 passed, 1 skipped)

## Round log

### Round 1 (2026-11-29): Part 1 audit + R7 compliance review

Audit docs created: `CODEBASE_AUDIT.md`, `VENTRIEE_VISION.md`, `MASTER_ARCHITECTURE.md`,
`IMPLEMENTATION_ROADMAP.md`. `BUILD_PROGRESS.md` kept and appended to, not replaced.

R7 shipped:

- `src/shared/compliance.ts`: deterministic, read-only screen over already-read files. Eight
  areas: licensing, privacy, consent, third-party assets, fonts, payments, trademark,
  accessibility. Every finding carries evidence, risk, corrective action, and a
  `legalJudgement` flag when only a lawyer or the owner can resolve it.
- `src/main/complianceScan.ts`: the only part that touches disk, reusing `collectFiles`.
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
- `src/main/media.ts`: `runMediaJob` is check -> brief -> produce. Only one request is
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
- [ ] R11 Pre-run cost forecast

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
- `src/main/a11yAudit.ts` opens the running preview in the existing sandboxed browser and
  injects a read-only DOM walk. `BrowserAutomation.evaluate` is the only new browser method.
  The walker collects facts only, so every judgement is testable without a DOM.
- Never throws, and never lets a non-audit look like a pass: no preview, an unreachable page
  or an unreadable payload comes back as `ran: false` with the reason.
- Wired as IPC `a11y:audit` + preload, into the orchestrator as reviewer evidence for frontend
  deliverables (capped digest, not a gate; a clean audit never claims conformance), and into
  `CompliancePanel` as an "Audit rendered page" button.
- Tests: `tests/a11y.test.ts` (29) + `tests/a11y-audit.test.ts` (6). One real bug caught: a
  form field with no name was reported twice (name rule and label rule).

## Next round starts here

**R11, pre-run cost forecast.** `costEstimate.ts` estimates a job, but a run can still
surprise the owner. Next: before dispatch, sum the plan's estimated cost per task at the
chosen engine's rates, show the forecast in the plan card, and refuse with a clear message if
it exceeds the remaining daily or project budget. Record forecast vs actual in the outcome
report so the estimate is checkable. Unknown prices must show as unknown, never as zero.
Tests: forecast arithmetic, cap refusal, unknown-price handling, forecast-vs-actual.

## Needs the owner

- An OpenAI API key (or another provider's key) to generate a real image end to end. The
  image adapter is implemented and tested against a fake transport; the live HTTP call is
  the only untested part. Video is not implemented: confirm whether Luma or Runway is the
  first video provider to write an adapter for.
- A Supabase project and keys if cloud sync or remote should be exercised for real.
- Paid provider keys and a budget decision for any non-local model work.
- Legal sign-off on every finding marked `legalJudgement`.

## Known limits carried forward

- The compliance screen still never decides which law applies. Jurisdiction only groups
  findings by regime; every finding keeps its `legalJudgement` flag where a lawyer is needed.
- The jurisdiction list is coarse (EU/EEA, UK, US-CA, US-federal, elsewhere). It separates
  blocs, not member states, and no rule is cited to a state-level text beyond California.
- Accessibility is now checked twice: statically for alt text (`compliance.ts`) and at
  runtime for names, labels, heading order, page language and rendered contrast
  (`a11yAudit.ts`). The runtime pass covers one viewport of one rendering, and automated
  checks catch a minority of real barriers: keyboard traps, focus order and screen-reader
  announcements still need a person.
- No licence verification against real registries; static headers and symbols only.
- Media: only OpenAI images is implemented. Video, audio and 3D adapters are registered
  as incapable, which is honest but means Part 12's cinematic workflow is not reachable
  until a video adapter is written. Per-output prices are shown as unknown: no adapter
  publishes one yet.
