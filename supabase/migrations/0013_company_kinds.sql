-- Ventriee real-client groupings (additive). Stacks on 0012's seed.
-- Adds a `kind` flag so the dashboard can separate agency clients from our own
-- private projects (techsc0ut/exyo) and the internal agency site (ventriee.in,
-- uptime only). Idempotent: safe whether or not 0012 has been applied.
--
-- RLS note: no policy changes; `kind` is just a display/grouping flag that
-- selects on the existing companies RLS (org members see org rows).

alter table public.companies add column if not exists kind text not null default 'client'
  check (kind in ('client','private_project','internal'));

-- policyadda.co.in is a client missing from the original 0012 seed.
insert into public.companies (org_id, owner_id, name, domain, website, kind)
select o.id, o.owner_id, v.name, v.domain, v.website, 'client'
from (values
  ('PolicyAdda', 'policyadda.co.in', 'https://policyadda.co.in')
) as v(name, domain, website)
cross join lateral (
  select o.id, o.owner_id
  from public.organizations o
  where o.name ilike 'ventriee%'
  order by o.created_at asc
  limit 1
) o
on conflict (org_id, domain) do update set kind = excluded.kind;

-- Our own private projects: no CRM / invoices, but same visitors + uptime views.
update public.companies set kind = 'private_project'
where domain in ('techsc0ut.vercel.app', 'exyo.cc.cd');

-- The agency site is internal and monitored for uptime only.
update public.companies set kind = 'internal'
where domain = 'ventriee.in';
