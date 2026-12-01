-- Ventriee client-site analytics: privacy-friendly visitor events + uptime checks.
-- Stacks on 0010_crm_business.sql (companies table, RLS helpers). Additive only.
--
-- Two sources feed this:
--   * site_events      — one row per page view, sent by a tiny tracking snippet the
--                        client embeds on a client's website (web/public/track.js →
--                        Edge Function supabase/functions/track-visit). We store NO
--                        raw IPs; country/device are derived client-side from the
--                        user-agent/accept-language and sent as fields. The snippet
--                        is not deployed here — setup is documented in web/STATUS.md.
--   * uptime_checks    — one row per periodic health check written by a check worker
--                        (Edge Function stub supabase/functions/check-uptime). A
--                        row is `ok` when the site responded; response_ms is the
--                        latency. Incidents are derived from consecutive failures.
--
-- Access model mirrors companies (see 0010): org members may read; managers write.
-- The ingest functions use the service role (not the anon key), so no public insert
-- policy exists on these tables.

create table if not exists public.site_events (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid references public.organizations (id) on delete cascade,
  company_id  uuid references public.companies (id) on delete cascade,
  path        text not null default '',          -- e.g. "/pricing"
  ref_domain  text not null default '',          -- referrer host, or '' for direct
  country     text not null default '',          -- ISO code derived client-side
  device_type text not null default '',          -- desktop | mobile | tablet
  created_at  timestamptz not null default now()
);
create index if not exists site_events_company_at_idx on public.site_events (company_id, created_at desc);
create index if not exists site_events_org_idx on public.site_events (org_id);

create table if not exists public.uptime_checks (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid references public.organizations (id) on delete cascade,
  company_id uuid references public.companies (id) on delete cascade,
  ok         boolean not null,
  response_ms integer not null default 0 check (response_ms >= 0),
  checked_at timestamptz not null default now()
);
create index if not exists uptime_checks_company_at_idx on public.uptime_checks (company_id, checked_at desc);
create index if not exists uptime_checks_org_idx on public.uptime_checks (org_id);

-- --- RLS (mirrors companies; see 0010) --------------------------------------
alter table public.site_events enable row level security;
alter table public.uptime_checks enable row level security;

create policy site_events_select on public.site_events for select
  using ((org_id is null and false) or (org_id is not null and public.is_org_member(org_id)));
create policy site_events_write on public.site_events for all
  using ((org_id is not null and public.has_org_role(org_id, array['owner','admin','project_manager'])))
  with check ((org_id is null or public.is_org_member(org_id)));

create policy uptime_checks_select on public.uptime_checks for select
  using ((org_id is null and false) or (org_id is not null and public.is_org_member(org_id)));
create policy uptime_checks_write on public.uptime_checks for all
  using ((org_id is not null and public.has_org_role(org_id, array['owner','admin','project_manager'])))
  with check ((org_id is null or public.is_org_member(org_id)));

-- Realtime: live-update the client detail chart while checks/visits arrive.
alter publication supabase_realtime add table public.site_events, public.uptime_checks;
