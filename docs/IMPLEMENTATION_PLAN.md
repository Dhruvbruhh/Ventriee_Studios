# Implementation plan

Order of work for the conductor, with state. Evidence for finished items is in
[FINAL_IMPLEMENTATION_REPORT.md](FINAL_IMPLEMENTATION_REPORT.md).

## Choices made, and why

| Choice | Reason |
|---|---|
| Extend the existing queue, do not add LangGraph | Tasks, dependencies and results are already saved in SQLite after every step. LangGraph's main lesson, continue from the last finished step and never redo finished siblings, needed one function (`resumeRun`), not a framework |
| Free first, own plan second, never billed by use | Matches the brief, and an unknown price is treated as billed |
| Block free models that may train on code | Client code must not leave without a decision by the owner |
| Retry at most 3 times, 2 if nothing changes | A third identical try costs the same and ends the same |
| Freebuff by hand | There is nothing to connect to |
| No embeddings | Word search has been enough, and embeddings need a model running or a paid service |

## Done

- [x] Cost rule and data rule in routing, with two switches in Settings, Workers
- [x] Free model for OpenCode runs where nobody chose one
- [x] Free planner as backup when the planner's sign-in fails
- [x] Resume after a stop, failure or restart; approvals survive a restart
- [x] Circular waits untangled; stranded tasks reported
- [x] Same failure twice stops the task
- [x] Second worker of the same role for independent work
- [x] Work outside the picked team left out
- [x] Warning while typing when an agent changed the same file
- [x] Freebuff from the command palette
- [x] OpenCode: models listed, Stop works, right folder, planning only reads
- [x] Live end-to-end check with free models (`scripts/checks/conductor-live.mjs`)

## Next, most useful first

1. Use it on a real client-style website: brief, supplied site, build, browser check, repair. The parts exist; the whole chain has not been proven on one real project.
2. A backup plan that fits libraries, scripts and data work, for when no model can plan.
3. Pause a whole run. Today one worker can be paused, and a run can be stopped and resumed.
4. Wait for a provider's limit to reset instead of failing the task, when every free model is at its limit.
5. Search by meaning, if word search turns out to miss things on a large project.

## 2026-12-14: agents designed per task

Directive: no fixed team; the Conductor creates, reuses and ends agents as the work needs them.

| Check | Result |
|---|---|
| `npm test` (14+ new tests in `tests/dynamic-agents.test.ts`) | PASS |
| `scripts/checks/dynamic-agents-live.mjs`, real app, Groq plans, free OpenCode models work | PASS. Three agents made for the brief, a reviewer made for four risky tasks on another model, all left when done, delivered service probed over HTTP |
| Groq deciding on four requests and failures (`decisionPrompt`) | 4 of 4 sensible: hired a payments engineer, refused a social media manager, retried a fixable task, left a missing key to the owner |
| An agent asking for another agent inside a live run | NOT SEEN. No model needed one in the live runs; covered by tests with scripted models |

Found by the live run and fixed: workers and reviewers only saw the plan's retelling of the brief, so one built the wrong
routes and the review passed it. They now get the owner's words.

## 2026-12-14: a whole client website, four times

`scripts/checks/website-live.mjs` gives the real app one owner's message (a nine-room hotel) and an empty folder. Groq
plans, free OpenCode models build. Every run finished; a person then looked at the pages and the code.

| Run | Minutes | What was wrong | Cause fixed in Ventriee |
|---|---|---|---|
| 1 | 5 | Booking form said "we will confirm" and sent nothing; preview saw a script, not a site; dark look nobody asked for; notes to the owner on public pages | Page check reads what the form's scripts can do; preview finds `src/`, `dist/` and so on; Ventriee's own taste no longer ships as the owner's preference; frontend rules |
| 2 | 13 | Stretched drawings; preview kept serving plain files after the project got a server; the owner was never told mail needs credentials | Page check; preview follows the project; `OWNER MUST:` lines reach the final report |
| 3 | 8 | "Placeholder image" boxes | The Conductor planned them; it now plans finished artwork, and the check reads the page text |
| 4 | 15 | Preview waited forever for a server that prints no address, and stayed blank because the site forbids framing; without mail credentials the page still says "was received" | Server found on a port it is given; framing allowed for local pages in the preview panel only; worker and reviewer rules on failed delivery |

Not proven by a fifth run: the last rule in row 4. Page checks need a rendered site, so they are skipped once a project has
its own server, until the owner has pressed Start in that project once.
