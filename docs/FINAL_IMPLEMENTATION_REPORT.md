# What was built and tested

13 December 2026, branch `feat/conductor-engine`. Not merged, not released. The gaps are in
[PRODUCT_AUDIT.md](PRODUCT_AUDIT.md), what comes next in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Faults that affected every user

| Fault | Effect | Now |
|---|---|---|
| The command for listing OpenCode and Ollama models started a program called `custom-agent` | No OpenCode or Ollama model was ever listed, so work went to other engines. "Custom CLI" could not work | Lists them: 104 here, 11 free |
| OpenCode hands a run to a background service | After Stop, the agent carried on: 1 file at Stop, 8 files 25 seconds later | Ends with the run: 1 file, still 1 |
| OpenCode believes the `PWD` variable over its real folder | Started from a Git Bash window, the app's workers were sent to the folder it was started from | Each worker gets its own folder |
| Planning calls could change files | A review wrote a file into the project | They can only read |
| No rule against paid models | Any model could be picked as a fallback | Off unless the owner allows it |

## Added

- Free models first, then the owner's own plans, never billed ones. Free models that may train on code are a separate switch, off.
- Groq plans; free coding tools build.
- Resume after a stop, failure or restart. Finished tasks are not redone.
- Independent tasks of one role run side by side.
- Circular waits are untangled, and the same failure twice from one model ends the task.
- A task graph: what waits for what, state, worker, time, tokens and model.
- A warning while you type when an agent changed the same file.

## Acceptance

"Live" is `scripts/checks/conductor-live.mjs`: the real app, real free models, the app killed halfway, 20 checks.

| Requirement | Result | Evidence |
|---|---|---|
| App starts | PASS | Live, no console errors |
| OpenCode works | PASS | Live: built all four tasks |
| Freebuff integration or documented adapter | PASS, by hand | It has no prompt option or API. The Code view has a command that opens it with the next task copied. That command was not clicked through in the app |
| Local models discovered and used | NOT TESTED | Ollama is not installed here. Its list had the same fault as OpenCode's, now fixed |
| Model switching | PASS | Live: one run moved between four free models |
| Routing by task needs | PASS | Tests, and live |
| Paid fallback off by default | PASS | Live and tests |
| Independent tasks run at once | PASS | Live: two at once |
| Conductor makes and runs a dependency graph | PASS | Live: planned by Groq |
| Retry and refinement loops | PASS | Tests |
| State survives a restart | PASS | Live: killed and resumed |
| Project context saved and found again | PASS | Tests; workers received memory and code in the live run |
| Chat and editor work together | PARTLY | Both work. The new conflict warning was not tried by hand |
| Files can be read and changed | PASS | Live, including a refused save over a newer version |
| Terminal | PASS | Live |
| Git | PASS | Live |
| Browser testing | PASS | Live: open, click, check |
| Tests and builds really run | PASS | 1,224 tests, type check, build; live: the delivered project's own tests |
| Failures visible and recoverable | PASS | Tests; live: Resume |
| Secrets protected | PASS for what was checked | Keys encrypted on disk, removed from logs. No full security audit was done |
| Nothing important broken | PASS | Full test suite |

## Limits

- The live project was a four-file library. A full client website has not been built from start to finish in this round.
- Only Windows was tried.
- Groq's free tier allows 8,000 tokens a minute for `gpt-oss-120b`, so two or three workers on Groq at once reach it.
- OpenCode reports no input tokens in this mode, so its token counts are output only.
- Claude Code was not signed in, so it was not tried.

## Execution log

1. Audit, then the five gaps.
2. First live run used the owner's Codex plan by mistake: one task finished (196,574 tokens in, 1,175 out) and a second had started.
   Plans counted as free, and Claude Code was signed out. Stopped at once; free models now come first.
3. Free OpenCode model (`muse-ember-1.1-free`) wrote the task graph; reviewed and adjusted by hand.
4. Run with OpenCode only: all passed except parallel work. Second workers added.
5. Run with Groq: passed. A stray file led to the `PWD` and read-only faults.
6. Groq was also doing the building. The reason was the empty OpenCode list.
7. A locked folder after the kill led to the Stop fault.
8. Last run: all 20 checks passed, no errors logged.
