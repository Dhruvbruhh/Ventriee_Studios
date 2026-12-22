# Model routing and failover

## Routing

`src/shared/routing.ts`. Each configured model gets a capability profile (context window, tool calling, vision, coding and reasoning scores, cost and latency tier, availability). Profiles come from provider data (Ollama `/api/show` parameter size and context), then name patterns as fallback, then owner overrides in Settings. `routeModels` ranks candidates for a task's role, difficulty and the owner's cost preference, applies a coding floor (no sub-7B models on hard or code work when a bigger one exists) and drops non-chat models. The orchestrator uses the ranked list as a fallback chain.

## Failover (added 2026-12-20)

`src/shared/failover.ts`, used by the attempt loop in `src/main/orchestrator.ts`.

When a model hard-fails:
1. `classifyFailure(error)` names the cause: `rate_limit`, `quota`, `context`, `auth`, `model_missing`, `outage`, `timeout` or `unknown`. A 429 counts as a rate limit unless it names billing, credit or `insufficient_quota`.
2. On `quota` or `auth`, every remaining candidate on the same provider is skipped: they share the empty account or rejected key. If nothing else is left, the task fails with the cause instead of burning attempts.
3. `handoff()` builds the next model's prompt: the original task plus a handoff section naming the previous model, why it stopped, and which files it already finished.
4. Finished `=== FILE ===` blocks from the failed attempt are carried and delivered once with the next model's answer. Half-written files are dropped.
5. Each attempt keeps its own session row, so history shows every try.

Never bypassed: provider auth, billing or subscription limits. A model is only tried if the owner configured it.

Planning chat (added 2026-12-20, `src/main/planning.ts`): the owner's picked model runs first. On a hard failure, up to two alternatives from the same router (planner-grade) are tried, skipping models behind the same account on quota or auth failures. The reply starts with a one-line note naming the model that failed, why, and the model that answered, and the message records the model that answered. Test: `tests/planning-failover.test.ts`.

Tests: `tests/failover.test.ts` (classification, file carry, prompt), `tests/routing-fallback.test.ts` (end-to-end: quota failure skips same-provider model, next provider gets the handoff prompt and delivers).
