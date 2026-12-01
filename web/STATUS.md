STATUS: IN PROGRESS

# Ventriee web — three surfaces

One build serves three subdomains; `src/lib/surface.ts` picks what shows.

- `app.ventriee.in` — public product + install page (no sign-in needed to view).
- `workspace.ventriee.in` — the IDE↔web connection for signed-in team members.
- `dashboard.ventriee.in` — agency CLIENTS and their data (owner/admin/project manager).

## Done

- **App surface (public, `src/pages/Landing.tsx`).**
  - Replaces the old employee portal on `app.ventriee.in`; anonymous visitors get the
    landing page instead of the sign-in screen (`App.tsx` branches on `surface`).
  - What Ventriee is (local-first AI IDE), features, "how it works", system
    requirements, FAQ, and a pure-HTML/CSS editor mockup (no fake screenshots).
  - Install section fetches the GitHub releases API at runtime (latest version +
    setup.exe link) and falls back to the releases page; macOS/Linux "coming soon".
  - SEO: `document.title`, meta description, OG tags.
  - "My work" stays reachable in the workspace (employee nav).
- **Workspace surface — IDE monitor.** Kept overview / projects / task board / team /
  workload / my work. Moved here from the old dashboard mapping:
  - **Devices** (`pages/Devices.tsx`): each signed-in desktop IDE, online/offline
    from `last_seen_at`, platform, remote-enabled, last seen, Connect modal.
  - **Live runs** (`pages/Runs.tsx`): tasks carrying `run_status` split into Active /
    Failures.
  - **Connect**: enqueues only what the desktop already speaks (`project.status`,
    `preview.open`, `run.start`, `run.stop`) through the existing `commands` bus
    (migration 0002). High-risk commands require confirmation. Realtime on
    `devices`/`commands`/`tasks`.
  - IDE devices are shown to owner/admin only (matches devices RLS in 0001).
- **Dashboard surface — agency clients + CRM.** Now hosts the client business tools
  (moved from the old workspace mapping):
  - **Overview** (`pages/Overview.tsx`): active clients, sites up/down now, visitors
    this week, pipeline value, won this month, invoices due, follow-ups due.
  - **Clients** (`pages/Clients.tsx`): client list + detail (contacts, projects,
    website). Per-client **Visitors** (traffic over time, top pages, referrers,
    countries, devices) and **Uptime** (percent, defaults response, incidents with
    ongoing detection). Real empty states; demo data only behind `?demo=1`.
  - **CRM** (`pages/crm.tsx`): pipeline with drag-and-drop, leads, activity timeline.
  - **Contacts & Companies** (`pages/Contacts.tsx`), **Billing** (`pages/Billing.tsx`):
    proposals/invoices with line items, status, printable view.
- **Schema**: `supabase/migrations/0011_site_analytics.sql` (unapplied) adds
  `site_events` and `uptime_checks` with RLS by role mirroring 0001/0010, plus
  realtime publication.
- **Real client seed**: `supabase/migrations/0012_seed_real_clients.sql`
  (unapplied) seeds the 8 agency sites — donayan.com, twoplus.fit, 7greens.in,
  quintelist.in, gym56.cc.cd, techsc0ut.vercel.app, exyo.cc.cd, and ventriee.in
  (internal, uptime only). Seeded into the org named "Ventriee" (using its owner
  for the `owner_id` FK); a fallback UPDATE in the file attaches them to a
  differently-named org. Same for "Not checked yet" and per-site copyable
  tracking snippet in the empty states.
- **Site grouping** (`supabase/migrations/0013_company_kinds.sql`, unapplied):
  adds `companies.kind` (`client` | `private_project` | `internal`), seeds the
  missing policyadda.co.in client, and marks techsc0ut/exyo as **private projects**
  (shown in a separate "Private projects" group on Clients — no CRM/invoices, same
  visitors/uptime views) and ventriee.in as internal (uptime only). Dashboard
  Overview and Billing's client selector count/show clients only.
- **Tracking snippet + workers (stubs, not deployed):**
  - `web/public/track.js` — privacy-friendly snippet clients embed (no IPs stored;
    country/device derived client-side).
  - `supabase/functions/track-visit/index.ts` — Edge Function that writes events.
  - `supabase/functions/check-uptime/index.ts` — periodic checker that pings client
    sites and writes `uptime_checks`.
- **Pure logic + tests** (all green): `src/lib/site.ts` with `deriveVisitors`,
  `uptimePercent`, `deriveUptime`, and `site.test.ts`. Existing surface routing,
  pipeline totals, invoice totals, and device online/offline tests still pass.
- **Keyboard-first navigation**: Cmd/Ctrl+K command palette in `Shell.tsx`
  (navigate any workspace/dashboard view by name; arrow keys + Enter + Esc;
  click-outside to close). Added `useCommandPalette` hook + palette styles in
  `index.css`. No new dependencies.

## Checked

- **Round Dec 2026 (re-verify):** `npm run typecheck` + `npm run build` pass;
  `npx vitest run` passes (22 tests, 6 files). Live dev-server check via Playwright
  (headless Chromium): `?surface=app` renders the full landing — hero, 6 features,
  4 steps, HTML/CSS IDE mockup, system-requirements table, 5 FAQs, and the Install
  section live-fetches the GitHub releases API (v0.3.8 + setup.exe link), with no
  console/page errors. `?surface=workspace` and `?surface=dashboard` route to the
  sign-in gate (email + password + button). Screenshots captured to
  `C:\Users\Vidhan\AppData\Local\Temp\opencode\shots\`; pixel-level review deferred
  because this session's model cannot read images — structure verified via DOM
  instead.
- `npm run typecheck` — passes.
- `npx vitest run` — passes (22 tests, 6 files).
- `npm run build` — passes.
- **Surface check (headless Chromium via Playwright)** — `?surface=app` renders the
  full landing (features, FAQ, mockup, and the Install section live-fetches the
  GitHub releases API: v0.3.8 + setup.exe link); `?surface=workspace` and
  `?surface=dashboard` route to sign-in. No console errors on any surface.
- **Command palette** — typechecks and builds; runtime keyboard behavior verified
  by code review (local env has placeholder Supabase creds, so the authenticated
  Shell screens can't be reached without a real signed-in session).

## Left / requires the desktop, a deploy, or a signed-in project

The dashboard/workspace show only what the backend stores. These are not yet
reported by the desktop or are not deployable from this repo:

- **Signed-in data views** — the workspace/dashboard data screens need a configured
  Supabase project and a signed-in account; verified here only to the sign-in gate
  (routing + no crash). Desktop data views verified against the real command contract.
- **Tracking + uptime deployment** — the snippet and both Edge Functions are stubs;
  they need env vars (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) and deployment
  (`supabase functions deploy track-visit check-uptime`), a cron for the checker,
  and the snippet installed on client sites. Do not deploy secrets via VITE_.
- **App version** on a device — `devices` has `name`/`platform` only; desktop should
  send a version (nullable `devices.app_version` column to be added).
- **Current project** per device — not stored; desktop should report it.
- **Cost / spend today** — no cloud-spend table; desktop tracks spend locally.
- **Which device ran a task** — tasks `run_*` carry status/model/agent but no device
  id; add `run_device_id` for per-device attribution.
- **Progress** within a run — not stored; only terminal model/agent fields.
- **macOS / Linux installers** — coming soon by design (landing states this).

