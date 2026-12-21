# Changelog

## 2026-12-21

- Changed: roster and hiring moved out of `orchestrator.ts` into `roster.ts` (pure move).
- Added: Recommended skills in the Skills panel (ponytail, anthropics frontend-design, Vercel React best practices), installed through the vetted installer. Removed the old Featured skills list: all three links were dead.
- Fixed: the end-of-run accessibility audit waits up to 45 s for a preview that is still starting instead of skipping it.
- Added: the frontend agent ships a linked privacy policy whenever a form collects personal data.
- Changed: this work now sits on `origin/master` (0.3.8), branch `ventriee/directive-on-master`. Master already had its own agent faces (`AgentAvatar` with moods) and dashboard, so the 2026-12-20 avatar and dashboard changes were dropped in favour of master's. The edition line moved from the removed sidebar to Settings > Account. A quota or auth failure now marks the whole provider unusable in master's own failover. `agentBrowser.ts` moved to `src/main/preview/`.
- Added: Import leads on the Clients board. It reads the Lead Researcher table (`docs/sales/leads.md` in the open project) and adds rows not already on the board (matched by website, else name) as prospects; extra columns go into notes (`src/shared/salesLeads.ts`). Nothing is sent to anyone.

## 2026-12-20 (third cycle)

- Added: built-in browser checks for agents on any engine. A frontend, designer or QA worker can end its answer with a BROWSER block; Ventriee runs it against the project preview in the sandboxed browser, logs each step, sends the task back on a failed step and passes the result to the reviewer (`src/main/agentBrowser.ts`).
- Added: tasks that hit the retry limit are written to the pinned known-issues file.
- Added: importable sales agent pack (`docs/agent-packs/sales.json`): lead researcher, website auditor, proposal writer, outreach drafter. Draft-only, owner approval required.

## 2026-12-20 (second cycle)

- Added: design kit in frontend/designer worker prompts (`src/shared/designKit.ts`) and 10 vetted asset sources in the resource catalogue (icons, fonts, photos, illustrations, carousel, toasts), each with its licence.
- Added: shared `AgentAvatar`; pack faces now show on the dashboard, floor, assign dialog, project and settings panels, not only the Inspector. (Superseded 2026-12-21 by master's own `AgentAvatar`.)
- Changed: dashboard empty columns say what lands there; the sign-in background no longer runs through the text.
- Added: visual QA at 820px tablet width and a sideways-scroll check (new `overflow` browser step).
- Added: planning-chat failover (up to two routed alternatives; the reply names the failed model, the cause and the model that answered).
- Added: draft PRD at docs/ventriee/prd.md on architecture approval; never overwritten; the planner reads the edited file.
- Added: the approved stack is written to the pinned project decision log.
- Added: edition and role display (Basic = personal workspace, Agency = organization workspace with the server-reported role); `entitlementsFor` mirrors the RLS policies and is tested against the migration.

## 2026-12-20

- Added: model failover with cause and handoff (`src/shared/failover.ts`). A failed model's error is classified; quota and auth failures skip the rest of that provider; the next model is told why the last one stopped and which files it finished; finished files are kept.
- Changed: escalation log line now names the failure cause.
- Docs: current state audit, target architecture (with editions decision record), roadmap, model routing, security model, agent architecture, test report, feature matrix pointer.
