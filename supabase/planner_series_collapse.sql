-- GỘP dữ liệu cũ: mỗi chuỗi lặp đang nằm thành nhiều dòng trong daily_plans -> còn 1 dòng ở plan_series.
-- CHẠY SAU KHI đã deploy app + function push + function hình nền bản mới (xem planner_series_single_row.sql). Chạy lại vẫn an toàn.
-- Giữ lại làm dòng thật (ngoại lệ) những ngày đã tick xong hoặc đã sửa khác mẫu; còn lại xoá vì luật tự bung ra.
do $$
begin
  create temp table _conv on commit drop as
    select a.series_id from (select series_id, count(*) n from public.daily_plans where series_id is not null group by series_id) a
     where a.n > 1 and not exists (select 1 from public.plan_series s where s.id = a.series_id);

  -- 1) mỗi chuỗi -> 1 dòng plan_series (mẫu = dòng mới nhất; còn mở nếu có repeat_rule; ngày từng bị xoá lẻ -> skip_dates)
  insert into public.plan_series (id, user_id, title, start_min, end_min, color, priority, start_date, end_date, repeat_rule, skip_dates)
  select a.series_id, l.user_id, l.title, l.start_min, l.end_min, l.color, l.priority, a.first_date,
         case when a.rule is not null then null else a.last_date end,
         r.rule,
         array(select g::date
                 from generate_series(a.first_date::timestamp, a.last_date::timestamp, interval '1 day') as g
                where (r.rule = 'daily' or extract(isodow from g)::int = any (string_to_array(substr(r.rule, 8), ',')::int[]))
                  and not exists (select 1 from public.daily_plans x where x.series_id = a.series_id and x.plan_date = g::date))
    from (select series_id, min(plan_date) as first_date, max(plan_date) as last_date, max(repeat_rule) as rule,
                 array_agg(distinct extract(isodow from plan_date)::int order by extract(isodow from plan_date)::int) as dows
            from public.daily_plans where series_id in (select series_id from _conv) group by series_id) a
    join lateral (select * from public.daily_plans where series_id = a.series_id order by plan_date desc limit 1) l on true
    cross join lateral (select coalesce(a.rule, case when cardinality(a.dows) = 7 then 'daily' else 'weekly:' || array_to_string(a.dows, ',') end) as rule) r;

  -- 2) xoá các dòng chỉ là bản sao của mẫu (chưa xong, chưa sửa riêng)
  delete from public.daily_plans d using public.plan_series s
   where d.series_id = s.id and d.series_id in (select series_id from _conv)
     and not d.is_done
     and d.title = s.title and d.start_min = s.start_min and d.end_min = s.end_min
     and d.color is not distinct from s.color and d.priority is not distinct from s.priority;

  -- 3) dòng còn lại là ngoại lệ: bỏ cột cũ của cách lặp cũ
  update public.daily_plans set repeat_rule = null, repeat_note = null where series_id in (select series_id from _conv);

  -- 4) việc "lặp" chỉ có 1 dòng thì thành việc đơn lẻ
  update public.daily_plans set series_id = null, repeat_rule = null, repeat_note = null
   where series_id is not null
     and not exists (select 1 from public.plan_series s where s.id = daily_plans.series_id);
end $$;

-- Bỏ cách nối thêm ngày cũ (không còn cần: luật tự bung ra khi đọc)
select cron.unschedule(jobid) from cron.job where jobname = 'extend-open-series';
drop function if exists public.extend_open_series(integer);
