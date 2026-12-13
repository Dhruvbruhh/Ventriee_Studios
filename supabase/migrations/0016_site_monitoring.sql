-- Client-site monitoring: the database calls the check-uptime Edge Function every
-- hour, and visits and checks older than 90 days are deleted every night (the
-- dashboard shows 30). Uses the same two Vault secrets as 0014_task_push.sql.
-- Hourly on purpose: 30 days is 720 rows, under the API's 1000-row page.

create or replace function public.run_uptime_checks()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  base text;
  key  text;
begin
  select decrypted_secret into base from vault.decrypted_secrets where name = 'project_url' limit 1;
  select decrypted_secret into key  from vault.decrypted_secrets where name = 'service_role_key' limit 1;
  if base is null or key is null then return; end if;
  perform net.http_post(
    url     := rtrim(base, '/') || '/functions/v1/check-uptime',
    body    := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || key),
    timeout_milliseconds := 30000
  );
end $$;

create or replace function public.prune_site_monitoring()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.site_events   where created_at < now() - interval '90 days';
  delete from public.uptime_checks where checked_at < now() - interval '90 days';
$$;

-- Only the scheduler may run these.
revoke all on function public.run_uptime_checks() from public, anon, authenticated;
revoke all on function public.prune_site_monitoring() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('ventriee-uptime', '7 * * * *', 'select public.run_uptime_checks()');
  perform cron.schedule('ventriee-prune',  '23 3 * * *', 'select public.prune_site_monitoring()');
exception when others then
  raise notice 'pg_cron unavailable, site monitoring not scheduled: %', sqlerrm;
end $$;
