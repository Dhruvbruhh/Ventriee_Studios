STATUS: COMPLETE

The "New project — Choose a project profile" picker is gone. The New Project dialog
opens straight onto the details form: a project name and a workspace folder (with
optional client, starter template, and brief). Creating a project no longer asks for
a profile.

The built-in conductor (src/main/conductor.ts + conductor-core.ts) decides the team
and templates from what the owner writes in chat. If the conductor cannot run, project
creation falls back to the default profile silently, the same way the conductor always
falls back to its deterministic functions.

Existing projects keep working: their stored profile and any applied templates are
untouched, since creation previously wrote starter files into the folder and this
change does not alter that path.

Verification: typecheck passes, `npx vitest run` passes (160 files, 1105 tests), the
IDE e2e suite passes 63/63, and the New Project dialog in a screenshot shows no profile
cards and no profile step.
