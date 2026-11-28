# Implementation Roadmap

The order work actually happens in, derived from what the audit found missing. Each item is
sized as one verifiable round: it lands with tests, both typechecks clean, and no new
dependency unless listed under "Needs the owner".

Status of each item lives in `docs/FACTORY_STATUS.md`, which is the live tracker.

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

## Next, in order

### R9. Jurisdiction-aware compliance rules

Extend `shared/compliance.ts` from jurisdiction-neutral to jurisdiction-aware without ever
inventing a requirement:

- A `Jurisdiction` record the owner sets per project (EU/EEA, UK, US-CA, US-federal, other).
- Each finding may carry `appliesIn: Jurisdiction[]` and a `source` citation (name + URL) to
  a primary source. Findings that apply everywhere stay universal.
- Findings inapplicable to the configured jurisdiction are shown separately as "not
  applicable where you operate", never silently dropped.
- Nothing is decided: the screen still says a lawyer must answer. It only stops asking the
  owner a EU question when they sell only in the US.

Tests: a rule applies and does not apply by jurisdiction; an unset jurisdiction keeps every
finding; a finding without a source is still surfaced.

### R10. Runtime accessibility audit

`compliance.ts` already counts missing `alt` attributes statically. Next: run the preview in
the existing sandboxed browser and audit the rendered DOM for the failures that only appear
at runtime: missing accessible names on buttons and links, form controls without labels,
heading order, and colour contrast of rendered text.

- Reuse `BrowserAutomation` and the `visualQa.ts` shape (structural interface so tests fake it).
- Report WCAG level per finding and state that a passing audit is not conformance.
- No new dependency: the checks are DOM walks, not a third-party engine.

Tests: a fake page result with known violations, colour-contrast maths, and the "no preview,
so nothing was audited" path.

### R11. Pre-run cost forecast

`costEstimate.ts` estimates a job; a run can still surprise the owner.

- Before dispatch, sum the plan's estimated cost per task with the chosen engine's rates.
- Show the forecast in the plan card with a hard stop if it exceeds the remaining daily or
  project budget.
- Record forecast vs actual in the outcome report, so the estimate is checkable.
- Unknown prices must show as unknown, never as zero.

Tests: forecast arithmetic, cap refusal, unknown-price handling, forecast-vs-actual.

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
