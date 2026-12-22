-- The desktop reports which project it is currently working on, and which
-- device's run produced a task, so the web dashboard and mobile app can show
-- where work is happening. Only the project's name is sent, never a path.
--
-- RLS on devices already limits writes to the device's own user, and tasks
-- carry their own ownership rules, so no new policy is added here.
alter table public.devices add column if not exists current_project text not null default '' check (char_length(current_project) <= 120);

alter table public.tasks add column if not exists run_device_id uuid references public.devices(id) on delete set null;
