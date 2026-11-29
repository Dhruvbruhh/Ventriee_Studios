STATUS: IN PROGRESS

Round 3 plan quality (C14):

- [x] C14 — plan now enforces 3–8 tasks: `PLAN_SCHEMA` sets `minItems 3`,
      `maxItems 8`; system prompt tightened to "Plan 3 to 8 tasks covering
      design, making the pieces, and review/QA" with a 3-task example; and the
      conductor falls back to the deterministic planner when the model returns
      fewer than 3 tasks. Reviewer's intent (boutique hotel landing page) now
      plans 3–8 tasks with valid `needs`. Unit test for the <3 fallback and a
      real-model assertion (3–8 tasks, valid needs) added; 25 conductor tests
      pass. RAM unchanged (302 MB loaded, ~710 MB peak, ~191 MB after unload,
      ~24 tok/s).

Round 2 review fixes (C9–C13):

- [x] C9 — `unload()`/`disposeNow()` await `dispose()` on session → context →
      model → llama, clearing native memory (not just nulling refs); unload
      waits for the in-flight queue. Real-model test asserts RSS after unload is
      within 150 MB of before-load (measured 168 MB vs 72 MB baseline).
- [x] C10 — context sets `contextSize 2048`, `batchSize 256`,
      `flashAttention true` (required for q8) and reports the KV cache type
      actually used via `status().kvCacheType` (confirmed `Q8_0`). Measured
      peak RSS during plan() ≈ 636 MB (< 700 target); reported in docs.
- [x] C11 — `electron-builder.yml`: extraResources copies the GGUF to
      `models/conductor.gguf`; asarUnpack covers `@node-llama-cpp/**`; CUDA
      packages excluded via `files`. `scripts/fetch-conductor-model.mjs` owns
      the URL+SHA; `release.yml` downloads+verifies before packaging.
- [x] C12 — plan output passes `sanitizePlanNeeds` so `needs` only holds titles
      of earlier tasks; system prompt tightened with one short example.
- [x] C13 — `recoverGuard` runs after the model answers: auth → ask, rate
      limit/quota/5xx → fallback (or wait if none untried), never retry same
      engine more than once; unit-tested.

All gates green: `tsc --noEmit -p tsconfig.node.json`, `tsc --noEmit -p
tsconfig.web.json`, `tests/conductor.test.ts` (23 pass, real-model included),
and autopilot / orchestrator-escalation / routing suites.

Built-in conductor (C1–C8) checklist:

- [x] C1 — dependency `node-llama-cpp@^3.22.4` added; `asarUnpack` for its
      native binaries in `electron-builder.yml`; external to the main bundle via
      `externalizeDepsPlugin`. No weights downloaded; nothing fetched from
      Hugging Face. Runtime model turned `resources/models/README.md`.
- [x] C2 — `src/main/conductor.ts` loads `resources/models/conductor.gguf`
      (dev) / `process.resourcesPath/models/conductor.gguf` (packaged). Missing
      file → `available: false` with a reason; nothing else breaks.
- [x] C3 — RAM first: lazy load, 90 s idle unload, context 2048, one sequence,
      mmap, no mlock, GPU off by default (only on `gpu: 'auto'`), threads =
      min(4, physical), KV cache q8 when supported (falls back to F16), one-
      at-a-time queue. `stats()`/`status()` exposes loaded, rss before/after,
      tokens/s of last call.
- [x] C4 — fixed system prompt in `src/main/conductor-prompt.ts`; every call
      uses `LlamaJsonSchemaGrammar`. Four jobs each with a schema + a small pure
      function, all validated; on invalid output it falls back to the
      deterministic code in `conductor-core.ts` (reuses `src/shared/routing.ts`
      and `heuristicPlan`); never throws into the pipeline.
- [x] C5 — wired into `orchestrator.ts`: route used when deterministic routing
      finds nothing, recover classifies retry/fallback/ask/wait, compress shrinks
      the worker context; deterministic code used when the conductor is
      unavailable. Existing routing/spend/queue/planning code reused, not
      duplicated.
- [x] C6 — Settings: "Built-in conductor" switch (on by default), GPU auto/off
      option, live RAM + status line; minimal Apple-like UI in Run policy. IPC
      via the existing three-file pattern (`conductor:status`).
- [x] C7 — vitest: schemas/validation, fallback ladder order, idle unload timer
      (fake timers), missing-model path, real-model test guarded with
      `describe.skipIf(!existsSync(model))`. `tests/conductor.test.ts` (17 pass).
- [x] C8 — section added to `docs/BUILD_PROGRESS.md` (what it does, RAM numbers,
      how to drop in a model file).

All gates green: `tsc --noEmit -p tsconfig.node.json`, `tsc --noEmit -p
tsconfig.web.json`, and the conductor + related orchestrator test suites.
