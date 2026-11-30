# Master Architecture

How the pieces fit today. This describes the code that exists, not an aspiration; where a
part is conditional it says so.

## Processes and trust boundaries

```
┌──────────────────────────────────────────────────────────────┐
│ Renderer — React 19, Zustand, Monaco, xterm, Pixi office      │
│ src/renderer/src   (no Node access, no secrets, no disk)       │
└───────────────────────────┬──────────────────────────────────┘
                            │ contextBridge: window.ventriee
                            │ 231 declared IPC channels
┌───────────────────────────▼──────────────────────────────────┐
│ Preload — src/preload/index.ts                                │
│ One typed facade over ipcRenderer.invoke; nothing else        │
└───────────────────────────┬──────────────────────────────────┘
                            │ ipcMain.handle  (213 registrations)
┌───────────────────────────▼──────────────────────────────────┐
│ Main — src/main                                               │
│  store.ts ── db.ts (node:sqlite, 25 tables, migrations)        │
│  orchestrator.ts ── engines.ts ── child process / HTTP         │
│  credentials.ts (AES-256-GCM, main only)                      │
│  scanners: securityScan, complianceScan, intelligence, review  │
│  preview.ts ── BrowserWindow ── visualQa.ts                   │
└───────┬──────────────────────────────┬───────────────────────┘
        │ spawn (stdio)                │ HTTPS + owner's key
┌───────▼──────────────┐      ┌────────▼───────────────────────┐
│ CLI workers          │      │ Provider APIs                   │
│ claude/codex/gemini/ │      │ OpenAI, Anthropic, Gemini,      │
│ opencode/ollama/     │      │ OpenRouter, DeepSeek, Mistral,  │
│ custom               │      │ xAI, Groq, Deploy, Inception,   │
│                      │      │ Ollama/LM Studio/vLLM (local)   │
└──────────────────────┘      └────────────────────────────────┘
        │ writes into the project folder, which is the workspace
```

The invariant that matters: **secrets live only in main**, and the renderer's only power is
the IPC surface. Anything the UI can do, a typed channel does explicitly.

## Data model

`db.ts` holds ordered migrations and `PRAGMA user_version`. Rules that are enforced in code:

- A shipped migration is never edited or reordered; new schema is appended.
- Opening data written by a newer app raises `NewerDataError` and changes nothing.
- Before any migration run, the file is backed up.

Tables cover: projects, agents, tasks, sessions, messages/mailbox, memory docs, runs, spend,
outcomes, checkpoints, workflows and versions, skills, MCP servers, resources, catalogue,
history, and the cloud mirror.

`store.ts` is the only module that writes. Every other module takes it as a dependency, which
is why the orchestrator can be tested with a fake store.

## The run pipeline

| Step | Module | Output |
|---|---|---|
| Classify the message | `intent.ts` | `question` / `prototype` / `feature` / `fix` |
| Ask only what is missing | `clarify.ts`, `planning.ts` | Questions, then a meta-plan card |
| Produce a task graph | `planner.ts` + `plannerReview.ts` | Validated tasks with acceptance criteria |
| Hire | `roles.ts` + `shared/agents.ts` | The smallest team that adds something |
| Route each task | `shared/routing.ts` | Engine + model choice, visible in Settings |
| Assign | `orchestrator.ts` | A session row, then a real process or request |
| Collect evidence | `orchestrator.ts` (`evidenceDigest`) | Files changed/removed, checks run |
| Render QA | `visualQa.ts` | Screenshots + page errors, when a preview exists |
| Review | `orchestrator.ts` (`reviewTask`) | Independent verdict against acceptance only |
| Record | `memory.ts`, `outcome.ts`, `spend.ts` | Lessons, report, cost |
| Report | `outcome.ts` | What exists, what needs the owner |

Two deliberate limits, both surfaced rather than hidden:

- Code-writing roles are **serialised per project** so two workers never write the same file.
- With no usable reviewer, the task is **accepted on evidence alone**, and the stored review
  string says so.

## Scanners: evidence, not opinion

All four are deterministic and share one shape, so a reviewer prompt can consume any of them.

| Scanner | Input | Output | Honest limit stated in code |
|---|---|---|---|
| `shared/security.ts` | scanned files | `SecurityFinding[]` | a clean report is not proof of security |
| `shared/compliance.ts` | scanned files | `ComplianceFinding[]` | a risk screen, not legal advice |
| `intelligence/index.ts` | file tree | BM25 index | lexical only, no semantics |
| `review.ts` | reviewer text | `Verdict` | no verdict is not a pass |

`securityScan.ts` and `complianceScan.ts` are the only parts that touch disk; both share
`collectFiles(root)` (caps: 800 files, 256 KB per file, skip `node_modules`, `.git`, build
output) and both return `truncated` so a partial report cannot pose as a complete one.

Compliance runs once per run, is cached for the run, and its digest is injected into the
reviewer prompt with an explicit instruction: flag regressions, name items that need a human,
never claim the project is compliant.

## UI composition

- `App.tsx` composes the shell: sidebar, topbar, workspace tabs (Home/Plan/Office/Code),
  an auto-hiding bottom `Dock`, and one modal panel at a time from the `Panel` union in
  `store.ts`.
- Panels are self-contained and follow one contract: `Modal` from `../shell`, `useStore`,
  `cleanError`, and an `onClose`.
- The office scene is a render of stored agent state. It has no independent source of truth.

## Extension points the owner controls

- **Agents**: `shared/agents.ts` catalogue, editable, importable, resettable. Built-ins cannot
  be deleted.
- **Skills**: `SKILL.md` folders, scanned by `skillsec.ts` before use.
- **MCP servers**: registry, per-server secrets, inspection.
- **Providers**: credentials per engine; a provider that is not configured is simply
  unavailable, and routing skips it.
- **Workflows**: versioned, run step by step.

## Where new work goes

- A new deterministic check: a pure module in `src/shared`, a thin disk wrapper in `src/main`,
  then IPC + panel.
- A new provider: an entry in `EngineKind`, `ENGINE_ENDPOINTS` and `engines.ts`; nothing else.
- A new pipeline step: a store-backed module plus one call site in `orchestrator.ts`, never a
  second orchestrator.
