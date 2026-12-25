# Product Requirements

State on 2026-12-25. Per-feature detail is in [FEATURE_STATUS.md](FEATURE_STATUS.md).

| Area | It must | State |
|---|---|---|
| Brief | Take a chat message, a pasted brief, or a PDF, text or Markdown file | Works |
| Questions | Ask only when something important is missing | Works |
| Project documents | Write documents 01 to 13 and AGENTS.md before a first build of 4 or more tasks | Built and tested; not yet used in a full build |
| Plan | Break the brief into at most 12 tasks with checkable results, and design up to 8 agents | Works |
| Skills | Choose installed skills by purpose, find new ones, scan them before install | Works; the owner approves installs |
| Models | Let a strong model plan and free or local models build. No model billed by use unless the owner allows it | Works |
| Parallel work | Give each agent that writes code its own Git copy and merge it back after checks | Works |
| Checks | Run the project's checks, look at the running app, and have risky tasks reviewed by another model | Works |
| Recovery | Retry up to 3 times, then change the approach; resume after a stop or restart | Works |
| Result | Report what was built, what failed and what the owner must supply | Works |
| Publishing | Put a project online in the owner's own hosting account, after approval | Works |
| Editor | Code editor, terminal, Git, debugger and live preview | Works |

## Limits that matter
- When free allowance runs out, a build can fall back to the owner's own Codex, Claude or Gemini plan, or wait.
- The app needs a Supabase sign-in, so it needs a connection to start.
- Windows is tested most. macOS and Linux are built and released, but used less.
- The installers are not code-signed.

## Not planned
A native phone app (the website is the phone version), paid services, app stores, and scripted use of Freebuff.
