-- Gọn schema Kế Hoạch Ngày (đã áp lên project qua 3 migration cùng tên). Chạy lại an toàn trên DB cũ cần dọn tương tự.

-- 1) planner_drop_legacy_plan_columns: repeat_rule / repeat_note của daily_plans không còn dùng (luật lặp nằm ở plan_series).
--    View vẫn giữ 2 cột này cho các dòng bung từ chuỗi; dòng thật trả NULL.
create or replace view planner.daily_plans_expanded with (security_invoker = true) as
 select p.id, p.user_id, p.plan_date, p.title, p.start_min, p.end_min, p.color, p.created_at,
        p.push_notified, p.priority, p.notify_lead_min, p.is_done, p.push_alarm_notified, p.series_id,
        null::text as repeat_rule, null::text as repeat_note
   from public.daily_plans p
 union all
 select md5(s.id::text || g.d::date::text)::uuid as id, s.user_id, g.d::date as plan_date, s.title, s.start_min, s.end_min, s.color, s.created_at,
        false, s.priority, null::integer, false, false, s.id, s.repeat_rule, s.note
   from public.plan_series s
   cross join lateral generate_series(
        greatest(s.start_date, (now() at time zone 'Asia/Ho_Chi_Minh')::date - 14)::timestamp,
        least(coalesce(s.end_date, date '9999-12-31'), (now() at time zone 'Asia/Ho_Chi_Minh')::date + 730)::timestamp,
        interval '1 day') g(d)
  where (s.repeat_rule = 'daily' or extract(isodow from g.d)::integer = any (string_to_array(substr(s.repeat_rule, 8), ',')::integer[]))
    and not (g.d::date = any (s.skip_dates))
    and not exists (select 1 from public.daily_plans x where x.series_id = s.id and x.plan_date = g.d::date);

alter table public.daily_plans drop column if exists repeat_rule, drop column if exists repeat_note;

-- 2) user_fk_on_delete_cascade: xoá user thì xoá luôn dữ liệu của họ (6 bảng này trước đây chặn việc xoá user).
alter table public.subjects           drop constraint subjects_user_id_fkey,           add constraint subjects_user_id_fkey           foreign key (user_id) references auth.users(id) on delete cascade;
alter table public.subject_details    drop constraint subject_details_user_id_fkey,    add constraint subject_details_user_id_fkey    foreign key (user_id) references auth.users(id) on delete cascade;
alter table public.user_settings      drop constraint user_settings_user_id_fkey,      add constraint user_settings_user_id_fkey      foreign key (user_id) references auth.users(id) on delete cascade;
alter table public.exams              drop constraint exams_user_id_fkey,              add constraint exams_user_id_fkey              foreign key (user_id) references auth.users(id) on delete cascade;
alter table public.daily_plans        drop constraint daily_plans_user_id_fkey,        add constraint daily_plans_user_id_fkey        foreign key (user_id) references auth.users(id) on delete cascade;
alter table public.push_subscriptions drop constraint push_subscriptions_user_id_fkey, add constraint push_subscriptions_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;

-- 3) planner_plans_date_range: planner_plans(p_from, p_to) chỉ bung việc lặp trong khoảng cần đọc
--    (trước đây luôn bung ~744 dòng/chuỗi rồi mới lọc). Không truyền tham số = hành vi cũ.
drop function if exists public.planner_plans();

create function public.planner_plans(p_from date default null, p_to date default null)
returns setof planner.daily_plans_expanded
language sql stable
set search_path = ''
as $$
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
         least(coalesce(s.end_date, date '9999-12-31'), coalesce(p_to, date 'infinity'), (now() at time zone 'Asia/Ho_Chi_Minh')::date + 730)::timestamp,
         interval '1 day') g(d)
   where (s.repeat_rule = 'daily' or extract(isodow from g.d)::integer = any (string_to_array(substr(s.repeat_rule, 8), ',')::integer[]))
     and not (g.d::date = any (s.skip_dates))
     and not exists (select 1 from public.daily_plans x where x.series_id = s.id and x.plan_date = g.d::date)
$$;

revoke all on function public.planner_plans(date, date) from public, anon;
grant execute on function public.planner_plans(date, date) to authenticated, service_role;
