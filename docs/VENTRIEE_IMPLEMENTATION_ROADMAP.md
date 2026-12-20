# Implementation roadmap

Dependency order, not phase numbers. Status is honest: Complete, Partially complete, In progress, Blocked, Not started.

| # | Milestone | Depends on | Status |
|---|---|---|---|
| 1 | Failover with cause and handoff | - | Complete (2026-12-20) |
| 2 | Signed-in two-account RLS pass (owner vs employee) | Owner test accounts | Blocked: needs two real accounts |
| 3 | Entitlement layer: desktop reads the server role, shows edition | - | Complete (2026-12-20): display only, RLS enforces |
| 4 | Editable PRD document from approved spec, fed to planner | - | Complete (2026-12-20) |
| 5 | Typed memory categories | - | Already existed (audit corrected); decision log now written on approval (2026-12-20) |
| 6 | Planning-chat failover | 1 | Complete (2026-12-20) |
| 7 | Native agent browser tool (beyond Playwright MCP) | - | Not started |
| 8 | Visual QA at tablet width + sideways-scroll check | - | Complete (2026-12-20) |
| 9 | Split `orchestrator.ts` along seams | - | Not started |
| 10 | Sales agents (lead research, proposal) | 3 | Not started (CRM kanban exists) |
