-- NHIỀU MỐC NHẮC: các mốc THÊM ngoài mốc chính. ref_id = series_id (cả chuỗi) hoặc id việc đơn.
begin;
create table if not exists public.planner_extra_remind (
  user_id uuid not null references auth.users(id) on delete cascade,
  ref_id  uuid not null,
  mins    integer[] not null,
  primary key (user_id, ref_id)
);
alter table public.planner_extra_remind enable row level security;
drop policy if exists "own_rows" on public.planner_extra_remind;
create policy "own_rows" on public.planner_extra_remind for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create or replace function public.plan_series_edit_following(p_series uuid, p_after date, p_title text, p_color text,
                                                             p_start integer, p_end integer, p_priority text,
                                                             p_lead integer default -1) returns void
language plpgsql set search_path = '' as $$
declare s public.plan_series; nid uuid := gen_random_uuid(); f date := p_after + 1;
begin
  select * into s from public.plan_series where id = p_series;
  if not found then return; end if;
  if s.end_date is not null and s.end_date < f then return; end if;
  if p_lead = -1 then p_lead := s.notify_lead_min; end if;
  insert into public.plan_series (id, user_id, title, start_min, end_min, color, priority, notify_lead_min, start_date, end_date, repeat_rule, skip_dates)
  values (nid, s.user_id, p_title, p_start, p_end, p_color, p_priority, p_lead, f, s.end_date, s.repeat_rule,
          array(select d from unnest(s.skip_dates) as d where d >= f));
  insert into public.planner_extra_remind (user_id, ref_id, mins)
  select user_id, nid, mins from public.planner_extra_remind where ref_id = p_series;
  update public.plan_series set end_date = p_after, skip_dates = array(select d from unnest(skip_dates) as d where d <= p_after)
   where id = p_series;
  update public.daily_plans set series_id = nid, title = p_title, color = p_color, start_min = p_start, end_min = p_end, priority = p_priority, notify_lead_min = p_lead
   where series_id = p_series and plan_date >= f;
end $$;
notify pgrst, 'reload schema';
commit;
