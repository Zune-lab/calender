-- Cột repeat_note: ghi chú cho người đọc xem việc lặp bao lâu (vd "Hằng ngày · đến khi tôi đổi", "T2, T4 · đến 15/02/2027").
-- Chỉ để nhìn trong Table Editor; app không dùng nó để quyết định gì. Chạy 1 lần trong SQL Editor (chạy lại vẫn an toàn).
alter table public.daily_plans add column if not exists repeat_note text;

-- Điền cho dữ liệu cũ
with s as (
  select series_id, max(repeat_rule) as rule, max(plan_date) as last_date,
         array_agg(distinct extract(isodow from plan_date)::int order by extract(isodow from plan_date)::int) as dows
    from public.daily_plans where series_id is not null group by series_id
)
update public.daily_plans d
   set repeat_note =
       (case when cardinality(s.dows) = 7 then 'Hằng ngày'
             else (select string_agg((array['T2','T3','T4','T5','T6','T7','CN'])[i], ', ' order by i) from unnest(s.dows) as i) end)
       || (case when s.rule is not null then ' · đến khi tôi đổi' else ' · đến ' || to_char(s.last_date, 'DD/MM/YYYY') end)
  from s where d.series_id = s.series_id and d.repeat_note is null;

-- Nhớ cập nhật extend_open_series để các dòng nối thêm cũng mang repeat_note: chạy lại supabase/planner_repeat_optimize.sql
-- (bản trong patch này đã có sẵn cột repeat_note).
