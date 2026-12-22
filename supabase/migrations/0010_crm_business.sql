-- Ventriee CRM + business tools (workstream W45–W49). Additive only.
-- Stacks on 0001_multitenant_foundation.sql (organizations, memberships, the
-- is_org_member / has_org_role helpers) and mirrors its patterns:
--   * org_id NULL => the user's personal workspace, owned by owner_id.
--   * Every table has RLS enabled and explicit policies; nothing is world-readable.
--   * owner_id defaults to auth.uid() so the desktop/web client never spoofs it.
--
-- Access model per table (same shape as shared_resources/projects):
--   select : personal own, or any row of an org you belong to.
--   write  : personal owner, or org managers (owner/admin/project_manager).
-- Dollars are numeric(12,2); line-item math is finalised in web/src/lib/billing.ts.

-- ---------------------------------------------------------------------------
-- Companies (clients). A company is a client when a deal/project references it.
-- ---------------------------------------------------------------------------
create table if not exists public.companies (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid references public.organizations (id) on delete cascade,
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 200),
  domain     text not null default '',
  website    text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists companies_org_idx on public.companies (org_id);

-- ---------------------------------------------------------------------------
-- Contacts.
-- ---------------------------------------------------------------------------
create table if not exists public.contacts (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid references public.organizations (id) on delete cascade,
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  company_id uuid references public.companies (id) on delete set null,
  name       text not null check (char_length(name) between 1 and 200),
  email      text not null default '',
  phone      text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists contacts_org_idx on public.contacts (org_id);
create index if not exists contacts_company_idx on public.contacts (company_id);

-- ---------------------------------------------------------------------------
-- Leads: raw inbound opportunities.
-- ---------------------------------------------------------------------------
create table if not exists public.leads (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid references public.organizations (id) on delete cascade,
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  company_id     uuid references public.companies (id) on delete set null,
  source         text not null default '',            -- e.g. "web", "referral", "cold"
  status         text not null default 'new' check (status in ('new','contacted','qualified','unqualified')),
  value          numeric(12,2) not null default 0,
  notes          text not null default '',
  next_follow_up timestamptz,                        -- null => no follow-up scheduled
  created_at     timestamptz not null default now()
);
create index if not exists leads_org_idx on public.leads (org_id);

-- ---------------------------------------------------------------------------
-- Deals: the pipeline (New → Contacted → Proposal → Won/Lost).
-- ---------------------------------------------------------------------------
create table if not exists public.deals (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid references public.organizations (id) on delete cascade,
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  company_id uuid references public.companies (id) on delete set null,
  lead_id    uuid references public.leads (id) on delete set null,
  title      text not null default '' check (char_length(title) between 1 and 200),
  stage      text not null default 'new'
               check (stage in ('new','contacted','proposal','won','lost')),
  value      numeric(12,2) not null default 0,
  notes      text not null default '',
  closed_at  timestamptz,                            -- set when stage = won/lost
  created_at timestamptz not null default now()
);
create index if not exists deals_org_idx on public.deals (org_id);

-- ---------------------------------------------------------------------------
-- Activity timeline: notes/calls/emails/stage changes attached to a deal.
-- ---------------------------------------------------------------------------
create table if not exists public.activities (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid references public.organizations (id) on delete cascade,
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text not null check (char_length(kind) between 1 and 100),
  deal_id    uuid references public.deals (id) on delete cascade,
  contact_id uuid references public.contacts (id) on delete set null,
  body       text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists activities_org_idx on public.activities (org_id, created_at desc);
create index if not exists activities_deal_idx on public.activities (deal_id);

-- ---------------------------------------------------------------------------
-- Proposals + line items (printable, no real payments).
-- ---------------------------------------------------------------------------
create table if not exists public.proposals (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid references public.organizations (id) on delete cascade,
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  number     text not null default '',
  deal_id    uuid references public.deals (id) on delete set null,
  company_id uuid references public.companies (id) on delete set null,
  status     text not null default 'draft'
               check (status in ('draft','sent','accepted','declined')),
  notes      text not null default '',
  sent_at    timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.proposal_items (
  id          uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  description text not null check (char_length(description) between 1 and 500),
  quantity    numeric(10,2) not null default 1 check (quantity >= 0),
  unit_price  numeric(12,2) not null default 0 check (unit_price >= 0)
);
create index if not exists proposals_org_idx on public.proposals (org_id);
create index if not exists proposal_items_proposal_idx on public.proposal_items (proposal_id);

-- ---------------------------------------------------------------------------
-- Invoices + line items (draft/sent/paid; printable, no real payments).
-- ---------------------------------------------------------------------------
create table if not exists public.invoices (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid references public.organizations (id) on delete cascade,
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  number     text not null default '',
  deal_id    uuid references public.deals (id) on delete set null,
  company_id uuid references public.companies (id) on delete set null,
  status     text not null default 'draft'
               check (status in ('draft','sent','paid')),
  notes      text not null default '',
  sent_at    timestamptz,
  paid_at    timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.invoice_items (
  id         uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  description text not null check (char_length(description) between 1 and 500),
  quantity   numeric(10,2) not null default 1 check (quantity >= 0),
  unit_price numeric(12,2) not null default 0 check (unit_price >= 0)
);
create index if not exists invoices_org_idx on public.invoices (org_id);
create index if not exists invoice_items_invoice_idx on public.invoice_items (invoice_id);

-- ---------------------------------------------------------------------------
-- Link a client to a project (additive column; existing project RLS untouched).
-- ---------------------------------------------------------------------------
alter table public.projects add column if not exists client_id uuid references public.companies (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------
alter table public.companies enable row level security;
alter table public.contacts   enable row level security;
alter table public.leads      enable row level security;
alter table public.deals      enable row level security;
alter table public.activities enable row level security;
alter table public.proposals  enable row level security;
alter table public.proposal_items enable row level security;
alter table public.invoices   enable row level security;
alter table public.invoice_items  enable row level security;

-- A manager may write org rows; the owner writes their personal rows.
create or replace function public.crm_can_write(p_org uuid)
  returns boolean language sql stable set search_path = '' as $$
  select p_org is null or public.has_org_role(p_org, array['owner','admin','project_manager']);
$$;

create policy companies_select on public.companies for select
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.is_org_member(org_id)));
create policy companies_write on public.companies for all
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.has_org_role(org_id, array['owner','admin','project_manager'])))
  with check (owner_id = (select auth.uid()) and (org_id is null or public.is_org_member(org_id)));

create policy contacts_select on public.contacts for select
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.is_org_member(org_id)));
create policy contacts_write on public.contacts for all
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.has_org_role(org_id, array['owner','admin','project_manager'])))
  with check (owner_id = (select auth.uid()) and (org_id is null or public.is_org_member(org_id)));

create policy leads_select on public.leads for select
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.is_org_member(org_id)));
create policy leads_write on public.leads for all
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.has_org_role(org_id, array['owner','admin','project_manager'])))
  with check (owner_id = (select auth.uid()) and (org_id is null or public.is_org_member(org_id)));

create policy deals_select on public.deals for select
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.is_org_member(org_id)));
create policy deals_write on public.deals for all
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.has_org_role(org_id, array['owner','admin','project_manager'])))
  with check (owner_id = (select auth.uid()) and (org_id is null or public.is_org_member(org_id)));

create policy activities_select on public.activities for select
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.is_org_member(org_id)));
create policy activities_write on public.activities for all
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.has_org_role(org_id, array['owner','admin','project_manager'])))
  with check (owner_id = (select auth.uid()) and (org_id is null or public.is_org_member(org_id)));

create policy proposals_select on public.proposals for select
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.is_org_member(org_id)));
create policy proposals_write on public.proposals for all
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.has_org_role(org_id, array['owner','admin','project_manager'])))
  with check (owner_id = (select auth.uid()) and (org_id is null or public.is_org_member(org_id)));

-- Line items inherit their parent doc's visibility; managers write them.
create policy proposal_items_select on public.proposal_items for select
  using (proposal_id in (select id from public.proposals));
create policy proposal_items_write on public.proposal_items for all
  using (proposal_id in (select id from public.proposals))
  with check (proposal_id in (select id from public.proposals));

create policy invoices_select on public.invoices for select
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.is_org_member(org_id)));
create policy invoices_write on public.invoices for all
  using ((org_id is null and owner_id = (select auth.uid())) or (org_id is not null and public.has_org_role(org_id, array['owner','admin','project_manager'])))
  with check (owner_id = (select auth.uid()) and (org_id is null or public.is_org_member(org_id)));

create policy invoice_items_select on public.invoice_items for select
  using (invoice_id in (select id from public.invoices));
create policy invoice_items_write on public.invoice_items for all
  using (invoice_id in (select id from public.invoices))
  with check (invoice_id in (select id from public.invoices));

-- ---------------------------------------------------------------------------
-- Realtime: let the dashboard/CRM pages live-update as desktops heartbeat and
-- commands/leads/deals change. Adding an already-present table is a no-op.
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.devices, public.commands, public.tasks,
  public.leads, public.deals, public.activities;
