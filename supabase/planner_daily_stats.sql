-- Tổng số giờ theo ngày, giữ lại sau khi job 14 ngày xoá dữ liệu gốc. Chạy 1 lần trong SQL Editor (chạy lại vẫn an toàn).
create extension if not exists pg_cron;
create table if not exists public.planner_daily_stats (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  color text not null,
  planned_min int not null,
  done_min int not null,
  tasks int not null,
  done_tasks int not null,
  primary key (user_id, day, color)
);
alter table public.planner_daily_stats enable row level security;
drop policy if exists "read_own" on public.planner_daily_stats;
create policy "read_own" on public.planner_daily_stats for select to authenticated using (user_id = (select auth.uid()));

-- Tính lại 13 ngày gần nhất (ngày cũ hơn giữ nguyên, không đụng tới)
create or replace function public.snapshot_planner_stats() returns void language plpgsql set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  delete from public.planner_daily_stats where day >= today - 13;
  insert into public.planner_daily_stats
  select user_id, plan_date, coalesce(color, '#0A84FF'),
         sum(end_min - start_min), coalesce(sum(end_min - start_min) filter (where is_done), 0),
         count(*), count(*) filter (where is_done)
    from public.planner_plans(today - 13, today - 1) -- chỉ bung lịch lặp trong 13 ngày cần tính
   group by 1, 2, 3;
end $$;
revoke execute on function public.snapshot_planner_stats() from public, anon, authenticated;

-- 02:00 giờ VN, trước job dọn dữ liệu (03:00)
select cron.schedule('planner-daily-stats', '0 19 * * *', 'select public.snapshot_planner_stats()');
select public.snapshot_planner_stats();
