# Feature Requirements

What must stay true when a feature is changed. The code named here is where to look first.

## Planning (`src/main/orchestration/planner.ts`)
- Every part of the brief belongs to a task. What no task covers goes to the last one, and the log says so.
- One task may not hold most of a long brief; the planner is asked to split it.
- When no model can plan, the owner is told that a generic plan is used.

## Project documents (`projectDocs.ts`, `orchestrator.documentBuild`)
- Written before the first build of 4 or more tasks. Smaller builds cost no extra call.
- Existing files are never overwritten.
- Choices the brief does not settle begin with "Assumed:".
- They are committed, because uncommitted files make all agents share one folder.
- A failure here never stops the build.

## Running tasks (`orchestrator.ts`, `queue.ts`, `worktrees.ts`)
- Two agents never write the same files at the same time.
- Work that did not merge is kept for the next try.
- Programs an agent leaves running are stopped, and only those in its own folder.

## Checking (`src/main/checks/`)
- "Done" needs changed files and passing project checks.
- An app that crashes on start goes back to its agent once.
- A check that could not run is reported as not checked.

## Before a change to Ventriee is finished
`npm run typecheck` and `npm test` pass, new logic has a test, and FEATURE_STATUS.md is right.
