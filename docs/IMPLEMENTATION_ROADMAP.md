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
| R9 | Jurisdiction-aware compliance rules, per-finding sources | `shared/compliance.ts`, `complianceScan.ts`, `panels/CompliancePanel.tsx` |
| R10 | Runtime accessibility audit of the rendered preview | `shared/a11y.ts`, `a11yAudit.ts`, `panels/CompliancePanel.tsx` |
| R11 | Pre-run cost forecast, budget hard stop, forecast vs actual | `costEstimate.ts`, `spend.ts`, `outcome.ts`, `orchestrator.ts`, `AssignDialog.tsx`, `SimpleMode.tsx` |

## Next, in order

Nothing left. Every roadmap item is implemented and verified. New items belong here when
the owner adds them, with tests named in the same shape as above.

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
