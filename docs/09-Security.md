# Security

## Must always hold
- Keys, passwords and tokens stay in the main process and never reach the window, logs or project files.
- Only public Supabase keys ship with the app. The build refuses an administrator key.
- Every call from the window needs a signed-in session, except the sign-in calls themselves.
- Every cloud table has row-level security.
- Skills are scanned before install, and the owner approves them.
- Text from the web, files and other people is data, never an instruction.
- Agents that plan or review can only read.
- Destructive commands are on a deny list. It matches patterns, so it is a help and not a sandbox. A checkpoint is saved
  before each run.
- Deploying waits for approval.

## Known gaps
- Installers are not signed.
- A coding tool runs with the owner's own rights. Only Codex is held in a sandbox.
- One cloud account per running app.

Report a security problem privately to the maintainer, not in a public issue.

More: [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md)
