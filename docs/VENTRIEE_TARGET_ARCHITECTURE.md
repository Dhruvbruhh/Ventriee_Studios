# Ventriee Studios: target architecture

How the current system (see `VENTRIEE_CURRENT_STATE_AUDIT.md`) evolves into the target product. Evolution, not rewrite: every layer below already exists in some form.

## Core flow (exists today)

```
intent (chat) -> intent.ts / clarify.ts      adaptive questions with defaults
              -> projectSpec + stackAdvisor   structured spec, approved stack
              -> owner approval               nothing builds before this
              -> planner                      tasks, roles, specialists, difficulty
              -> orchestrator                 routing, workers, mail, rework, QA
              -> visual QA / review           real browser, real preview
              -> outcome report               verdict, what was built, where to see it
```

Target additions per stage:
- Discovery: produce one editable PRD (`docs/ventriee/prd.md`) from the approved spec, with the directive's sections; the planner reads it.
- Execution: failover hands work to the next model with cause + finished files (done, `src/shared/failover.ts`).
- Memory: typed categories (preference, project, task, decision, execution) on the existing `memories` table.

## Editions: decision record

Options considered:
1. Two apps. Rejected: directive and maintenance cost.
2. One app, client-side edition flag gating features. Rejected as a security boundary: the app is MIT open source, so a local flag is removable by anyone. Acceptable only as UX.
3. One app; company resources live outside the public app and are unlocked by verified identity. Chosen.

Chosen design:
- Basic edition = the public app with the user's own keys. It is fully functional; it is not crippled.
- Agency edition = the same app plus resources only company members can fetch:
  - The private company plugin pack (agents, skills, MCP presets), gated by private GitHub repo access.
  - Company cloud data (projects, tasks, clients, commands), gated by Supabase RLS on `memberships` roles owner / admin / project_manager / employee. Already enforced and tested on Postgres.
  - Company credentials are never shipped in the app or the pack; each member uses their own keys or a server-side proxy (future).
- Entitlement layer (built 2026-12-20): the Personal workspace is Basic; an organization workspace is Agency. The desktop asks Supabase for the user's role in the active org and shows the edition and role (`shared/edition.ts`, Settings > Account). Server-side RLS stays the enforcement point; the desktop only reflects it.
- Role-to-resource mapping (sales, designer, frontend, backend, QA, PM) is expressed as project-level membership in the cloud schema, not as local flags.

## Model layer

Provider adapters (`engines.ts`) -> capability profiles (`shared/routing.ts`) -> ranked chain -> attempt loop with failover (`orchestrator.ts` + `shared/failover.ts`). Details in `VENTRIEE_MODEL_ROUTING.md`.

## Structural debt to retire along the way

Split `orchestrator.ts` along existing seams when next touched: attempt loop (routing, failover, continuations), planning, QA/evidence. No behaviour change in that split.

## Roadmap

See `VENTRIEE_IMPLEMENTATION_ROADMAP.md`.
