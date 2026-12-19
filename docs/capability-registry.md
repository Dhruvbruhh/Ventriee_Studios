# Capability registry and integrations

Ventriee's Conductor can now draw on agent profiles, skills, workflows and rules from approved open-source sources. It loads only the few a brief needs. Code lives in `src/main/capabilities/` and `src/shared/capabilities.ts`.

## How it works

1. **Source registry** (`SOURCES` in `src/shared/capabilities.ts`). Each source records its URL, pinned commit, license, capabilities, integration status, security notes, the date it was last checked (2026-12-14) and why it was kept or rejected.
2. **Fetch** (`CapabilityRegistry.fetchSource`). This happens only when the owner acts, through `window.ventriee.capabilityFetch(id)`. A sparse git fetch downloads exactly the pinned commit and only the folders the adapter reads, into `userData/capabilities/sources/<id>@<sha12>`. Nothing in the checkout is run.
3. **Adapters** (`adapters.ts`). They turn ECC and Agent Skills layouts into one `Capability` schema: id, category, source and attribution, version, dependencies, runtimes, permissions, resources, model needs, input/output, interface and security class. Each original file stays where it is.
4. **Selection** (`selectForBrief`). Before planning, the Conductor matches by meaning first (`concepts.ts`), then by words (BM25), over metadata only:
   - phrases that mislead are rewritten ("email/password" means credentials, not mail), and the brief and every entry are tagged with concepts such as auth, testing or email;
   - a profile, skill or workflow must be mostly about a concept the brief names, so a brief that names none gets nothing;
   - the skill shortlist (at most 8) gets one optional rerank on a free API model (`rerank.ts`), chosen by routing. Without one, or on any failure, the concept ranking stands. `settings.capabilityRerank = false` turns it off;
   - at most 3 expert profiles, 4 skills and 2 workflows;
   - capabilities named for a stack the brief doesn't mention are left out (for example, a Django reviewer for an Express app);
   - matches below 40% of the best score are dropped;
   - past pass/fail outcomes adjust the ranking;
   - an empty pick is valid. There is no target agent count.
5. **Wiring** (`orchestrator.ts`):
   - Matching skills are lent to the plan, not installed. `SkillService.vetFolder` runs the skill scanner, and SkillSpector when it is installed, over the folder where it is, and can refuse it. The next brief starts with a clean list.
   - Skills that ship scripts are never lent. The run log names them for the owner to approve.
   - Offered profiles appear in the planner prompt. A team member the plan creates can set `"profile"` (checked by `checkTeam`) and then gets that playbook (capped at 1,500 tokens, with attribution) in its instructions.
   - Each task can get at most one workflow, capped at 800 tokens, and only when the workflow is mostly about a concept the task names.
   - When checked work passes or goes to rework, the result is credited (a dead engine or a cut-off reply is not counted) to its skills (`recordSkillUse`) and to its registry capabilities (`outcomes.json`).
6. **Self-expansion** (`proposeExpansion`). When a capability is missing, the Conductor searches the registry first, then the approved sources not yet fetched. It returns a proposal to fetch; it never fetches by itself.

## Roles, cost and runtime

- **Architect, editor and reviewer split** (an idea taken from Aider). `settings.roleModels.{architect,editor,reviewer}` sets an optional engine and model for each role, plus a `providerId` for a provider the owner added, so its address and key are used. Architect does the planning. Editor overrides routing for every task. Reviewer does the reviews. When a role is unset, the existing behaviour stays. Whether to iterate is still decided by the existing review → rework → escalation loop.
- **No paid fallback** (`withoutPaidFallback`). A route's first choice stays. Fallbacks behind it must be free or local. An escalated retry never moves onto a model with `free === false` unless `settings.allowPaidEscalation` is true. When only paid models are left, the task stops and asks the owner.
- **Runtime adapter** (`runtime.ts`). One interface over the CLI engines: discover, start (instruction plus context), stream events, result, cancel, failure (with the provider/model scope) and state. `RUNTIME_BACKENDS` states what each backend cannot do. For example: Claude Code returns its output only at the end; OpenCode and Ollama report no measured token counts; Ollama cannot edit files.
  - **Backend order:** OpenCode, then Freebuff, Claude Code, Codex, Gemini, Ollama and custom CLIs. Freebuff v0.2.39 has no headless flag and ignores a piped prompt, so the adapter discovers it and states its limits but cannot drive it: starting it returns a failed session that says to open it in the Terminal panel.
- The token controls that were already in place still apply: on-demand skills (`matchSkills`, 6 per task), the context budget, the squeezer, graphify, `maxConcurrentSessions` and spend caps.
- `settings.capabilityRegistry = false` turns the registry off.

## Integrations

| Source | Version / commit | License | Status | Used for | Limits |
|---|---|---|---|---|---|
| ECC (affaan-m/ECC) | 2.2.3 @ 4adeee67 | MIT | integrated | 72 agent profiles, 328 skills, 99 commands (workflows), 121 rules, 26 hooks | Hooks are recorded but quarantined and never run. 25 skills that ship scripts need the owner's approval. Rules are indexed but not yet injected. |
| anthropics/skills | c82f95bc | per skill: Apache-2.0; docx/pdf/pptx/xlsx are source-available | integrated | 19 Agent Skills | Each skill's LICENSE.txt is recorded. 11 skills ship scripts and need approval. |
| OpenCode | 5bf2886b | MIT | already-have | `cli-opencode` engine | No measured token counts; no resume |
| Ollama | 6c4c2f52 | MIT | already-have | local models | `cli-ollama` cannot edit files |
| graphify | 27692ddc | Apache-2.0 | already-have | code map | |
| SkillSpector | 87229b3e | Apache-2.0 | already-have | deep skill scan | Optional CLI |
| promptfoo | 66ba75de | MIT | already-have | planner evals | |
| MCP Registry | c03c2794 | NOASSERTION | already-have | MCP search and install | |
| Aider | 5dc9490b | Apache-2.0 | evaluated | architect/editor idea only | No push since 2026-05; not added as an engine |
| Freebuff | n/a | Apache-2.0 client | evaluated | used outside the app | Hosted service; no local CLI contract to wrap |
| Playwright MCP | 0b105c56 | Apache-2.0 | evaluated | can be installed through the MCP registry | Not bundled |
| OpenHands, SWE-agent, SWE-ReX | see SOURCES | MIT | rejected | | Docker sandbox; heavier than the current per-task git worktrees |
| E2B | 2a6afdcb | Apache-2.0 | rejected | | Paid hosted service |
| browser-use, mem0, LLMLingua, LiteLLM | see SOURCES | various | rejected | | Each overlaps something Ventriee already has and adds a service or model |
| Roo Code | b867ec91 | Apache-2.0 | rejected | | Archived |

## Known limits

- Selection uses metadata only. A brief that names none of the concepts in `concepts.ts` (a game, say) gets nothing from the registry; installed skills still match by words.
- The record of which capabilities a task used is kept in memory, so outcomes for tasks still running when the app restarts are not credited.
- There is no UI panel yet. Use `window.ventriee.capabilitySources()`, `capabilityFetch(id)` and `capabilitySearch(text)`.

## End-to-end check (dev app, 2026-12-14)

Brief, in a scratch Express API project: "login endpoint with email/password auth, bcrypt, tests first, security review". Planner: Groq `openai/gpt-oss-120b`, set as the architect role model. Workers: free models only.

- The Conductor installed the ECC skills `email-ops` and `ai-regression-testing`. The skill scan refused `search-first`.
- It offered three ECC profiles: `security-reviewer`, `code-reviewer` and `pr-test-analyzer`.
- The plan had 4 tasks. Vera (Code Reviewer) was hired with the `ecc/agent/code-reviewer` playbook.
- The first task got the `ecc/workflow/multi-backend` workflow in its context (4,074 of 6,000 tokens).
- Routing skipped the expired DeepSeek key and the Groq models that need terms acceptance or hit the 8,000 tokens-per-minute limit, and ran on Groq `qwen3.8-27b`.
- Weak spots seen: email skills matched the "email/password" brief, and the workflow pick was loose.

### Same brief after matching by meaning (2026-12-15)

Project `login-e2e-6`, same brief in shorter words, same planner.

| | 2026-12-14 | 2026-12-15 |
|---|---|---|
| Skills for the test-writing task | `mailtrap-email-integration`, `netlify-functions`, `email-ops`, `tdd`, `ai-regression-testing` | `security-review`, `fix`, `tdd`, `webapp-testing`, `setup-pre-commit` |
| Workflow for that task | `multi-backend` | `test-coverage` |
| Profiles offered | `security-reviewer`, `code-reviewer`, `pr-test-analyzer` | `security-reviewer`, `pr-test-analyzer`, `tdd-guide` |
| Reviewer's playbook | `code-reviewer` | `security-reviewer` |
| Skills added to the owner's store | 2 | 0 |

- No registry skill was lent in that run. `security-review` was already installed, and at the old 50% cut-off its score hid `tdd-workflow`. The cut-off is now 40%. That change is covered by a test and was checked on 12 briefs against the full catalogue, but not in a new app run.
- The run did not finish. The tests and the login endpoint were done. The code review task then hit its retry limit: the plan asked for a report that says "no open issues", and the code had real ones (a hard-coded JWT secret fallback, a seeded plaintext password). The security review and QA tasks stayed blocked behind it.

## When code counts as done

1. The project's own tests run in the task's workspace before anything is merged (`src/main/testGate.ts`). Missing packages are installed first, with their install scripts off.
2. A failure sends the work back. It is only allowed while another task still has code to write (tests first), or when the tests already failed before the run.
3. The reviewer sees the diff, so removed features are visible. If its engine fails, up to three other free models are tried. Paid ones are used only when the owner allows paid escalation.
4. If nobody can review, or the tests cannot be run, the task waits under "Needs you" instead of being marked done. A team without a reviewer is accepted on its tests and says so.
5. Work done in its own workspace is reviewed there and merged only once accepted, so rejected code never reaches the project; a rejected try is kept and the retry continues from it. Front-end work (judged on the running preview) and work the owner approves are merged first.
6. A review task that finds problems is accepted, and its problems become one fix task for the coder; the work that waited on the review waits for the fix too.
7. Workers list new packages in `package.json` instead of installing them; Ventriee installs them with install scripts off.
8. A provider whose API key was rejected is skipped until the owner saves another key.
