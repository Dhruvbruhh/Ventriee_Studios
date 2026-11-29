# Conductor model

Drop a GGUF model named `conductor.gguf` in this folder to enable the built-in
conductor.

- **Development**: this folder (`resources/models/`)
- **Packaged app**: `<install dir>/resources/models/` (next to the executable)

The file is never downloaded for you; bring your own, small instruction model
(2 GB or less) quantized to Q4/Q8. The conductor runs on CPU, so a 0.5–3B
model is the right size for low-end hardware. Every run is grammar-constrained
to JSON, and if the file is missing or fails to load the app keeps working with
the deterministic planner and router.

See `docs/BUILD_PROGRESS.md` → Built-in conductor for details.
