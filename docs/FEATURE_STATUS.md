# Ventriee — Feature Status

Last updated: 2026-12-26

## Legend
- ✅ Implemented & wired
- 🟡 Partial / stub
- ❌ Not started

---

## Phase 1 — Core Application Shell
| Feature | Status | Notes |
|---|---|---|
| Electron desktop app | ✅ | electron-vite, electron 45 |
| Collapsible sidebar | ✅ | Ctrl+B toggle |
| Command palette | ✅ | CommandBar.tsx |
| Multi-workspace tabs (Home/Plan/Office/Code) | ✅ | ws-toggle in topbar |
| Resizable panels | ✅ | Sidebar, code sidebar and bottom panel drag-resize; sizes persist |
| Dark theme | ✅ | CSS variables in styles.css |
| Light theme | ✅ | Settings → Appearance: Dark / Light / Match Windows (`settings.theme`) |
| Monaco Editor | ✅ | monaco-editor 0.55.1 |
| File explorer | ✅ | CodeWorkspace/FileTree |
| Terminal (xterm + node-pty) | ✅ | Multiple slots |
| Auto-update | ✅ | electron-updater |

## Phase 2 — Multi-Model AI Provider System
| Feature | Status | Notes |
|---|---|---|
| Anthropic / Claude | ✅ | api-anthropic adapter |
| OpenAI / GPT | ✅ | api-openai adapter |
| Google Gemini | ✅ | api-gemini adapter |
| OpenRouter | ✅ | api-openrouter adapter |
| DeepSeek | ✅ | api-deepseek adapter |
| Mistral | ✅ | api-mistral adapter |
| Ollama (local) | ✅ | api-ollama + cli-ollama |
| LM Studio | ✅ | compatible endpoint |
| Custom OpenAI endpoints | ✅ | api-custom + cli-custom |
| xAI / Groq | ✅ | api-xai + api-groq adapters (OpenAI-compatible, keyed; XAI_API_KEY / GROQ_API_KEY) |
| Add / edit / remove providers | ✅ | SettingsPanel → Engines |
| Model discovery | ✅ | Models fetched per provider |
| Secure credential storage | ✅ | integrationCredentials.ts AES-256-GCM |
| Streaming responses | ✅ | SSE on all API adapters |
| Token / cost tracking | ✅ | sessions table, RunSummary |
| Fallback models | ✅ | Agent runs: routed fallback chain; a failed task escalates to the next model (`routeModels` in `shared/routing.ts`, orchestrator). Planning chat uses the picked model only |
| Intelligent model routing | ✅ | Capability profiles per model + task shape + costPreference (`shared/routing.ts`); profiles are derived from model names, owner overrides in Settings |
| No billed model without permission | ✅ | Off by default (Settings, Workers). Free models first, then the owner's own Claude, Codex or Gemini plan. Free models that may train on your code are a second switch, also off |
| Resume a stopped run | ✅ | Finished tasks stay finished; Resume in the command bar carries on after a stop, failure or restart |
| Task graph | ✅ | Plan panel, Graph: what waits for what, state, worker, time, tokens and model per task |
| Model-size floor for hard tasks | ✅ | Hard or code tasks drop models under 7B (name-parsed size, e.g. `2b`, `500M`) when a bigger or unknown-size option exists; non-chat models (guard/embed/audio/image) are never routed; small vision-only models (<=4B) are marked non-coders; CLI engines keep a strong default profile; with only tiny models left, routing fails fast and parks the task as `blocked` instead of burning retries (`CODING_FLOOR_B` in `shared/routing.ts`) |

## Phase 3 — AI Chat & Prompt Studio
| Feature | Status | Notes |
|---|---|---|
| Persistent conversation history | ✅ | conversations + chat tables |
| Multiple threads | ✅ | Sidebar session list |
| Project context | ✅ | projectId scoped |
| Model selector | ✅ | ModelPicker in chat bar |
| File/image attachments | ✅ | Attachments.tsx |
| Markdown + code rendering | ✅ | RichText.tsx, including http(s) links and tables |
| Streaming | ✅ | onChatChunk IPC |
| 6-stage workflow (Chat→Prompt→Enhance→Assign→Execute→Review) | ✅ | Workspace.tsx StageStrip |
| Prompt creation from chat | ✅ | promptCreate IPC |
| Prompt enhancement via optimizer model | ✅ | promptEnhance IPC, Ollama supported |
| Prompt history | ✅ | PromptPanel with version list |
| Reusable templates | ✅ | Templates picker in the chat composer: save the current draft as a named snippet, insert it in any project, delete it (`chat_templates` table, `chatTemplateSave`/`Delete` IPC) |
| Message editing / regeneration | ✅ | Planning chat: edit any of your messages or regenerate the last reply; later turns are replaced (`Store.rewindChat`). Attached images are not resent |
| Conversation export | ✅ | "Export transcript" saves the active session as Markdown (`## You` / `## Assistant (model)` turns); `chatExport` IPC + `shared/transcript.ts`. Empty sessions refuse to export |
| Branching | ✅ | "Branch from here" on any message creates a new session holding the turns up to it; the original is untouched. Sidebar shows "(from Session N)". `chatBranch` IPC + `Store.branchConversation` |
| Intent-aware replies | ✅ | Planning chat classifies each owner message (prototype / feature / fix / question, `src/main/orchestration/intent.ts`) with one cheap model call and a local heuristic fallback, then steers the reply: 3–5 focused questions with defaults in one message when the idea is open, a "Here's what I'll do" card (goal / scope / out of scope / done means) before any build talk, reproduction-first for fixes, plain answers for questions. Gated on the `clarifyBrief` setting |
| Project preparation (idea to approved architecture) | ✅ | `src/shared/projectSpec.ts` turns the idea into a structured spec (category, platforms, capabilities, audience, scale, security, performance, essential questions with defaults). `src/shared/stackAdvisor.ts` scores a curated catalogue per layer (frontend, mobile, desktop, 3D, backend, database, auth, payments, realtime, AI, storage, jobs, data, hosting, monitoring, testing) against the spec and shows pick, alternatives, why, cost, lock-in. Owner swaps any layer, then approves; `docs/ventriee/architecture.md` + `spec.json` are written into the project and the planner receives the approved stack. PrepareCard in Simple mode (build gated on approval) and in the developer Plan sidebar |
| skills.sh discovery and install | ✅ | `src/main/extensions/skillsDiscovery.ts`: pinned `skills@1.11.0 find` per stack layer, parsed and vetted (GitHub owner/repo only, install floor, vendor trust, name relevance). Install only on owner selection: shallow clone, static security scan (`skillsec`), copy to registry and project `.agents/skills/` (OpenCode reads it), provenance (commit, license, scan) in kv. Skill scripts never run |
| Resource registry | ✅ | Official docs per approved layer plus installed skill pages, reachability checked (cached 7 days across projects); reachable docs go to the planner |
| Simple mode for people who cannot prompt | ✅ | First screen of a new install (existing installs keep theirs). Starters to tap, rough or Hinglish messages, at most three plain questions with answers to tap, a folder per idea in `Ventriee Projects`, a plain summary, changes after the build, and errors that say what to do. `node scripts/checks/beginner-check.mjs` uses it in a real window with a stand-in AI |
| Planned pages that nobody built | ✅ | At the end of a first build, the addresses in `docs/03-Sitemap.md` are compared with the code (`checks/plannedPages.ts`). A page that no code serves becomes one self-repair task, and the final report names any that are still missing. It knows Express-style routes, mounted and nested routers, and pages that are files. When most pages look missing it says nothing, because the project probably names its pages in a way it does not know. It does not run on later changes, so a page the owner removed is not built again. `tests/planned-pages.test.ts` |
| Going on when free models run out | ✅ | Build work waits for the free limit to come back and leaves the owner's plan alone. Simple mode shows one button, "Go on now with my Codex plan" (or Claude, Gemini); Settings, Workers has the same switch (`planWhenFreeOut`). Waiting tasks start at once. Codex's own limit message is recognised, so it does not cost a task its tries. `tests/plan-when-free-out.test.ts` |
| Reviews that could not run | ✅ | When the reviewing model fails or gives no verdict, up to two other models are asked. If none answers, the final report names the task as not reviewed. |
| Menu groups, resizable panels and app size | ✅ | One page list in `components/AppNav.tsx` drives the sidebar and the Ctrl+K palette: the open project, four workspaces, then This project, AI team, Automate and Business (foldable, remembered), with Marketplace, Help and Settings at the foot. Each page's title matches its menu label. Panel edges drag, move with arrow keys, reset on double-click and are remembered (`components/Resize.tsx`); a menu dragged narrow shows icons only. Settings, Appearance sets the size of text and buttons from 80% to 150%, also Ctrl and +, - or 0. |
| Technology-stack pick | ✅ | Simple mode: Ventriee chooses, unless the owner opens "See the full plan and choose the technology", where a "Build it with" card offers three presets (Next.js app; React + Express API; static website) with every field editable (`src/shared/stacks.ts`). The pick rides into the brief as a clarification answer on assign; nothing builds until the owner approves |

## Phase 4 — Agent Management
| Feature | Status | Notes |
|---|---|---|
| 16 built-in agent roles | ✅ | roles.ts |
| Custom agent builder | ✅ | ProjectPanel agent editor |
| Skills per agent | ✅ | skills field on agents |
| MCP tools per agent | ✅ | passed via --mcp-config |
| Agent task queue | ✅ | tasks table + orchestrator |
| Task dependencies | ✅ | parentId on tasks |
| Agent execution logs | ✅ | events + sessions tables |
| Office floor visualization | ✅ | OfficeFloor.tsx (SVG and CSS) |
| Agent inspector | ✅ | Inspector.tsx |
| Multi-agent orchestration | ✅ | orchestrator.ts pipeline |
| Outcome report | ✅ | When a run finishes, the owner gets one dense message: the verdict (complete / failed with the unfinished task titles / paused), what was built (done task titles, capped), where to see it (the live preview URL when one is running, otherwise the project folder), and what was skipped (`src/main/orchestration/outcome.ts`) |
| Independent verification | ✅ | When a run ends with done work, `src/main/checks/verify.ts` runs tool checks the agents cannot mark themselves: security scan, static accessibility (alt text, labels, lang, title), performance (images over 500 KB, render-blocking scripts, images without size), the project's own lint/typecheck and `npm test`. Writes `docs/ventriee/verification.md` and adds one line to the outcome report. No tokens used |
| Quality gates are repaired, not only reported | ✅ | `checks/qualityGates.ts`: security, accessibility, speed, launch basics and the design system join the repair loop after a build, as at most two fix tasks, and are checked again. Faults from before the run are left alone. The final message says whether the result may go online and what was not checked |
| Design system is enforced | ✅ | `checks/designGate.ts`: a designer whose `docs/design-system.md` leaves out colours, fonts, spacing, states, phone rules or reduced motion gets it back once; colours and fonts outside it are repaired |
| Reference sites are studied without extra tools | ✅ | `orchestration/referenceStudy.ts` reads three sites from the niche's Awwwards page (fonts, colours, type size, corners, motion) from their public HTML and CSS, once a week per niche. Their code is not run and their text is not passed on. Follows the "research URLs" setting |
| Niche design research | ✅ | `src/shared/designResearch.ts` maps the idea to its Awwwards category (slugs checked against the live site), a godly.website search and app galleries for mobile. Designers study 3 to 5 references, record one pattern from each, and write `docs/ventriee/design-system.md` (tokens, type, spacing, motion, components); frontend workers must follow it. API-engine workers get the URLs only |
| Static-site detection | ✅ | "Plain HTML, one page, no backend" ideas stay static: no inferred accounts, tenants, API or database. New `plain-html` frontend option with static hosting |
| Headless agent browser | ✅ | Settings → Headless agent browser (on by default): agent checks and the verification `browser` check (phone/tablet/desktop renders, sideways scroll, console errors) run in a hidden Electron window; the owner's own scripts stay visible. Hidden runs never click or type on non-local sites |
| Moli research browser (optional) | ✅ | When [Moli](https://github.com/lexmount/moli) is installed, addresses in the brief are rendered to Markdown by it (`src/main/preview/moli.ts`) before planning |
| Launch-polish check | ✅ | Verification area `launch` (warns, never fails): meta description, Open Graph tags, favicon, framework-default title, custom 404, lorem ipsum, one h1 per page, robots.txt, sitemap.xml, source maps in dist/build/out |
| Resource library additions (2026-12-22) | ✅ | Catalogue: Lenis, Anime.js, React Bits, Magic UI, Aceternity UI, daisyUI, Fontshare, Haikei (links and npm versions checked). Design research adds format galleries (Mobbin, Page Flows, Appllama for mobile; One Page Love, landing.love, Land-book for one-pagers; Refero, Lapa Ninja for SaaS; Dark Mode Design, minimal.gallery by style). Design kit names the AI-slop tells and the launch basics. Security workers get a manual hardening and 20-point login checklist. greensock is a trusted skills.sh owner |
| Resource intelligence registry | ✅ | `src/shared/resourceIntel.ts` + `src/main/knowledge/resourceRegistry.ts`. Daily discovery: free-for-dev and awesome-mcp-servers lists, GitHub topic search (new repos gaining stars and established active ones), the brief's seed repos (ECC, free-for-dev), Hugging Face trending text models, skills.sh. Hourly recheck batch (25): broken links, archived or stale repos, licence, latest release; free-for-dev entries that vanish are marked delisted. Each entry scored 0-100 (popularity, activity, health, licence), versioned with a change history, with live alternatives for stale ones. Planners get at most 5 matching lines per brief. Proposals for the IDE itself (well-scored new tools, the Conductor's `ideSuggestions`, the owner's own) are checked in a throwaway shallow clone (licence, install scripts, dependency count, static scan; nothing runs) and need the owner's approval; approved skills.sh skills install through the scanned skill installer, anything else is recorded for the owner to install. Settings, Resource discovery switch; Resources, Discovered online and Proposals views. UI not checked in the running app (needs sign-in) |
| Working method + curated skill catalog | ✅ | `src/shared/methods.ts`: file-writing workers get evidence-before-claims, test-first and change-only-what-is-asked rules; fix tasks also get root-cause-first debugging (from obra/superpowers, MIT). Plan review names the root cause and drops a repeated failed approach. `skillsDiscovery.ts` searches the Agentic Awesome Skills index (sickn33, MIT/CC BY 4.0): every risk label (safe first, then unknown, critical, offensive, with the label explained before install); the install scan decides; installs fetch just that folder with a sparse checkout and still pass the skill scan and owner approval. Registry seeds and topics now track superpowers, GSD Core, OpenSpec, BMAD, gstack and similar. Tests: `tests/methods-catalog.test.ts`. |
| Skill scan: key and data theft | ✅ | `skillsec.ts` adds K1 (tells the agent to send keys, tokens or .env out), K2 (request-capture hosts), K4 (browser password, cookie or wallet files), all blocking, and K3 (asks for a key in chat), a warning only so key-needing skills still install. Attack text quoted in a skill's reference folders warns instead of blocks; RA1b, AR2, P3 and AST1 no longer fire on project CLAUDE.md edits, 'no warnings' builds, API calls or JS `exec` helpers. Over the 3,899 catalog skills: 19 blocked (was 59), 31 warned. |
| Frontier lead, worker models | ✅ | `shared/team.ts`. Settings → Lead model (default Automatic): Codex, then Claude Code, then Gemini CLI through the owner's own sign-in, then frontier API keys when paid models are on; each is tried in turn; checked live with Codex. Groq plans only when 'Also plan with Groq' is on. Automatic routing gives build tasks to OpenCode and local models first ('Workers do the building'), and to any model only when none is available. Briefs planned on a local model stay local. |
| Freebuff worker | Off | Freebuff's server refuses scripted use (`prompt_policy_refused`) and counts strikes against the account, so agents never run it. Open it by hand from the Code view. `engines/freebuff.ts` is kept but nothing calls it. |
| Timed-out work is kept | ✅ | Found in a live run (Codex lead, OpenCode free worker): the worker built the site, kept polishing with screenshots, hit the 30 minute limit, and the next model started over. A writing CLI run that times out after changing files is now checked and reviewed as it is (`tests/worker-timeout.test.ts`, red-green checked). Workers are told to stop once the acceptance criteria are met and to keep screenshots and throwaway scripts in `.ventriee/scratch`, which hosting never publishes. The last try on the owner's own plan stops after 12 tool steps when earlier work has landed, 30 when none has (Codex and Claude Code; Gemini has no such option). |
| Clean project between tasks | ✅ | Found in the hospital test build: declared packages are installed before worktrees are made and before checks, with the lock file left alone (`checks/dependencies.ts`); servers an agent leaves running in its worktree are found by command line or working folder and stopped (`orchestration/strays.ts`); self-repair stops when a round leaves the failure exactly as it was. `tests/build-upkeep.test.ts` |
| Destructive command guard | ✅ | `shared/commandGuard.ts`: one deny list (rm -rf, force push, reset --hard, clean -f, Remove-Item -Recurse, format, DROP TABLE, curl pipe to shell and more; idea from garrytan/gstack). Claude Code gets it as `--disallowedTools` for Bash and PowerShell. A writing OpenCode run gets `.opencode/opencode.json` for its duration (`engines/opencodeGuard.ts`; merged into an existing file and put back, kept out of git), which also stops the agent editing that file; checked live with OpenCode 2.1.4. Codex keeps its workspace sandbox. Pattern matching is best-effort; the pre-run checkpoint stays the backstop. |
| Prompt budget | ✅ | `shared/promptBudget.ts`: a worker prompt may use 40% of the model's context window; Design research, Design kit, teammates and skills lists go first, then context and prior deliverables are shortened. Task, acceptance, rules, method and security never shrink. Logged when it happens. Failure output fed to reviews and the verification summary goes through `squeezeOutput` (errors kept, noise dropped). |
| Lessons across projects | ✅ | `MemoryService.appendGlobalLesson`: a task that passed only after a failed attempt, and one the team gave up on, become an entry in `global/lessons.md` (newest 40), which every project's memory retrieval can match (idea from thedotmack/claude-mem). |
| Project documents before a big build | ✅ | `orchestration/projectDocs.ts`, `orchestrator.documentBuild`. A first plan of 4 or more tasks gets one planner call that settles tables, roles, routes and rules, written as `docs/01` to `12`, plus `13-Build-Order.md` and `AGENTS.md`. A brief already in the app's sections needs no call. Existing files are kept. Agents are pointed at them; a model that cannot open files is shown roles, database and architecture. Docs and change records are committed, since uncommitted ones switched off separate copies. Tests: `tests/projectDocs.test.ts`, `tests/orchestrator-upkeep.test.ts`. Not yet used in a full build |
| Change records | ✅ | `orchestration/changeSpec.ts`: a run on a project that already had one writes `docs/changes/<date>-<slug>.md` with why, ADDED requirements with acceptance, and a task checklist ticked at run end (idea from Fission-AI/OpenSpec). Not an approval gate: runs stay autonomous. |
| GitHub sign-in for discovery | ✅ | `githubTokenSource` in `resourceRegistry.ts`: when the GitHub CLI is signed in, registry calls to api.github.com carry that token (5,000 calls an hour, 30 searches a minute; checked live), and the search gap drops from 7 s to 2.1 s. The token stays in the main process and is never stored or logged. |
| Human approval gate | ✅ | Deploy-phase tasks pause in `approval` status; approve/reject from Inspector, Rail or SimpleMode (reason optional on reject); stale Inspector taps are a no-op |
| Planner reviews failed attempts | ✅ | When a task is reworked or a QA/evidence check fails, the planner model (Settings → Planning) reviews the evidence and writes specific fixer notes ("Planner follow-up: …") that lead the next attempt; null on any planner error, so the loop never blocks on the reviewer (`src/main/orchestration/plannerReview.ts`) |
| Checkpoint / undo | ✅ | checkpoints service |
| Agent cancellation | ✅ | stop IPC |
| Jev memory reranking | ✅ | Optional Jev connector key reranks saved memories before they reach agents (src/main/engines/jev.ts); without a key retrieval is unchanged |
| Groq conductor | ✅ | With a Groq key saved, planning and the questions before it run on `openai/gpt-oss-120b`; a Groq error falls back to the planner's own engine, and a local planner never uses Groq. Switch in Settings → Run policy. Tested with mocked replies; no live Groq call yet |
| First-run setup guide | ✅ | SetupGuide.tsx: 1. Groq key (required, checked with Groq), 2. coding tool, 3. hosting. Closing it without a key brings it back on the next launch |
| Agents designed per brief | ✅ | The Conductor decides how many agents a brief needs and writes each one's role, objective, instructions, model tier, file rights and tries; agents ask for more agents with a REQUEST AGENT block and the Conductor decides; failed tasks get one rescue; agents made for a job leave when it is done; risky tasks get an independent reviewer (`lifecycle.ts`, `orchestrator.ts`, tests/dynamic-agents.test.ts) |
| Built-in specialists | ✅ | Frontend, Security and SEO ship with the app (`src/main/orchestration/roles.ts`), editable in Workers and replaceable by a team pack; the planner creates any other specialist a brief needs |
| Own hosting accounts | ✅ | Settings → Hosting signs in to the user's own Vercel, Supabase and Convex through each vendor's CLI; "Put it online" makes a Vercel preview from a copy without env, key and database files. Deploying has not been tried with a real Vercel account |

## Phase 5 — MCP System
| Feature | Status | Notes |
|---|---|---|
| MCP client (Claude Code --mcp-config) | ✅ | passed to cli-claude workers |
| Add / configure MCP servers | ✅ | SettingsPanel → MCP tools |
| Enable / disable servers | ✅ | enabled flag on McpServer |
| Test connection | ✅ | Settings → MCP tools → Test: stdio and streamable-HTTP handshakes (`mcpInspect.ts`); SSE servers can be used but not tested |
| Browse tools, resources, prompts | ✅ | Listed (all pages) under each server after Test |
| Environment variables / auth headers | ✅ | Per server `env` and `headers`, written into the worker MCP config. Stored encrypted at rest with `safeStorage` (`mcpSecrets.ts`), plaintext values migrated on startup; visible warning when the OS keychain is unavailable |
| Remote (HTTP / SSE) servers | ✅ | `url` + `transport` on McpServer |
| MCP Marketplace | ✅ | Sidebar → Marketplace: search the official registry (registry.modelcontextprotocol.io), featured searches, versions, publisher namespace, install npm / PyPI (uvx) / Docker / remote; installs pinned and switched off |
| Per-agent server access | ✅ | `mcpServers[]` on agent; `writeMcpConfig` filters to that list; picker in Settings → Workers |
| MCP tool-call logs | ✅ | `mcp_tool_calls` table; `mcpToolCalls` IPC; Inspector → MCP tab shows calls for the latest session |
| Reviews | ✅ | The registry publishes none, so Marketplace cards carry the owner's own 1 to 5 stars and a note, kept on this desktop (`extensions/mcpReviews.ts`, kv `mcpReviews`) |
| Secret storage | ✅ | Server env/header values are encrypted at rest with the OS keychain via `safeStorage` (`mcpSecrets.ts`) |

## Phase 6 — Skills System
| Feature | Status | Notes |
|---|---|---|
| Skill install from directory | ✅ | skillScanner.ts |
| Skill enable/disable | ✅ | SkillsPanel.tsx |
| Assign skills to agents | ✅ | skills[] on agent |
| Skill editor | ✅ | In-app SKILL.md editor in SkillsPanel (edit icon per skill) |
| Skill marketplace | ✅ | SkillsPanel → Marketplace tab: the built-in checked list + install from a Git URL or a folder inside a repository |
| Finds skills by itself | ✅ | `src/shared/trustedSkills.ts`: 43 skills from their makers' repositories, each fixed to one commit. Before planning, a build adds up to 6 that the brief, the stack or `package.json` calls for (`PrepareService.autoInstall`), scanned again on install; one the owner removes stays removed; off switch in the Marketplace tab. The Prepare search also looks through 27 trusted repositories by skill name, and the owner picks from those |
| Code map built in | ✅ | `src/main/knowledge/graphifyTool.ts` sets up a private graphify the first time a build needs it: fixed versions, checked download, no Python needed. `codegraph.ts` refreshes the map before each plan and task and gives the related files to the agent. Switch in Settings; map and questions in Code, Code map |
| Checklists while building | ✅ | `src/shared/checklists.ts`: login, forms and server routes, public pages, personal data and AI features. An agent gets only the ones its task calls for |
| Custom skill creation UI | ✅ | Create form in SkillsPanel |

## Phase 7 — Plugin System
| Feature | Status | Notes |
|---|---|---|
| Plugin manifest | ✅ | `ventriee-plugin.json` (pluginManifest.ts): id, semver version, minAppVersion, dependencies, contributes |
| Contributions | ✅ | Skills (security-scanned), MCP servers (added off), workflows (added disabled), agent templates, themes, prompt shortcuts (command bar) |
| Install / update / remove | ✅ | From a folder or an https Git URL; preview shows permissions first; update keeps the owner's server on/off + env; removal takes back exactly what was added |
| Dependencies / compatibility | ✅ | Required plugins and versions checked both ways; minAppVersion enforced |
| Sandboxing | ✅ | Declarative only: no plugin code runs; paths must stay inside the plugin folder; theme values limited to colours on known variables |
| Error reporting | ✅ | Per-plugin problems listed in the Marketplace |
| UI extensions / editor enhancements / code tools | ❌ | Would need running plugin code; deliberately not supported |

## Phase 8 — Automation Engine
| Feature | Status | Notes |
|---|---|---|
| Automations CRUD | ✅ | AutomationsPanel.tsx |
| Trigger types | ✅ | Through Workflows: manual, schedule, webhook, file change, git commit, agent run finished / failed |
| Actions (run agent, command, etc.) | ✅ | Through Workflows: agent run, command, AI, HTTP, browser steps, notify, run another workflow |
| Retry policy | ✅ | Per step, up to 3 retries with backoff |
| GitHub PR / issue triggers, build/test-failure triggers | ✅ | Workflows: github_pr (PR list changes) and github_ci (a CI run fails) triggers, polled every 30 s via gh; fires on change only |
| Execution logs | ✅ | events table |
| Enable / disable | ✅ | enabled flag |

## Phase 9 — Visual Workflow Builder
| Feature | Status | Notes |
|---|---|---|
| Node-based editor | ✅ | WorkflowsPanel.tsx: drag steps, drag port-to-port links, click a link to remove |
| Trigger nodes | ✅ | Start step: manual, webhook (127.0.0.1:47615, secret token), file change (filter, own edits ignored), git commit, run finished / failed; plus schedule |
| AI / agent nodes | ✅ | Ask AI (planner engine), Agent team (full run, waits for it) |
| Logic nodes | ✅ | If (yes/no), Wait, Run another workflow, Switch (multi-branch by value), Loop (run N times with optional until), Parallel (concurrent AI prompts), Approval (pause for human OK) |
| Tool nodes | ✅ | Command (input as VENTRIEE_INPUT, never spliced in), HTTP request, Browser steps, Notify |
| Templates | ✅ | Test on every commit, Nightly agent QA, Mobile site check, Webhook summary |
| Workflow execution engine | ✅ | workflows.ts, live per-step status and log, retries, Stop, nesting up to 4 deep |
| Version history | ✅ | `workflow_versions` table; History button in WorkflowsPanel; max 50 snapshots per workflow |
| Approval step | ✅ | Approval node pauses BFS; approve/reject UI in run log; OS notification |

## Phase 10 — Browser Automation
| Feature | Status | Notes |
|---|---|---|
| Browser workspace | ✅ | Sidebar → Browser: a separate sandboxed Electron window (own session, no node, no permissions) driven by a step script, watched live |
| Steps | ✅ | goto, click, type, press, wait, waitfor, scroll, screenshot, text, viewport (responsive checks), expect … contains (expected vs actual), inspect (DOM: interactive elements + selectors) |
| Console / network / downloads | ✅ | Console and network logs per session; downloads saved to Downloads/Ventriee browser |
| Approval for sensitive actions | ✅ | Clicking, typing or pressing keys on a non-local site asks first (once per site per run) |
| Agents | ✅ | Any worker (API or CLI) in a frontend, designer or QA role gets the running app's address and can end its answer with a `=== BROWSER ===` script; Ventriee runs it in the sandboxed browser, pinned to the preview origin (no other sites, no tabs), and a failed step sends the task back with the result (`checks/agentBrowser.ts`, `tests/agent-browser.test.ts`). Also the Workflows Browser step, and the Playwright MCP server for Claude Code workers (off by default). Agents the plan hired get it as well. With no preview running, the task's own copy of the app is started for the check and closed after it; terminal agents leave their steps in `.ventriee/scratch/browser.txt`. Steps can sign in as a demo user, wait up to 5 seconds for a page that is still drawing, and `absent <text>` proves one user's data is gone for the next. Reviews use their own in-memory browser, one review at a time (`tests/orchestrator-upkeep.test.ts`). |
| Tabs | ✅ | `tab new` / `tab <n>` / `tab close` steps; target=_blank links open a new tab in the same window instead of navigating in place |

## Phase 11 — Cloud Agents
| Feature | Status | Notes |
|---|---|---|
| Remote execution | ✅ | Sidebar → Remote agents: SSH provider (remote.ts) behind a `RemoteProvider` interface for other clouds later |
| Workspace / clone / branch | ✅ | Fresh ~/ventriee-workspaces/<id>, shallow clone, `ventriee/<id>` branch, optional push |
| Setup, agent, build/test | ✅ | Setup command, then the agent CLI with the task in $VENTRIEE_TASK |
| Keeps running when the app closes | ✅ | Started detached (nohup + setsid); status polled when the app is open |
| Logs, cancel, artifacts, cleanup | ✅ | Live log tail, cancel (kills the process group), save changes as .patch, delete the workspace |
| Env vars, resource limits | ✅ | Per-run env (base64, never spliced as code); time limit always; memory limit where systemd is available |
| Hosted sandboxes (E2B) | ✅ | E2BProvider in remote.ts; provider toggle in RemotePanel; API key in Settings → Connectors |

## Phase 12 — Code Editor
| Feature | Status | Notes |
|---|---|---|
| Monaco with syntax highlighting | ✅ | |
| File tabs | ✅ | |
| Find / replace | ✅ | Monaco built-in |
| Git diff overlay | ✅ | |
| Inline AI completions | ✅ | completionEngine setting |
| Explain / refactor / fix via AI | ✅ | CodeWorkspace toolbar |
| Checkpoint restore | ✅ | |
| Multiple terminals | ✅ | office-1 / office-2 slots |
| VIM mode | ✅ | monaco-vim |

## Phase 13 — Git
| Feature | Status | Notes |
|---|---|---|
| Status / diff / commit / push / pull | ✅ | gitAction IPC |
| Branch management | ✅ | |
| Stash | ✅ | |
| Blame | ✅ | |
| GitHub sign-in | ✅ | Settings → GitHub: status, install gh, sign in (browser + one-time code via `gh auth login --web`), sign out; the token stays in gh's credential store |
| PR / issue management | ✅ | github.ts: list/view/diff/checkout/review/comment/merge via `gh` |

## Phase 14 — Terminal
| Feature | Status | Notes |
|---|---|---|
| Multiple terminal sessions | ✅ | |
| Shell selection | ✅ | terminalShell setting |
| Process management | ✅ | |
| Environment variables | ✅ | Per-project env vars in Project settings (`projects.envVars`); applied to new terminal sessions for that project (`TerminalService.open` extraEnv). Values that look like secrets are masked in the UI with a show/hide toggle |
| Phone access | ✅ | The website (workspace/dashboard.ventriee.in) is laid out for phones: monitor devices and runs, create and assign tasks, send a task to a desktop. The separate Expo phone app was removed in December 2026, so there are no push notifications |

## Phase 15 — Usage Analytics
| Feature | Status | Notes |
|---|---|---|
| Per-run cost / tokens | ✅ | RunsPanel: by model, by worker and by task |
| Today's spend | ✅ | spendToday IPC |
| Dedicated analytics dashboard | ✅ | AnalyticsPanel.tsx (sidebar → Analytics) |
| Cross-project aggregation | ✅ | By model and by project |
| Date filters | ✅ | 7 / 30 / 90 days / all time |
| Charts | ✅ | Daily cost bars |

## Phase 16 — Design System
| Feature | Status | Notes |
|---|---|---|
| Dark-first CSS design system | ✅ | styles.css with CSS variables |
| Accent customization | ✅ | Settings → Appearance: presets, custom colour, reset; saved as settings.accent |
| Light theme | ✅ | Settings → Appearance |
| Command palette | ✅ | CommandBar |
| Keyboard shortcuts | ✅ | keybindings setting |

## Agency-Specific Features (added this session)
| Feature | Status | Notes |
|---|---|---|
| Client CRM (kanban) | ✅ | ClientsPanel.tsx |
| Project profiles picker | ✅ | shell.tsx ProfilePicker |
| Client → Project link | ✅ | clientId on Project |
| Resource library | ✅ | Registry in `src/shared/resources.ts` merges skills, plugins, MCP servers, workflows, worker roles and a curated library catalogue; states (installed/available/needs install) come from real sources, library state from the open project's `package.json`; natural-language discovery (`discoverResources`) explains its matches. UI: ResourcesPanel.tsx |
| Security review (read-only scan) | ✅ | `src/shared/security.ts` + `src/main/checks/securityScan.ts`: secret patterns (masked), dangerous-code rules, .env hygiene, real `npm audit --json`; Security panel; digest injected into the security worker's prompt; `tests/security.test.ts` |
| Frontend visual QA loop | ✅ | `src/main/checks/visualQa.ts`: after a frontend worker delivers, the sandboxed browser renders the preview at desktop + mobile widths, screenshots both, and checks console errors and empty pages; failures rework the task with specific findings; reviewer receives the rendered-check summary; `tests/visualQa.test.ts` Without a preview it runs on the task's own copy of the app (`openForReview`). |
| Connectors (Resend/PostHog/Sentry etc.) | ✅ | SettingsPanel → Connectors; passed to CLI agent workers as env vars (`connectorEnv`) |
| Client badge in Plan view | ✅ | Workspace.tsx |
| Team invite by email | ✅ | Team page "Invite member" → invite-member Edge Function (owner/admin verified server-side; account created with an invite email or existing account joined); deploy steps in docs/cloud-setup.md |

---

## Still open
- Plugin code (UI extensions, editor enhancements) — kept out on purpose for safety
