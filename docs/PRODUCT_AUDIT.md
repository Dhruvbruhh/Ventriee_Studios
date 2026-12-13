# Product audit

13 December 2026, version 0.3.32 plus branch `fix/first-run-problems`. Made by reading the code and by running the
real app, not from older documents. "Was" is what the audit found; what changed since is in
[FINAL_IMPLEMENTATION_REPORT.md](FINAL_IMPLEMENTATION_REPORT.md).

## What already worked

The product is much further along than a code editor with a chat box. These parts are real and were left alone:

- **Conductor:** planning by a model with a fixed plan as backup, hiring specialists a brief needs, a dependency list
  per task, parallel sessions, Git worktrees with merge and conflict handling, evidence checks, project checks before a
  merge, planner follow-ups on failed work, project repair after a run, deploy approval, undo of a whole run.
- **Models:** 5 command-line tools and 15 or so API providers, discovery, capability scores, measured pass rates per
  model, fallback and escalation, spending caps, token and cost history.
- **Knowledge:** project memory with versions, a code index, a code map, skill matching, a fixed context budget.
- **Editor:** Monaco, tabs, language servers, search, debugger, tests, terminals, Git, GitHub, preview, notebooks.
- **Around it:** automated browser, visual and accessibility checks, MCP, skills, packs, workflows, remote agents.

## The five biggest gaps

| # | Gap | Evidence |
|---|---|---|
| 1 | **Nothing stopped paid or data-hungry models.** Routing only preferred cheaper ones, and failed over to any model. | `routeModels` had no billing rule. OpenCode listed 505 models with 45 known to be free. Some free ones may train on what they are sent |
| 2 | **A run could not survive a restart.** Tasks were marked for retry, but each had to be restarted by hand, and work waiting for approval was sent back to be redone. | Startup code in `index.ts`; only `retryTask(one)` existed |
| 3 | **The graph could end wrong.** Tasks waiting on each other were never started and the run still said it was done. Work for people outside the picked team ran anyway. | `orderTasks` kept circles; `promotable` unblocked the excluded tasks |
| 4 | **Independent work of one role ran in a line**, and the same failure was paid for three times. | Live run: `slug.js` and `count.js` do not depend on each other and ran one after the other |
| 5 | **The graph could not be seen.** Only a flat list, with no view of what waits for what, time or tokens per task. | `Rail.tsx` |

## Smaller findings

- Codex and Claude Code workers were started without permission to write files. Fixed on the branch before this one.
- Runs with no chosen OpenCode model used OpenCode's own default, which may be billed, and which had an expired sign-in here.
- A tool that is not signed in was tried again for every task.
- The editor refreshed open files, but with unsaved edits it warned only at the moment of saving.
- **Run mode "parallel"** promises everything starts at once. Tasks with dependencies still wait, which is safer. Not changed.
- The backup plan (used only when no model can plan) thinks mostly in terms of websites and apps.
- `docs/ARCHITECTURE.md` named files and folders that no longer exist. Rewritten.
- Code search matches words, not meaning. Fine for the projects tried; no embeddings were added.

Running the real app later showed worse faults than reading it did: see the first table in the final report.

## OpenCode, Freebuff and local models

| | State |
|---|---|
| OpenCode 2.1.4 | Works. 10 free coding models. Their data rules differ: see the table below |
| Freebuff 0.2.39 | Works by hand. Has no prompt option or API, so no program can give it a task. The Codebuff SDK is a separate product and was not tried |
| Ollama | Not installed on this computer (removed on request). Support is in the app and covered by tests only |
| Claude Code | Installed, not signed in |
| Codex | Installed and signed in |

Free OpenCode models, from <https://opencode.ai/docs/zen> on 13 December 2026:

| Model | What happens to your code |
|---|---|
| Muse Ember 1.1 | Not used for training, kept 30 days |
| DeepSeek V4.1 Flash, Hy4 Flash | Not kept, not used for training |
| SubQ Savant 1.4 | Not used for training, but may be reviewed for misuse |
| MiMo V2.6 Flash | Not named; the general rule (not kept, not trained on) is assumed |
| Big Pickle, Tidepool Alpha, Iceman, Flint 1.1 | **May be used for training** |
| Nemotron 3.5 (both) | **Trial use, logged.** NVIDIA says not to send confidential data |
