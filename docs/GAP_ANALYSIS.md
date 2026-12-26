# Gap analysis

Checked against the code on 2026-12-26. "Works" means code paths were read and automated tests cover them. It does
not mean the result was measured in a real AI build; the last section says what was not.

| Goal | Works | Closed on 2026-12-26 | Still missing |
|---|---|---|---|
| Strong model leads, cheap models build | Lead model plans and reviews; free workers build; model per agent; paid use off by default; daily limits | | |
| Agents made per project | Up to 8 per brief, own instructions, skills, file rights, tries and time; agents ask for more; they leave when done | | |
| Design | Awwwards niche mapping, design kit, screenshots at three widths | Reference sites are read by Ventriee itself; an incomplete design system goes back once; departures from it are repaired | Comparing screenshots before and after a change |
| Resource registry | Daily discovery (free-for-dev, MCP list, GitHub topics, Hugging Face, skills.sh), hourly recheck, licence and static scan, owner approval | | Running a new tool in a sandbox; today it is read, never run |
| Quality gates | Typecheck, build, tests, visual check, planned pages | Security, accessibility, speed, launch basics and design now enter the repair loop and are checked again; lint too; online-readiness verdict | Load tests; measured page speed (today it is read from the files) |
| Tokens | Usage per model and session; prompt budget; fixed scripts for fixed jobs; cheapest capable model first | Usage per task and per agent | A token limit per task: limits are tries, minutes and reported cost |
| Task graph | Dependencies, parallel work, cycle cutting, added tasks (10 per run, 2 deep), checkpoints, resume | The task most others wait for starts first; the next task gets the files and the end of the report | |
| Loops | 3 tries per task with the real error, planner follow-up, escalation, stop on a repeated failure; project repair rounds | The project loop covers every gate above | Work stops while the app is closed, and is resumed by hand |

## Faults found by the audit

- Security, accessibility, speed and launch faults were found after the repair pass had ended, so nobody fixed them.
- A run whose checks still failed after every repair could be reported as "Run complete".
- A resumed or assigned run skipped the final check altogether.
- The background security summary could describe the project as it was before the repairs.
- The design system had two different addresses in the prompts, and nothing checked that it was written or followed.
- The accessibility check reported labelled fields as unlabelled in React code.
- A task was handed the first 600 characters of what came before it, often the other agent's thinking.

## Limits

- Only faults the run itself brought in are repaired. Older ones are reported.
- A dependency's vulnerability is repaired only when it is critical.
- The gates read files. They are evidence, not proof that a site is secure or accessible.
- No AI build has run with these changes yet, so their effect on quality and tokens is not measured.
