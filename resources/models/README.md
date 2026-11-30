# Conductor model

Drop a GGUF model named `conductor.gguf` in this folder to enable the built-in
conductor.

- **Development**: this folder (`resources/models/`)
- **Packaged app**: `<install dir>/resources/models/` (next to the executable)

The source build the release pipeline uses is Qwen2.5-0.5B-Instruct GGUF
Q4_K_M from Hugging Face:

`node scripts/fetch-conductor-model.mjs` downloads it and verifies its SHA-256
before writing it here. It is referenced (not run) by `.github/workflows/release.yml`
so packaged apps ship a valid model. In development you can bring your own small
instruction model (2 GB or less) quantized to Q4/Q8 instead. The conductor runs on
CPU, so a 0.5–3B model is the right size for low-end hardware. Every run is
grammar-constrained to JSON, and if the file is missing or fails to load the app
keeps working with the deterministic planner and router.

See `docs/BUILD_PROGRESS.md` → Built-in conductor for details.
