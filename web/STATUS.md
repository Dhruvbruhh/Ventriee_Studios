STATUS: IN PROGRESS

# Ventriee web — Workspace CRM + IDE monitor

Two additions on top of the existing web app (one build, three subdomains via
`src/lib/surface.ts`).

## Done

- **Workspace (workspace.ventriee.in) — CRM + business tools**
  - Pipeline (New → Contacted → Proposal → Won/Lost) with native drag-and-drop.
  - Leads (source, status, value, owner, notes, next follow-up).
  - Contacts and Companies.
  - Deals link to clients; projects link to a client (new nullable `projects.client_id`).
  - Activity timeline (`activities`) with a UI to log and browse notes/calls/emails.
  - Proposals and invoices with line items, status (draft/sent/paid for invoices),
    and a printable view (print CSS isolates the open document; no real payments).
  - Overview now shows pipeline value, won this month, and follow-ups due.
- **Dashboard (dashboard.ventriee.in) — IDE monitor and connect**
  - Devices: each signed-in desktop IDE, online/offline from `last_seen_at`,
    platform, remote-enabled state.
  - Live runs: tasks carrying `run_status`/`run_model`/`run_agent` (from the
    desktop sync, migration 0005), split into Active / Failures.
  - Connect: enqueue remote commands the desktop already speaks
    (`project.status`, `preview.open`, `run.start`, `run.stop`) through the
    existing `commands` bus. RLS (`can_control_device`) is the gate; high-risk
    commands require confirmation. Reuses `commands`/`device_grants` from 0002.
  - Realtime: subscription on `devices`, `commands`, `tasks`, `leads`, `deals`,
    `activities` (publication added in migration 0010).
- **Schema**: `supabase/migrations/0010_crm_business.sql` (unapplied; add
  tables, RLS by role mirroring the existing patterns, and realtime publication).
- **Pure logic + tests** (all green): `src/lib/crm.ts`, `billing.ts`,
  `devices.ts` with `*.test.ts` for pipeline totals, follow-ups due, invoice
  totals, and device online/offline.
- **Design**: dark glassmorphism theme in `src/index.css` (near-black base with
  gradient glows, frosted surfaces with thin light borders and backdrop blur,
  pill buttons, large tight headlines). Keeps the existing class hooks.
  Reduced-motion and keyboard focus (`:focus-visible`) included.

## Checked

- `npm run typecheck` — passes.
- `npx vitest run` — passes.
- `npm run build` — passes.

## Left / desktop needs (write these into the desktop app in another session)

The dashboard shows only what the existing backend stores. These are not yet
reported by the desktop, so they render as `—` or are omitted:

- **App version** on a device — `devices` has `name`/`platform` only. The
  desktop should send a version (e.g. in `registerDevice`/`updateDevice`) and a
  nullable `devices.app_version` column should be added.
- **Current project** per device — not stored. Desktop should report the active
  project id/name and write it to the device row.
- **Cost / spend today** — no cloud spend table exists; the desktop tracks spend
  locally (`src/main/spend.ts`). To show it, the desktop should mirror a daily
  spend row (new table) or we expose it another way.
- **Which device ran a task** — `tasks.run_*` columns carry status/model/agent
  but no device id. Add a `run_device_id` if per-device attribution is wanted.
- **Progress** within a run — not stored; only terminal model/agent fields.
