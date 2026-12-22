-- HOÃN NHẮC: mỗi việc (theo ngày) tối đa 1 lần hoãn đang chờ; cron gửi xong thì xoá. Chạy TRƯỚC khi deploy function + web.
begin;
create table if not exists public.planner_snooze (
  user_id   uuid not null references auth.users(id) on delete cascade,
  plan_id   uuid not null,
  plan_date date not null,
  remind_at timestamptz not null,
  primary key (user_id, plan_id, plan_date)
);
alter table public.planner_snooze enable row level security;
drop policy if exists "own_rows" on public.planner_snooze;
create policy "own_rows" on public.planner_snooze for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
notify pgrst, 'reload schema';
commit;
