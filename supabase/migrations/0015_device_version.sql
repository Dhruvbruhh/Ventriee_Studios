-- The desktop reports the app version it runs once per attach, so the web
-- Devices page can show which release each machine is on. RLS on devices
-- already limits writes to the device's own user, so no new policy is added.
alter table public.devices add column if not exists app_version text not null default '' check (char_length(app_version) <= 40);
