# Security model

Full detail: `docs/SECURITY_ARCHITECTURE.md` and `docs/SECURITY_REVIEW.md`. Summary of boundaries:

- Desktop: sandboxed renderer (`sandbox: true`, `contextIsolation`, no node integration). Every IPC call except the auth calls requires a signed-in session in the main process.
- Credentials: provider keys AES-256-GCM; MCP env/header secrets via OS `safeStorage` (plaintext fallback only with a visible warning). Output is redacted before storage (`redact.ts`).
- Files: agent file writes refuse paths outside the workspace and never touch `node_modules` or `.git` (`deliver.ts`).
- Skills and plugins: skills are statically scanned and their scripts never run; plugins are declarative only.
- Browser automation: separate sandboxed partition; actions on non-local sites ask first.
- Cloud: Supabase RLS on org roles owner / admin / project_manager / employee; append-only audit log; owner cannot be demoted. Tested on Postgres.
- Editions: the public app is open source, so no client-side gate is a security boundary. Company resources are protected by private repo access and RLS. See the decision record in `VENTRIEE_TARGET_ARCHITECTURE.md`.
- Failover never bypasses provider auth or billing; it only tries models the owner configured.

Open: signed-in two-account RLS pass not yet done.
