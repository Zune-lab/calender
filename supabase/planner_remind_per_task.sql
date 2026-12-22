-- NHẮC RIÊNG TỪNG VIỆC: notify_lead_min (NULL = theo cài đặt chung, 0 = chỉ báo đúng giờ, N = nhắc trước N phút).
-- daily_plans đã có cột này; thêm cho chuỗi lặp. Chạy TRƯỚC khi deploy web + function mới. Web cũ vẫn chạy bình thường.
begin;

alter table public.plan_series add column if not exists notify_lead_min integer check (notify_lead_min >= 0);

create or replace view planner.daily_plans_expanded with (security_invoker = true) as
select p.id, p.user_id, p.plan_date, p.title, p.start_min, p.end_min, p.color, p.created_at,
       p.push_notified, p.priority, p.notify_lead_min, p.is_done, p.push_alarm_notified,
       p.series_id, null::text as repeat_rule, null::text as repeat_note
  from public.daily_plans p
union all
select md5(s.id::text || g.d::date::text)::uuid, s.user_id, g.d::date, s.title, s.start_min, s.end_min, s.color, s.created_at,
       false, s.priority, s.notify_lead_min, false, false,
       s.id, s.repeat_rule, s.note
  from public.plan_series s
 cross join lateral generate_series(
         greatest(s.start_date, (now() at time zone 'Asia/Ho_Chi_Minh')::date - 14)::timestamp,
         least(coalesce(s.end_date, date '9999-12-31'), (now() at time zone 'Asia/Ho_Chi_Minh')::date + 730)::timestamp,
         interval '1 day') as g(d)
 where (s.repeat_rule = 'daily' or extract(isodow from g.d)::int = any (string_to_array(substr(s.repeat_rule, 8), ',')::int[]))
   and not (g.d::date = any (s.skip_dates))
   and not exists (select 1 from public.daily_plans x where x.series_id = s.id and x.plan_date = g.d::date);

create or replace function public.planner_plans(p_from date default null, p_to date default null)
 returns setof planner.daily_plans_expanded
 language sql
 stable
 set search_path to ''
as $function$
  select p.id, p.user_id, p.plan_date, p.title, p.start_min, p.end_min, p.color, p.created_at,
         p.push_notified, p.priority, p.notify_lead_min, p.is_done, p.push_alarm_notified, p.series_id,
         null::text, null::text
    from public.daily_plans p
   where (p_from is null or p.plan_date >= p_from) and (p_to is null or p.plan_date <= p_to)
  union all
  select md5(s.id::text || g.d::date::text)::uuid, s.user_id, g.d::date, s.title, s.start_min, s.end_min, s.color, s.created_at,
         false, s.priority, s.notify_lead_min, false, false, s.id, s.repeat_rule, s.note
    from public.plan_series s
    cross join lateral generate_series(
         greatest(s.start_date, coalesce(p_from, date '-infinity'), (now() at time zone 'Asia/Ho_Chi_Minh')::date - 14)::timestamp,
         least(coalesce(s.end_date, date '9999-12-31'),
               coalesce(p_to, (now() at time zone 'Asia/Ho_Chi_Minh')::date + 60),
               (now() at time zone 'Asia/Ho_Chi_Minh')::date + 730)::timestamp,
         interval '1 day') g(d)
   where (s.repeat_rule = 'daily' or extract(isodow from g.d)::integer = any (string_to_array(substr(s.repeat_rule, 8), ',')::integer[]))
     and not (g.d::date = any (s.skip_dates))
     and not exists (select 1 from public.daily_plans x where x.series_id = s.id and x.plan_date = g.d::date)
$function$;
create or replace function public.planner_plan_update(p_id uuid, p_patch jsonb) returns void
language plpgsql set search_path to '' as $$
begin
  update planner.daily_plans_expanded set
    title     = case when jsonb_exists(p_patch, 'title')     then p_patch->>'title'              else title end,
    color     = case when jsonb_exists(p_patch, 'color')     then p_patch->>'color'              else color end,
    priority  = case when jsonb_exists(p_patch, 'priority')  then p_patch->>'priority'           else priority end,
    start_min = case when jsonb_exists(p_patch, 'start_min') then (p_patch->>'start_min')::integer else start_min end,
    end_min   = case when jsonb_exists(p_patch, 'end_min')   then (p_patch->>'end_min')::integer   else end_min end,
    plan_date = case when jsonb_exists(p_patch, 'plan_date') then (p_patch->>'plan_date')::date    else plan_date end,
    is_done   = case when jsonb_exists(p_patch, 'is_done')   then (p_patch->>'is_done')::boolean   else is_done end,
    notify_lead_min = case when jsonb_exists(p_patch, 'notify_lead_min') then (p_patch->>'notify_lead_min')::integer else notify_lead_min end
   where id = p_id and user_id = (select auth.uid());
end $$;

-- Đổi giờ/ngày -> báo lại cả 2 mốc; đổi riêng số phút nhắc -> chỉ cho nhắc trước lại
create or replace function public.reset_plan_push_flags() returns trigger language plpgsql set search_path to '' as $$
begin
  if new.start_min is distinct from old.start_min or new.plan_date is distinct from old.plan_date then
    new.push_notified := false;
    new.push_alarm_notified := false;
  elsif new.notify_lead_min is distinct from old.notify_lead_min then
    new.push_notified := false;
  end if;
  return new;
end $$;

-- p_lead = -1: web cũ không gửi -> giữ nguyên số đang có
drop function if exists public.plan_series_edit_following(uuid, date, text, text, integer, integer, text);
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
  update public.plan_series set end_date = p_after, skip_dates = array(select d from unnest(skip_dates) as d where d <= p_after)
   where id = p_series;
  update public.daily_plans set series_id = nid, title = p_title, color = p_color, start_min = p_start, end_min = p_end, priority = p_priority, notify_lead_min = p_lead
   where series_id = p_series and plan_date >= f;
end $$;

revoke execute on function public.plan_series_edit_following(uuid, date, text, text, integer, integer, text, integer) from public, anon;
grant execute on function public.plan_series_edit_following(uuid, date, text, text, integer, integer, text, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
