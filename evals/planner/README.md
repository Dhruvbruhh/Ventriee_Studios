# Planner evals

Checks that a model, given Ventriee's real planner prompt, returns a usable plan:
valid JSON, every task complete, dependencies that exist, and a size that fits the
brief (1-3 tasks for a small edit, review and QA for a big build).

1. Set the key for each provider in `promptfooconfig.yaml`, for example
   `$env:GROQ_API_KEY = "gsk_..."` in PowerShell.
2. `npm run eval:planner`
3. `npx promptfoo@latest view` opens the results table.

`render.ts` builds `tests.json` from `planningPromptText` in `src/main/orchestration/planner.ts`,
so the eval always tests the prompt the studio sends. Add briefs to `BRIEFS` there.
