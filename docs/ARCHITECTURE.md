# Architecture of the desktop app

Checked against the code on 2026-12-13; the conductor section again on 2026-12-26. What is missing: [GAP_ANALYSIS.md](GAP_ANALYSIS.md). For the cloud side see
[MASTER_ARCHITECTURE.md](MASTER_ARCHITECTURE.md) and [DATABASE_ARCHITECTURE.md](DATABASE_ARCHITECTURE.md).

## Shape

Ventriee is an Electron app. Projects, code, task state and agents all live on the owner's computer.

```
Renderer (React 19, Monaco, xterm)        src/renderer/src
        |  window.ventriee.*  (contextBridge, about 220 calls)   src/preload, src/shared/ipc.ts
Main process (Node)                        src/main
   index.ts          registers every IPC call; each needs a signed-in session
   orchestration/    the conductor: plan, graph, queue, routing, retries, review
   engines/          one adapter per AI tool or API (engines.ts), CLI process control (cli.ts)
   knowledge/        memory, code index (BM25), code map, context building
   checks/           build/test gate, security, licence, accessibility, visual QA
   editor/           files, Git, terminal, language servers, debugger, tests
   preview/          project dev servers and the automated browser
   extensions/       skills, plugins and packs, MCP
   cloud/            sign-in, sync, remote agents, hosting
   core/             SQLite store, migrations, checkpoints, secrets, updates
SQLite (node:sqlite)                       ventriee.db in Electron's user data folder
```

The main process writes to SQLite and then sends the window one `Snapshot` (`src/shared/types.ts`). Screens
only read the snapshot, so what they show is the stored state, not a separate copy.

## The conductor

```
brief -> clarify (only if something important is missing) -> research linked URLs
      -> makePlan: Groq if its key is saved, then the planner's own engine,
         then any free model, and only then a fixed plan
      -> breakCycles + orderTasks -> tasks table (dependsOn = the graph's edges)
      -> meanwhile rememberGates: which faults the project already has
      -> runQueue: promote tasks whose dependencies are done, run them up to the session limit,
         the one most others wait for first
            each task: route a model -> build a context package -> run in its own Git worktree
                       -> evidence -> lean gate -> project checks -> merge -> visual QA -> review
            asks for another agent: the Conductor decides (add work and agents, or decline)
            fail: planner's follow-up, then retry (3 tries at most); then the Conductor once
            agents the Conductor made leave when their work is done
      -> repairProject: project checks, planned pages, security, accessibility, speed, launch, design
         and visual checks; fix tasks for what this run broke; check again (bounded)
      -> verified: every check once more; decides whether the result may go online
      -> outcome report in the chat
```

| Concern | Where | Rule |
|---|---|---|
| Graph | `orchestrator.persistPlan`, `queue.ts` | Circular waits are cut and logged. Tasks that can never start fail openly |
| Parallel work | `runQueue`, `worktrees.ts` | Writers get a worktree each. Without one, overlapping writers wait for each other |
| Same role, independent tasks | `freeColleague` | A second worker joins, up to the session limit. Colleagues share the role's budget |
| Retry limits | `runQueue`, `queue.failureSignature` | 3 tries. Two identical failures from one model stop the task early. Time, silence and budget limits per session |
| Resume | `orchestrator.resumeRun` | Finished tasks stay finished; the rest runs without planning again |
| Agents | `planner.planningPromptText`, `team.checkTeam`, `persistPlan` | No fixed team. The plan designs up to 8 agents for the brief, each with an objective, instructions, model tier, file rights and tries. Catalogue agents are used only when they fit |
| Agent lifecycle | `lifecycle.ts`, `orchestrator.agentFor/retireDone/considerRequests/recover` | An agent may end its answer with `=== REQUEST AGENT ===`. The Conductor approves or declines, reusing an agent when one fits. Its new tasks run after the asker, and what waited for the asker waits for them too. A task out of tries goes to the Conductor once: another agent, another approach, or work it needs first. At most 10 added tasks a run, and requests stop two levels down. Agents it made leave when they have no open work, keep their history and come back if new work needs them |
| Charter | `Agent.charter`, `TIER_LIMITS` | Why the agent exists, its objective, whether it may write files (read-only agents run OpenCode's `plan` agent, Codex read-only, Claude without edits, and their file blocks are not written), tries per task and minutes per session |
| Independent review | `orchestrator.reviewerFor` | Tasks the plan marks `verify` (or rates high) get a reviewer made for that, on a different model of the same cost class than the worker. A reviewer the owner added checks everything, as before |
| Quality gates | `checks/qualityGates.ts`, `checks/designGate.ts`, `repair.withGates` | Tools decide, no model. One fix task for security, one for the site. Faults from before the run are left alone |
| Verdict | `verify.readiness`, `outcomeReport` | "Complete" is said only when nothing still fails. A check that did not run is named |
| Hand-over | `queue.verifiedOutput` | The next task gets the files, the state and the end of the report |
| Evidence | `checkEvidence`, `checkGate.ts` | A worker's "done" counts only if files changed and the project's checks pass |

## Choosing a model (`src/shared/routing.ts`)

1. Leave out models that are not connected, cannot chat, or break the owner's rules:
   - `allowPaidModels` off (default): nothing billed by use. An unknown price counts as billed.
   - `allowTrainingModels` off (default): no free model that may learn from the code it is sent.
2. Score the rest on capability, cost and speed for the task's role and difficulty (for work that must deliver files,
   coding skill counts far more than speed, and coding tools beat bare models), adjusted by how often each
   model passed this kind of task on this computer.
3. Put free models first. The owner's Claude, Codex or Gemini plan comes after them, because it has a quota too.
   For building, free coding tools go before bare API models, so Groq's free allowance is left for planning.
   An OpenCode run with no chosen model gets a free one, not OpenCode's own default.
4. Use the best; move down the list when one fails; after two failed checks go up one cost tier.

A model the owner picks by hand is always used. Search, Git, tests, builds, scans and formatting never use a model.

## Context for a worker

`knowledge/` indexes the project by file hash and finds relevant code with BM25. `orchestration/context.ts` packs the
task, memory, matching skills and that code into one budget (`contextBudget`, 6,000 tokens). Workers never receive the
whole conversation, so a task can move to another model without losing its place.
Every worker and reviewer also gets the owner's brief word for word (`briefBlock`), because a plan's retelling loses
route names and numbers. Where the two differ, the owner's words win.

## Safety

- API keys are encrypted with the operating system's keychain (`core/credentials.ts`) and never reach the window.
- `core/redact.ts` removes known secrets from logs, stored output and messages.
- Planning and review calls can only read: Codex `read-only`, OpenCode's `plan` agent, Claude Code without edit rights.
- Every CLI tool gets `PWD` set to its own task folder. OpenCode trusts it over its real folder, so an inherited one
  sent workers into the folder the app was started from.
- Codex runs sandboxed to the project folder. Claude Code may edit files but not approve other actions. Other CLI
  tools follow their own permission settings.
- A checkpoint is saved before each run, so a run can be undone. Deployments wait for approval.
- Work is never merged over uncommitted edits; it is kept on its own branch instead.

## Database

`src/main/core/db.ts` holds an append-only `MIGRATIONS` list. Never edit an entry; add one. A backup is taken before
each upgrade.

## Coding tools

| Tool | How it is used |
|---|---|
| OpenCode | `opencode run --model ...`, the task on stdin (a long task as an argument hangs it). `--agent plan` when it may only read. `--standalone`, where supported, so that Stop stops it. Models come from `opencode models` |
| Claude Code | `claude -p --output-format json --permission-mode acceptEdits` for work |
| Codex | `codex exec --json --sandbox workspace-write` for work, `read-only` otherwise |
| Ollama, LM Studio | Found when running. Nothing local is bundled |
| Freebuff | By hand only. It has no prompt flag or API (0.2.39), so the Code view opens it in a terminal with the next task copied. The separate Codebuff SDK was not evaluated |

## Checking it

`npm run typecheck`, `npm test`, `npm run build`. `node scripts/checks/conductor-live.mjs` runs the real app with
real free models: plan, parallel work, kill, restart, resume, then runs the delivered code and tries the terminal,
file editing, Git and the test browser.
