# Security model

Full detail: `docs/SECURITY_ARCHITECTURE.md` and `docs/SECURITY_REVIEW.md`. Summary of boundaries:

- Desktop: sandboxed renderer (`sandbox: true`, `contextIsolation`, no node integration). Every IPC call except the auth calls requires a signed-in session in the main process.
- Credentials: provider keys AES-256-GCM; MCP env/header secrets via OS `safeStorage` (plaintext fallback only with a visible warning). Output is redacted before storage (`redact.ts`).
- Files: agent file writes refuse paths outside the workspace and never touch `node_modules` or `.git` (`deliver.ts`).
- Skills and plugins: skills are statically scanned and their scripts never run; plugins are declarative only.
- Browser automation: separate sandboxed partition; actions on non-local sites ask first. Agent browser checks may only open the project's own preview address; other sites and tabs are refused before anything runs (`agentBrowser.ts`).
- Sales agents (optional pack): draft-only instructions and owner approval on every task; nothing is sent by an agent.
- Cloud: Supabase RLS on org roles owner / admin / project_manager / employee; append-only audit log; owner cannot be demoted. Tested on Postgres.
- Editions: Basic is the personal workspace; Agency is an organization workspace. The desktop shows the edition and the role the server reports (`shared/edition.ts`), but it is display only: the app is open source, so no client-side gate is a security boundary. Supabase RLS enforces every rule, and `tests/edition.test.ts` keeps the display in step with the policies. The company pack is protected by private repo access.
- Failover never bypasses provider auth or billing; it only tries models the owner configured.

Open: signed-in two-account RLS pass not yet done.
