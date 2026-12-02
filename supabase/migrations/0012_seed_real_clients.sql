-- Ventriee agency real client sites (seed). Additive + idempotent.
-- Stacks on 0010 (companies) and 0011 (analytics). This seeds the agency's real
-- clients so the dashboard lists them from day one.
--
-- Scoping: companies RLS (0010) shows a row to org members only; listCompanies()
-- (web/src/lib/api.ts) filters by org_id. So seed rows must belong to the agency
-- org. We bind them to whichever org is named "Ventriee" (case-insensitive) and
-- set owner_id to that org's owner (the only valid auth user we can reference).
--
-- If the agency org has a different name (or hasn't been created yet), this
-- inserts nothing; after first sign-in run the fallback at the bottom to attach
-- them to your org.

create unique index if not exists companies_org_domain_key on public.companies (org_id, domain);

insert into public.companies (org_id, owner_id, name, domain, website)
select o.id, o.owner_id, v.name, v.domain, v.website
from (values
  ('Donayan',     'donayan.com',             'https://donayan.com'),
  ('TwoPlus Fit', 'twoplus.fit',             'https://twoplus.fit'),
  ('7Greens',     '7greens.in',              'https://7greens.in'),
  ('Quintelist',  'quintelist.in',           'https://quintelist.in'),
  ('Gym56',       'gym56.cc.cd',             'https://gym56.cc.cd'),
  ('TechSc0ut',   'techsc0ut.vercel.app',    'https://techsc0ut.vercel.app'),
  ('Exyo',        'exyo.cc.cd',              'https://exyo.cc.cd'),
  ('Ventriee',    'ventriee.in',             'https://ventriee.in')  -- internal site: uptime only
) as v(name, domain, website)
cross join lateral (
  select o.id, o.owner_id
  from public.organizations o
  where o.name ilike 'ventriee%'
  order by o.created_at asc
  limit 1
) o
on conflict (org_id, domain) do nothing;

-- Fallback (run once in the SQL editor if the org has another name):
--   update public.companies
--   set org_id = (select id from public.organizations where name = '<YOUR ORG NAME>' limit 1)
--   where org_id is null and domain in (
--     'donayan.com','twoplus.fit','7greens.in','quintelist.in','gym56.cc.cd',
--     'techsc0ut.vercel.app','exyo.cc.cd','ventriee.in'
--   );
