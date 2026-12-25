# Ventriee

A desktop app (Electron, React, TypeScript) where the owner describes software and a team of AI agents plans, builds and
checks it on the owner's computer. This repository is public.

## Before you change anything
- Read the documents your work touches:
  - What it must do: docs/02-PRD.md, docs/06-Feature-Requirements.md
  - Code layout and where to add things: docs/08-Technical-Architecture.md
  - Tables: docs/07-Database-ERD.md. Roles: docs/04-User-Roles-Permissions.md
  - Security: docs/09-Security.md. Look: docs/11-Design-System.md
  - What to do next: docs/13-Build-Order.md. State of each feature: docs/FEATURE_STATUS.md
- Where a document and the code differ, the code is right. Fix the document.
- A line with "Assumed:" was not decided by the owner.

## Commands
- `npm install`, then `npm run dev`
- `npm run typecheck`
- `npm test` (one file: `npx vitest run tests/name.test.ts`)
- `npm run build`
- Website: the same install, dev and build commands inside `web/`

Some tests start real programs and can fail when the computer is busy. Run a failed one alone before calling it broken.

## Rules
- Make the smallest change that solves the whole problem, and use what the code already has.
- New logic gets a test. `npm run typecheck` and `npm test` pass before you finish.
- Never edit a database migration that has shipped. Add a new one.
- Never commit keys, `.env` files, private agent packs or character art.
- Others may be working here too. Stage files by name, never `git add -A`.
- Never open the app on the owner's real profile for a test. Set `VENTRIEE_USERDATA` to a temporary folder.
- Every push to master that passes its tests is released to users. Do not push or merge there without the owner's yes.
- Never run Freebuff from code. Its server refuses automated use and penalises the account.
- Plain English in the app and documents. No emojis or em-dashes.
