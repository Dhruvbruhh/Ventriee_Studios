-- Push notifications for task events. Until now the notify Edge Function had
-- no caller: it is service-key only (see supabase/functions/notify), so the
-- database itself sends the push.
--
--   * A task assigned to someone  -> push to the assignee.
--   * A task moved to in_review   -> push to its creator ("needs your approval").
--   * A task moved to completed   -> push to its creator.
-- The person who made the change is never pushed about their own action.
--
-- Delivery is fire-and-forget through pg_net, reading two Vault secrets the
-- owner sets once (docs/cloud-setup.md):
--   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
--   select vault.create_secret('<service role key>',      'service_role_key');
-- Missing secrets, a missing pg_net, or any error skips the push; a task write
-- never fails because of a notification.

do $$ begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net unavailable, task pushes disabled: %', sqlerrm;
end $$;

create or replace function public.push_notify(recipient uuid, title text, body text, data jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  base text;
  key  text;
begin
  if recipient is null or recipient = (select auth.uid()) then return; end if;
  -- Nobody to reach: skip the HTTP call entirely.
  if not exists (select 1 from public.push_tokens where user_id = recipient) then return; end if;
  select decrypted_secret into base from vault.decrypted_secrets where name = 'project_url' limit 1;
  select decrypted_secret into key  from vault.decrypted_secrets where name = 'service_role_key' limit 1;
  if base is null or key is null then return; end if;
  perform net.http_post(
    url     := rtrim(base, '/') || '/functions/v1/notify',
    body    := jsonb_build_object('userId', recipient, 'title', left(title, 120), 'body', left(body, 300), 'data', data),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || key)
  );
exception when others then
  raise notice 'push_notify skipped: %', sqlerrm;
end $$;

-- Only the triggers below may send pushes; clients must not be able to push
-- arbitrary text to other users.
revoke all on function public.push_notify(uuid, text, text, jsonb) from public, anon, authenticated;

create or replace function public.task_assigned_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare t text;
begin
  select title into t from public.tasks where id = new.task_id;
  perform public.push_notify(new.user_id, 'New task assigned', coalesce(t, 'A task'),
    jsonb_build_object('taskId', new.task_id));
  return new;
end $$;

create or replace function public.task_status_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'in_review' then
    perform public.push_notify(new.created_by, 'Task needs your approval', new.title,
      jsonb_build_object('taskId', new.id, 'status', new.status));
  elsif new.status = 'completed' then
    perform public.push_notify(new.created_by, 'Task completed', new.title,
      jsonb_build_object('taskId', new.id, 'status', new.status));
  end if;
  return new;
end $$;

revoke all on function public.task_assigned_push() from public, anon, authenticated;
revoke all on function public.task_status_push() from public, anon, authenticated;

drop trigger if exists task_assigned_push on public.task_assignments;
create trigger task_assigned_push after insert on public.task_assignments
  for each row execute function public.task_assigned_push();

drop trigger if exists task_status_push on public.tasks;
create trigger task_status_push after update of status on public.tasks
  for each row when (old.status is distinct from new.status)
  execute function public.task_status_push();
