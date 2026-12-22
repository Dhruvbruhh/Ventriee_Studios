# Universal Build Engine: Implementation Plan

Date: 2026-12-18. Branch: integration/w45-w49.

## Audit summary (what already works, kept as is)

| Area | Where | State |
|---|---|---|
| Conductor / planner | `src/main/orchestrator.ts`, `src/main/planner.ts` | Model plan as JSON task graph (key, deps, role, acceptance, difficulty, skills), deterministic fallback planner, topological ordering |
| Graph persistence | `tasks` table, `dependsOn` column | Tasks, status, attempts persist in SQLite; restart marks in-flight tasks `rework` |
| Parallel execution | `runQueue`, `settings.runMode`, worktrees | Independent tasks run concurrently, writers isolated in git worktrees |
| Agents | `hire()` from 16 role templates (`roles.ts`) | Real child processes / API calls per task; hired on demand |
| Model routing | `src/shared/routing.ts` | Capability profiles, cost preference, size floor, fallback chain, no silent paid fallback |
| Repair loop | `plannerReview.ts`, `visualQa.ts`, evidence checks | Failed attempts reviewed, reworked with specific notes, difficulty escalates |
| Skills | `skills.ts`, `skillsec.ts` | Local registry, git install, static security scan, paths handed to workers |
| Brief / intent | `brief.ts`, `intent.ts`, `clarify.ts` | 12-section brief, intent classification, clarification questions |
| Stack pick | `src/shared/stacks.ts` | Only 3 hardcoded web presets |
| Engines | `engines.ts` | OpenCode, Claude, Codex, Gemini, Ollama CLIs + API adapters. No Freebuff adapter |
| IDE | Monaco, xterm, git, preview, browser automation | Two-panel shell intact |

## Five highest-impact gaps

1. **No structured project specification.** Ideas go straight into a prose brief. Nothing records platforms, capabilities (auth, payments, realtime, AI, files), audience, scale or constraints in a machine-usable form.
2. **Stack choice is web-only and not requirement-driven.** Three fixed web presets. A mobile app, desktop tool, data platform or 3D experience gets the same Next.js default. No alternatives, trade-offs, cost or lock-in. Approved architecture is not saved.
3. **No skills.sh integration.** Nothing searches skills.sh, vets results or records provenance.
4. **No resource registry.** Official docs for the chosen technologies are not gathered, checked or reused between runs.
5. **Team limited to 16 fixed roles.** The planner cannot create a specialist (payments engineer, mobile engineer) that the templates lack; the approved stack never reaches the planner.

## Implementation (incremental, reuse first)

| Step | New / changed | Approach |
|---|---|---|
| 1 | `src/shared/projectSpec.ts` | Deterministic requirement analysis: category, platforms, capabilities, audience, scale, security needs, essential questions only. No LLM call needed. |
| 2 | `src/shared/stackAdvisor.ts` | Option catalogue per layer (frontend, backend, language, database, auth, payments, realtime, AI, mobile, desktop, hosting, storage, monitoring, testing). Each option has fit rules, pros, cons, complexity, cost, lock-in, docs URL. Scores options against the spec; returns pick + ranked alternatives + reasons. |
| 3 | `src/main/skillsDiscovery.ts` | `npx skills find <q>` via execFile (no shell). Parses results, vets (GitHub owner/repo only, rejects look-alike hosts, install-count floor, trusted owners), installs by shallow git clone of the exact skill folder through the existing `SkillService.installFrom` security scan. Never runs skill scripts or hooks. Records source, commit, license, scan verdict. |
| 4 | `src/main/resourceRegistry.ts` | Registry built from the approved stack's docs URLs; optional reachability check (HEAD/GET, no LLM); stored per project, reused across runs. |
| 5 | `src/main/prepare.ts` + IPC | Pipeline state per project (`prep:<projectId>` in kv): analyze, recommend, approve (writes `docs/ventriee/spec.json`, `docs/ventriee/architecture.md`), discover skills, install selected, build resources. |
| 6 | `orchestrator.ts`, `planner.ts` | Planning prompt carries the approved architecture, resources and suggested specialists. Plan tasks may declare a `specialist`; `persistPlan` hires a distinct agent cloned from the nearest base role with its own title, focus and skills. Capped per run. `resumeRun` re-queues an interrupted graph. |
| 7 | Renderer | Prepare card in the AI workspace (Simple mode): spec, stack table with alternatives, Approve, skills found/installed, resources. |

## Guardrails

- No paid API calls added; analysis and recommendation are deterministic. Planner calls keep using the owner's configured engine.
- Skills install only after explicit approval in the UI, only from GitHub, only after the security scan.
- Specialists capped at 4 per run; existing retry caps unchanged.
