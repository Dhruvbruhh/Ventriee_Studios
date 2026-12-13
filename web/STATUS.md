STATUS: COMPLETE

# Ventriee web — three surfaces

One build serves three subdomains; `src/lib/surface.ts` picks what shows.

- `app.ventriee.in` — public product + install page (no sign-in needed to view).
- `workspace.ventriee.in` — the IDE↔web connection for signed-in team members.
- `dashboard.ventriee.in` — agency CLIENTS and their data (owner/admin/project manager).

## Done

- **App surface (public, `src/pages/Landing.tsx`).**
  - Describes the product as it is now: say what you want in chat (any kind of
    project, not only client sites), Groq
    plans it and creates the agents, free engines build it, and it goes online in
    the user's own Vercel, Supabase or Convex account.
  - Names the built-in Frontend, Security and SEO agents, and the three setup
    steps (own Groq key, a coding tool such as OpenCode, own hosting).
  - Says users bring their own keys and accounts, and that the app is open
    source under MIT.
  - Install section fetches the GitHub releases API at runtime (latest version +
    installer links) and falls back to the releases page.
- **Search and sharing.**
  - `index.html` carries the title, description, canonical `https://app.ventriee.in/`,
    Open Graph and Twitter tags, and `SoftwareApplication` JSON-LD.
  - `public/robots.txt` allows the public site and points at the sitemap;
    `public/sitemap.xml` lists the landing page.
  - The dashboard and workspace get `robots: noindex, nofollow` from an inline
    head script before the app renders, on the subdomain or with `?surface=`.
- **Workspace / dashboard pages.**
  - Overview, Clients, Projects, Task board, Runs, Devices, Team, Workload,
    Billing, Contacts, CRM and My work each have loading, empty and error states
    with retry (Team gained its missing empty state; workspace loading errors
    gained a retry).
  - Task board cards, My work rows and client rows are keyboard operable.
- **Optional device fields (server migration not applied from here).**
  - `Device.current_project` and `Task.run_device_id` are optional wire fields.
    Devices shows the current project (a dash when absent); Runs shows the device
    that ran a task (a dash when absent).
  - Neither field is named in a `select`; every query still uses `select('*')`,
    so the pages work before the database has the columns.
- **Accessibility.**
  - Dialogs (task, connect, create forms, print, command palette) trap Tab,
    close on Escape and return focus to the opener.
  - Form fields are named by wrapping labels; icon-only buttons have labels.
  - Accent text on soft backgrounds uses the lighter accent for 4.5:1 contrast;
    faint text and landing notes were darkened/lightened to pass.
  - Reduced motion is still respected in the base styles and the stage.
- **Organizations.** Someone with no organization gets a "Create your organization"
  card; owners also get "New organization" next to the workspace switcher. Invited
  employees see neither. The last used workspace opens again after a reload.
- **Phones.** This site is the phone version of Ventriee; there is no separate app.
  New tasks can be assigned while creating them, the board stacks into one column,
  and Devices and Live runs show one block per row.
- **Live updates.** Task board and Live runs refresh when tasks change and when the
  page comes back to the front. A refresh never closes an open dialog.
- **Small screens.** At 375 px the sidebar becomes a horizontal top nav that
  scrolls on its own, toolbars wrap, grids stack and wide tables scroll inside
  their card, so the page itself does not scroll sideways.
- **Size.** The workspace/dashboard (`Shell`) and sign-in are lazy chunks, so the
  public landing page does not download them. Last build: initial landing chunks
  `index` 295.50 kB (gzip 100.68) + `surface` 247.05 kB (gzip 64.95); `Shell`
  78.03 kB (gzip 19.46) and `SignIn` 17.78 kB (gzip 7.00) load on demand.
- **Schema** (0001 to 0016 are live; 0017 is not applied yet):
  - `0011_site_analytics.sql` adds `site_events` and `uptime_checks` with RLS by
    role.
  - `0012_seed_real_clients.sql` seeds the 8 agency sites.
  - `0013_company_kinds.sql` adds `companies.kind` and the client/private/internal
    split.
  - The desktop adds `0017_device_activity.sql` for `current_project` and
    `run_device_id`; the web does not depend on it.
- **Client-site monitoring** (deploy steps in `docs/cloud-setup.md`):
  - `web/public/track.js`: one-line snippet, copied from the client's page. No
    cookies, IPs or query strings.
  - `supabase/functions/track-visit` and `check-uptime`; rows older than 90 days
    are deleted nightly by migration `0016_site_monitoring.sql`.
- **Pure logic + tests**: `src/lib/site.ts`, `billing.ts`, `crm.ts`, `surface.ts`,
  `devices.ts` (now including the optional-field fallbacks), `invite.ts` and demo
  gating.

## Checked

- `npm run build` — passes.
- `npx vitest run` — passes (30 tests, 8 files).
- Every page opened in demo mode at 375 px: no sideways page scroll.
- Create an organization, create and assign a task, and the dialog focus order were
  run in a browser against a fake local server, not the live one.

## Left / requires the desktop, a deploy, or a signed-in project

- **Signed-in data views** need a configured Supabase project and an account, or
  the dev-only demo data; only the types and rendering paths were exercised by
  the tests here.
- **Tracking snippet** still has to be pasted into each client site.
- **Current project and run device** need migration 0017 applied and the desktop
  reporting both fields; the web shows a dash until then.
- **Cost / spend today** — no cloud-spend table; desktop tracks spend locally.
- **Progress** within a run — not stored; only terminal model/agent fields.
