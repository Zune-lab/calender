-- Giảm tải: planner_plans() không còn bung việc lặp mãi tới +730 ngày khi gọi không kèm p_to
-- (mặc định chỉ +60 ngày). Gọi kèm khoảng ngày (cách app đang dùng) thì kết quả y như cũ.
-- Đã áp dụng lên database; chạy lại vẫn an toàn.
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
         false, s.priority, null::integer, false, false, s.id, s.repeat_rule, s.note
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
