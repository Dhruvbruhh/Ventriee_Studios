# Final Implementation Report: Universal Build Engine

Date: 2026-12-18. Branch: `integration/w45-w49` (uncommitted working tree).
Plan: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Outcome

The requested workflow now runs in the IDE from the idea up to the persisted, parallel execution graph. Two links could not be shown running for real tonight: the LLM-driven build and repair, and the UI clicked through in the live app. The Gaps section explains why.

| Workflow step | Status | Evidence |
|---|---|---|
| User idea, requirements analysis | Done | `analyzeIdea`; tests/stackAdvisor.test.ts |
| Stack research, recommendation | Done (curated catalogue, rule-scored) | gym SaaS gets Expo, Fastify, Postgres, Better Auth, Stripe, AI SDK, pg-boss; a bakery site gets Astro; a data platform gets FastAPI; an offline desktop tool gets Tauri + SQLite; 3D gets Three.js |
| User approval | Done | Build button disabled until approval; architecture.md + spec.json written into the project |
| skills.sh discovery | Done, live-verified | Real CLI run below |
| Skill install | Done, live-verified | Real GitHub clone, scan SAFE, commit SHA recorded, copied to `.agents/skills/` |
| Resource research | Done, live-verified | 12/12 official doc URLs reachable |
| Dynamic agent creation | Done | Specialists as separate agents from planner or fallback planner; tests |
| Graph generation | Existing + extended | Planner prompt now carries the approved architecture, docs, skills, specialists |
| Parallel execution | Existing | `runMode: 'parallel'`, worktrees (unchanged) |
| Implementation, testing, repair | Existing, not exercised tonight | No free model available (see Gaps) |
| Restart recovery | Done | `resumeRun` + UI button; test |
| Verified delivery | Existing outcome report | Unchanged |

## Five gaps found in the audit, and what was built

1. **No structured spec**: `src/shared/projectSpec.ts`. It finds platforms, 21 capabilities, audience, scale, security and performance needs, budget and lock-in constraints, and at most 4 essential questions with defaults.
2. **Web-only stack presets**: `src/shared/stackAdvisor.ts`. It has 37 options across 16 layers. Each has pros, cons, complexity, performance, scalability, cost, lock-in, hosting, docs URL and skills.sh queries. Lock-in and paid options are penalised when the owner asks for portability or a free budget. The owner can override any layer.
3. **No skills.sh**: `src/main/skillsDiscovery.ts`. Uses the pinned CLI `skills@1.11.0`, run without a shell on Linux/macOS. On Windows it runs through `cmd /c` with sanitised queries. Vetting rejects anything that is not a plain GitHub owner/repo and anything under 200 installs. It ranks vendor skills and name-relevant skills first. Install never calls `skills add` and never runs scripts or hooks.
4. **No resource registry**: `PrepareService.checkResources`. Docs per approved layer and installed skill pages. URL checks are cached for 7 days in kv and shared across projects. Unreachable docs are kept out of the planner prompt.
5. **Fixed team**: `planner.ts` (`specialist` field, `withSpecialists`) and `orchestrator.ts` (`specialist()`, `isSpecialist`, cap of 4, `resumeRun`, shared `driveQueue`). No schema migration: a specialist is marked in its persisted instructions.

UI: `src/renderer/src/components/PrepareCard.tsx`. It appears in Simple mode, where it replaces the preset picker once analysis succeeds; the preset picker comes back if analysis fails. It also appears in the developer Plan sidebar. IPC: `prep:get|analyze|choose|approve|discover|install|check-resources`, `run:resume`.

## Evidence

- `npm run typecheck`: clean (node + web).
- `npx vitest run`: 612 passed, 2 skipped, 0 failed on the final run. One earlier run had a single 5 s timeout in `tests/db.test.ts`, a file this work did not touch; it passes alone and on the rerun. It is load flakiness: test files that create a Store time out at random when the whole suite runs in parallel.
- New tests: `tests/stackAdvisor.test.ts` (6), `tests/prepare.test.ts` (15: parser, vetting, query sanitising, install with provenance, scan rejection, full pipeline, resource cache, specialists, cap, resume, fallback specialists, relevance), `tests/prepare-ui.test.ts` (2 render tests).
- Live run, `LIVE_SKILLS=1 npx vitest run tests/skills-live.test.ts` (real skills.sh + GitHub, no LLM):
  - Queries: nextjs, expo, fastify, postgres, better auth, stripe, ai sdk, job queue, docker, sentry, playwright, frontend design.
  - 41 candidates, 6 rejected (install floor or non-GitHub names).
  - Installed `vercel-labs/agent-skills@vercel-react-best-practices` at commit `18e8440f8e9eebe072fe1617bf19af957e942a97`, scan SAFE, into the project's `.agents/skills/`.
  - All 12 resource URLs returned OK.
- `node scripts/smoke.mjs` on the production build: the app boots to the sign-in screen with no console errors.
- `npm run build`: green.

## Gaps and honest limits

- **Model provider is Groq (owner decision, 2026-12-18), not Ollama.** The Groq key is stored encrypted inside the app (OS keychain), and `GROQ_API_KEY` is not set in the environment this session ran in, so no live Groq build ran yet. `tests/groq-live.test.ts` runs the full conductor on Groq in the main process, which needs no studio sign-in: spec, approved stack, model plan with specialists, parallel workers writing files, evidence checks. Run it with the key in your own terminal (see Next steps).
- **Groq default-model fix:** with no model chosen, the engine used the first id from `/models`. Groq lists speech, TTS and guard models there, so the conductor could get a non-chat model. `bestDefaultModel` (`src/shared/routing.ts`) now skips non-chat models and picks the strongest one; `providerModel` uses it.
- **UI not clicked in the live app.** Every IPC call requires a Supabase sign-in, and there is no test bypass. I did not add one, and I did not use your credentials. `scripts/prepare-check.mjs` drives the whole flow in the real app against a local stub model: idea, plan, approval with an override, skills.sh install, docs check, graph with specialists, parallel peak, stop/resume, completion. It runs once you set `VENTRIEE_E2E_EMAIL` / `VENTRIEE_E2E_PASSWORD` for a test account. Until then it skips. The card's rendering is covered by `tests/prepare-ui.test.ts`.
- **Stack choice is rule-based, not live research.** The catalogue is curated and scored deterministically (`shortcut:` comment in `stackAdvisor.ts`). It costs no tokens and is repeatable, but new frameworks need a catalogue entry.
- **Cost figures are qualitative** (free / free tier / per-transaction). No invented prices.
- **Freebuff:** the repo has no Freebuff engine adapter, and no verified adapter was built.
- **Not done:** semantic retrieval, repository indexing and prompt caching changes. The existing memory, graphify and routing were left as they are.

## Next steps

1. Live Groq build, in your terminal with your key (it never passes through the agent):
   `$env:GROQ_API_KEY='gsk_...'; $env:LIVE_GROQ='1'; npx vitest run tests/groq-live.test.ts`
   Optional: `$env:LIVE_GROQ_MODEL`, `$env:LIVE_GROQ_IDEA`. In the app, set Settings, Planning/Orchestrator engine to Groq.
2. Run `scripts/prepare-check.mjs` with a test account to get live-app UI evidence.
3. Commit (nothing is committed yet; the tree also holds unrelated untracked files: `.claude/`, `docs/signpath-application.md`).
