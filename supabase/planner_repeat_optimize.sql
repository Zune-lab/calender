-- Tối ưu việc lặp "Đến khi tôi đổi": chạy 1 lần trong Supabase SQL Editor (sau planner_repeat_forever.sql, chạy lại vẫn an toàn).
-- Trước: app tạo trước 84 ngày và tự nối thêm mỗi khi mở app (nhiều thiết bị cùng mở có thể tạo trùng, chuỗi thứ 11 trở đi bị bỏ sót).
-- Giờ:   chỉ giữ 28 ngày phía trước; MỖI ĐÊM database tự nối thêm (pg_cron), không cần mở app.
-- Chạy khớp với PLANNER_OPEN_AHEAD_DAYS (core/shared.js) = 28.

create extension if not exists pg_cron;
alter table public.daily_plans add column if not exists repeat_note text; -- xem planner_repeat_note.sql

create or replace function public.extend_open_series(p_ahead integer default 28) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  n integer;
begin
  with latest as ( -- dòng MỚI NHẤT của mỗi chuỗi còn mở làm mẫu (sửa "các lần lặp sau" cũng đổi luôn mẫu)
    select distinct on (series_id) series_id, user_id, plan_date, title, start_min, end_min, color, priority, repeat_rule, repeat_note
      from public.daily_plans
     where repeat_rule is not null and series_id is not null
     order by series_id, plan_date desc
  ),
  rules as (
    select l.*, split_part(l.repeat_rule, ':', 1) as mode,
           case when l.repeat_rule like 'weekly:%' then string_to_array(split_part(l.repeat_rule, ':', 2), ',')::int[] end as dows
      from latest l
  ),
  days as (
    select r.*, g::date as d
      from rules r
     cross join lateral generate_series(greatest(r.plan_date + 1, today)::timestamp, (today + p_ahead)::timestamp, interval '1 day') g
  ),
  ins as (
    insert into public.daily_plans (user_id, plan_date, title, start_min, end_min, color, priority, series_id, repeat_rule, repeat_note)
    select user_id, d, title, start_min, end_min, color, priority, series_id, repeat_rule, repeat_note
      from days
     where mode = 'daily' or extract(isodow from d)::int = any(dows) -- T2=1 ... CN=7, cùng quy ước với app
    returning 1
  )
  select count(*) into n from ins;
  return n;
end $$;

revoke execute on function public.extend_open_series(integer) from public, anon, authenticated;

-- 03:10 giờ VN mỗi ngày (20:10 UTC), ngay sau job dọn dữ liệu cũ (cleanup_setup.sql)
select cron.unschedule(jobid) from cron.job where jobname = 'extend-open-series';
select cron.schedule('extend-open-series', '10 20 * * *', 'select public.extend_open_series(28)');

-- Nối ngay bây giờ (lần đầu) để không phải chờ tới đêm:
select public.extend_open_series(28);

-- DỌN: bỏ các ngày lặp tạo trước quá 28 ngày (bản cũ tạo tới 84 ngày). Hàm trên sẽ tự tạo lại khi tới gần.
-- Chỉ xoá chuỗi còn mở và còn ít nhất 1 dòng trong 28 ngày tới (không xoá chuỗi bắt đầu ở tương lai xa).
-- Xoá là xoá hẳn: nếu bạn từng sửa riêng 1 ngày xa hơn 28 ngày thì sửa đổi đó mất.
delete from public.daily_plans d
 where d.repeat_rule is not null
   and d.series_id is not null
   and d.plan_date > (now() at time zone 'Asia/Ho_Chi_Minh')::date + 28
   and exists (select 1 from public.daily_plans k
                where k.series_id = d.series_id
                  and k.plan_date <= (now() at time zone 'Asia/Ho_Chi_Minh')::date + 28);

-- KIỂM TRA (bỏ comment để xem):
--   select * from cron.job where jobname = 'extend-open-series';
--   select series_id, count(*), min(plan_date), max(plan_date) from public.daily_plans where repeat_rule is not null group by 1;
