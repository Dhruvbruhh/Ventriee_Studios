STATUS: IN_PROGRESS

# Factory Status

Live tracker for the autonomous factory loop. Roadmap detail:
`docs/IMPLEMENTATION_ROADMAP.md`. Audit: `docs/CODEBASE_AUDIT.md`.

Last round: 2026-11-29.

## Where the last round stopped

Completed R7, the legal and compliance risk review (master prompt Part 17), and wrote the
four Part 1 audit documents. Everything is committed and green.

Verified at the end of the round:

- `npx tsc --noEmit -p tsconfig.web.json`: clean
- `npx tsc --noEmit -p tsconfig.node.json`: clean
- `npx vitest run`: 601 passed, 1 skipped (113 files, 112 passed, 1 skipped)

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

## Roadmap checklist

- [x] R1 Intent, clarify, planning, planner critique
- [x] R2 Orchestration with evidence, review, rework
- [x] R3 Provider adapters and routing
- [x] R4 Security review
- [x] R5 Visual QA
- [x] R6 Memory, intelligence, outcome, spend
- [x] R7 Legal and compliance risk review (Part 17)
- [ ] R8 Creative media provider adapters (Part 12)
- [ ] R9 Jurisdiction-aware compliance rules
- [ ] R10 Runtime accessibility audit
- [ ] R11 Pre-run cost forecast

## Next round starts here

**R8, creative media provider adapters.** Start with `src/shared/media.ts`: the capability
contract, the job request/result shape, and the adapter registry. Keep it network-free until
an adapter is explicitly chosen, then add one real adapter behind a fake transport in tests.
No new dependency is expected; the existing provider code uses plain `fetch`.

## Needs the owner

- A first media provider to connect (and its key), before any real generation can be tested
  end to end.
- A Supabase project and keys if cloud sync or remote should be exercised for real.
- Paid provider keys and a budget decision for any non-local model work.
- Legal sign-off on every finding marked `legalJudgement`.

## Known limits carried forward

- The compliance screen is jurisdiction-neutral by design; it never decides which law applies.
- Accessibility is checked statically (alt text only); R10 adds the runtime audit.
- No licence verification against real registries; static headers and symbols only.
