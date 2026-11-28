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
| R7 | Legal and compliance risk review (this round) | `shared/compliance.ts`, `complianceScan.ts`, `panels/CompliancePanel.tsx` |

## Next, in order

### R8. Creative media provider adapters (Part 12)

The largest absent part. The prompt asks for image, video, 3D and audio production through
a **provider adapter architecture**, with capability checks and fallbacks.

Scope for one round, done honestly:

1. A provider-agnostic media contract in `src/shared/media.ts`: what a provider can do
   (modalities, aspect ratios, durations, max resolution, cost per unit), a job request, a
   job result. Data only.
2. An adapter registry with **one** real adapter and room for more, so no single provider is
   hardcoded into the pipeline.
3. A capability check that refuses a job the provider cannot do, before any request is made,
   and a clear fallback order when the chosen provider is unavailable.
4. A media brief generator: given a task and the project's visual direction, state what is
   being produced and why.
5. A dry-run path that produces the brief and the capability decision with no network call,
   so the whole thing is testable and useful before the owner connects a provider.

Tests: capability refusal, fallback ordering, dry-run produces no request, adapter contract
conformance with a fake transport.

Needs the owner: a key for whichever provider is connected, and a decision on the first
provider to implement against. Also confirm no new npm package is acceptable (the existing
code talks to HTTP APIs with plain `fetch`, so likely none is needed).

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
