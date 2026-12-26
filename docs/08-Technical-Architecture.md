# Technical Architecture

```
Window      src/renderer    React 19, Zustand, Tailwind 4, Monaco, xterm
Bridge      src/preload     window.ventriee, typed in src/shared/ipc.ts
Engine      src/main        Node inside Electron 45: plans, runs, checks, stores
Shared      src/shared      types and pure rules used by both sides
Website     web/            React app on Supabase, a separate package
Cloud       supabase/       Postgres migrations and edge functions
```

## Rules
- The window has no file, network or key access of its own. It calls the bridge.
- Only `src/main/core/store.ts` writes run data to SQLite.
- There is one conductor, `orchestration/orchestrator.ts`. Add a step to it; never build a second one.
- Pure logic goes in `src/shared` or its own small module, so it can be tested without the app.

## How a build runs
brief, questions if needed, plan, project documents, tasks, then for each task: choose a model, build the prompt, work in a
separate Git copy, check, merge, look at the app, review. After all tasks: check the whole project, repair, report.

## Who does what
| Work | Model |
|---|---|
| Planning | Codex, then Claude Code, then Gemini CLI, through the owner's own sign-in; then other models that are allowed |
| Building | OpenCode's free models and local models first |
| Review | A different model from the one that built it, when one is available |
| Search, Git, tests, scans | No model |

## Where to add things
| To add | Change |
|---|---|
| A provider | `EngineKind` in `src/shared/types.ts`, then `src/main/engines/engines.ts` |
| A check | A module in `src/main/checks` |
| A table or column | A new entry at the end of `MIGRATIONS` |
| A call from the window | `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts` |
| A page | `src/renderer/src/panels`, then `AppNav.tsx` |

More: [ARCHITECTURE.md](ARCHITECTURE.md)
