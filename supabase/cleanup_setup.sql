-- TỰ XOÁ DỮ LIỆU ĐÃ QUA QUÁ 14 NGÀY (chạy 1 lần trong SQL Editor, chạy lại vẫn an toàn)
-- Lịch chạy: 03:00 giờ VN mỗi ngày (20:00 UTC). Xoá là xoá hẳn, không khôi phục được.

create extension if not exists pg_cron;

-- Mốc "đã xong/đã xoá" cho ghi chú/công việc/thông báo KHÔNG có hạn
alter table public.subject_details add column if not exists closed_at timestamptz;

create or replace function public.set_closed_at() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status in ('done', 'deleted') then new.closed_at := coalesce(new.closed_at, now());
  else new.closed_at := null;
  end if;
  return new;
end $$;
drop trigger if exists subject_details_closed_at on public.subject_details;
create trigger subject_details_closed_at before insert or update on public.subject_details
  for each row execute function public.set_closed_at();
update public.subject_details set closed_at = now() where status in ('done', 'deleted') and closed_at is null;

-- Đọc exam_date (DD/MM/YYYY, DD-MM-YYYY, DD/MM/YY, YYYY-MM-DD). Ngày không có thật (31/02) hay chữ rác -> null, không làm hỏng job.
create or replace function public.parse_exam_date(t text) returns date language plpgsql immutable set search_path = '' as $$
declare p text[]; y int; m int; d int;
begin
  if trim(t) ~ '^\d{4}[-/]\d{1,2}[-/]\d{1,2}$' then
    p := regexp_split_to_array(trim(t), '[-/]'); y := p[1]; m := p[2]; d := p[3];
  elsif trim(t) ~ '^\d{1,2}[-/]\d{1,2}[-/](\d{2}|\d{4})$' then
    p := regexp_split_to_array(trim(t), '[-/]'); d := p[1]; m := p[2]; y := p[3];
    if y < 100 then y := y + 2000; end if;
  else
    return null;
  end if;
  return make_date(y, m, d);
exception when others then
  return null;
end $$;

create or replace function public.cleanup_past_data() returns void language plpgsql set search_path = '' as $$
declare
  cutoff date := (now() at time zone 'Asia/Ho_Chi_Minh')::date - 14;
begin
  -- Ghi chú / công việc / thông báo
  delete from public.subject_details
   where due_date < cutoff
      or (due_date is null and closed_at < now() - interval '14 days');

  -- Kế hoạch ngày
  delete from public.daily_plans where plan_date < cutoff;

  -- Lịch thi
  delete from public.exams where public.parse_exam_date(exam_date) < cutoff;

  -- Môn học: chỉ xoá khi TẤT CẢ các buổi của môn (lý thuyết + thực hành) đã kết thúc quá 14 ngày.
  -- Buổi còn ghi chú thì được giữ lại.
  with rows as (
    select s.id, s.user_id,
           coalesce(nullif(trim(s.course_code), ''),
                    lower(trim(regexp_replace(s.name, '\s*(\(\s*(thực hành|lý thuyết|th|lt|nhóm[^)]*|tổ[^)]*)\s*\)|-\s*(thực hành|lý thuyết|th|lt|n\d+|nhóm\s*\d+|tổ\s*\d+))\s*$', '', 'i')))) as course,
           -- tuần cuối có học -> ngày học cuối; không có chuỗi tuần -> null (giữ lại)
           u.semester_start_date
             + (length(regexp_replace(s.weeks, '[- ]+$', '')) - 1) * 7
             + greatest(s.day - 2, 0) as last_day
      from public.subjects s
      join public.user_settings u on u.user_id = s.user_id
     where u.semester_start_date <> date '2026-05-18'   -- mốc mặc định của DB, chưa phải mốc thật
  ),
  ended as (
    select user_id, course from rows
     group by user_id, course
    having bool_and(last_day is not null) and max(last_day) < cutoff
  )
  delete from public.subjects s
   using rows r join ended e on e.user_id = r.user_id and e.course = r.course
   where s.id = r.id
     -- Môn còn ghi chú/công việc (chưa tới hạn xoá, hoặc không có hạn) thì GIỮ, vì xoá môn sẽ xoá luôn ghi chú.
     and not exists (select 1 from public.subject_details d where d.subject_id = s.id);
end $$;

revoke execute on function public.parse_exam_date(text) from public, anon, authenticated;
revoke execute on function public.cleanup_past_data() from public, anon, authenticated;

-- Thay job cũ (chỉ xoá kế hoạch đã xong sau 7 ngày) bằng job chung 14 ngày
select cron.unschedule(jobid) from cron.job where jobname in ('cleanup-old-done-plans', 'cleanup-past-data');
select cron.schedule('cleanup-past-data', '0 20 * * *', 'select public.cleanup_past_data()');
