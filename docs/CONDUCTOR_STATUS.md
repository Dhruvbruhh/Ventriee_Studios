STATUS: IN PROGRESS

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
