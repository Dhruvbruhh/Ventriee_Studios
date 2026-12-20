# Agent architecture

- Roles: 16 templates in `src/main/roles.ts`, each with identity, instructions, engine/model, skills, MCP servers, autonomy and concurrency. Custom agents via the project agent editor. Planner-created specialists clone a base role with their own focus (capped at 4 per project).
- Planning: `planner.ts` asks the planner model for tasks with role, dependencies, difficulty, skills and optional specialist; a deterministic fallback planner exists.
- Execution: `orchestrator.ts` schedules ready tasks, routes a model per task (`shared/routing.ts`), runs CLI or API workers, writes file blocks (`deliver.ts`), and handles continuations, reasoning-only retries and failover (`shared/failover.ts`).
- Communication: messages table / `mailbox.ts` (notes, blockers, reports between agents and the orchestrator).
- Quality loop: reviewer, QA and visual QA (`visualQa.ts`) send work back as rework with findings; the planner reviews failed attempts (`plannerReview.ts`).
- Safety: deploy-phase tasks pause for owner approval; write claims stop two writers touching the same top-level paths.
- Visibility: office floor and inspector read real task and agent state.
- Persistence: tasks, sessions, messages and events live in SQLite; `resumeRun` continues unfinished work after a restart.
