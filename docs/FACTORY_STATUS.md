STATUS: IN_PROGRESS

# Factory Status

Live tracker for the autonomous factory loop. Roadmap detail:
`docs/IMPLEMENTATION_ROADMAP.md`. Audit: `docs/CODEBASE_AUDIT.md`.

Last round: 2026-11-29.

## Where the last round stopped

Completed R9, jurisdiction-aware compliance rules (master prompt Part 17). Everything is
committed and green.

Verified at the end of the round:

- `npx tsc --noEmit -p tsconfig.web.json`: clean
- `npx tsc --noEmit -p tsconfig.node.json`: clean
- `npx vitest run`: 644 passed, 1 skipped (117 files, 116 passed, 1 skipped)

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
- [ ] R10 Runtime accessibility audit
- [ ] R11 Pre-run cost forecast

## Next round starts here

**R10, runtime accessibility audit.** `compliance.ts` already counts missing `alt`
attributes statically. Next: run the preview in the existing sandboxed browser and audit
the rendered DOM for failures that only appear at runtime: controls and links with no
accessible name, form inputs with no label, heading order, and contrast of rendered text.
Reuse `BrowserAutomation` with the `visualQa.ts` shape (a structural interface so tests
fake it), report the WCAG level per finding, and state that a passing audit is not
conformance. Checks are DOM walks, so no new dependency. Tests: a fake page with known
violations, the contrast maths, and "no preview, so nothing was audited".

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
- Accessibility is checked statically (alt text only); R10 adds the runtime audit.
- No licence verification against real registries; static headers and symbols only.
- Media: only OpenAI images is implemented. Video, audio and 3D adapters are registered
  as incapable, which is honest but means Part 12's cinematic workflow is not reachable
  until a video adapter is written. Per-output prices are shown as unknown: no adapter
  publishes one yet.
