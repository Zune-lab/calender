-- VIỆC LẶP CHỈ 1 DÒNG: mỗi chuỗi lặp ("vibe code" hằng ngày...) lưu đúng 1 dòng ở bảng plan_series (luật + ngày bắt đầu + ngày kết thúc nếu có).
-- Các ngày cụ thể KHÔNG lưu mà được "bung" ra khi đọc, qua view daily_plans_expanded. Chỉ ngày nào bạn sửa riêng / tick xong
-- mới thành 1 dòng thật trong daily_plans (ngoại lệ). Chạy 1 lần trong SQL Editor (chạy lại vẫn an toàn). Không đụng dữ liệu cũ:
-- việc gộp dữ liệu cũ thành 1 dòng nằm ở file planner_series_collapse.sql (chạy SAU KHI đã deploy app mới).

create extension if not exists pg_cron;

create table if not exists public.plan_series (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  title       text not null default '',
  start_min   integer not null,
  end_min     integer not null,
  color       text default '#0A84FF',
  priority    text default 'normal',
  start_date  date not null,
  end_date    date,                              -- NULL = lặp đến khi tôi đổi
  repeat_rule text not null check (repeat_rule = 'daily' or repeat_rule ~ '^weekly:[1-7](,[1-7])*$'),  -- 'daily' | 'weekly:1,3,5' (T2=1 ... CN=7)
  skip_dates  date[] not null default '{}',      -- các ngày bị xoá riêng lẻ
  note        text,                              -- tự điền: "Hằng ngày · đến khi tôi đổi"
  created_at  timestamptz default now()
);
create index if not exists plan_series_user_idx on public.plan_series (user_id);
alter table public.plan_series enable row level security;
drop policy if exists "own_rows" on public.plan_series;
create policy "own_rows" on public.plan_series for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.plan_series_set_note() returns trigger language plpgsql set search_path = '' as $$
declare
  names text[] := array['T2','T3','T4','T5','T6','T7','CN'];
  dows int[]; what text;
begin
  if new.repeat_rule = 'daily' then
    what := 'Hằng ngày';
  else
    dows := string_to_array(substr(new.repeat_rule, 8), ',')::int[];
    if cardinality(dows) = 7 then what := 'Hằng ngày';
    else what := (select string_agg(names[i], ', ' order by i) from unnest(dows) as i);
    end if;
  end if;
  new.note := what || case when new.end_date is null then ' · đến khi tôi đổi' else ' · đến ' || to_char(new.end_date, 'DD/MM/YYYY') end;
  return new;
end $$;
drop trigger if exists plan_series_note on public.plan_series;
create trigger plan_series_note before insert or update on public.plan_series
  for each row execute function public.plan_series_set_note();

-- View đọc: việc thật (daily_plans) + các ngày được bung ra từ luật. Id của ngày bung ra là cố định (md5 của chuỗi + ngày)
-- nên khi sửa/tick xong, id đó trở thành id của dòng ngoại lệ. Chỉ bung từ 14 ngày trước (khớp job dọn dữ liệu) tới 730 ngày sau.
create or replace view public.daily_plans_expanded with (security_invoker = true) as
select p.id, p.user_id, p.plan_date, p.title, p.start_min, p.end_min, p.color, p.created_at,
       p.push_notified, p.priority, p.notify_lead_min, p.is_done, p.push_alarm_notified,
       p.series_id, p.repeat_rule, p.repeat_note
  from public.daily_plans p
union all
select md5(s.id::text || g.d::date::text)::uuid, s.user_id, g.d::date, s.title, s.start_min, s.end_min, s.color, s.created_at,
       false, s.priority, null::integer, false, false,
       s.id, s.repeat_rule, s.note
  from public.plan_series s
 cross join lateral generate_series(
         greatest(s.start_date, (now() at time zone 'Asia/Ho_Chi_Minh')::date - 14)::timestamp,
         least(coalesce(s.end_date, date '9999-12-31'), (now() at time zone 'Asia/Ho_Chi_Minh')::date + 730)::timestamp,
         interval '1 day') as g(d)
 where (s.repeat_rule = 'daily' or extract(isodow from g.d)::int = any (string_to_array(substr(s.repeat_rule, 8), ',')::int[]))
   and not (g.d::date = any (s.skip_dates))
   and not exists (select 1 from public.daily_plans x where x.series_id = s.id and x.plan_date = g.d::date);

-- Sửa / tick xong / kéo thả 1 ngày: nếu là ngày bung ra thì tạo dòng ngoại lệ (giữ nguyên id), nếu là dòng thật thì sửa tại chỗ.
create or replace function public.daily_plans_expanded_upd() returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.daily_plans where id = old.id) then
    update public.daily_plans set
      plan_date = new.plan_date, title = new.title, start_min = new.start_min, end_min = new.end_min, color = new.color,
      priority = new.priority, is_done = new.is_done, push_notified = new.push_notified,
      push_alarm_notified = new.push_alarm_notified, notify_lead_min = new.notify_lead_min
     where id = old.id;
  else
    insert into public.daily_plans (id, user_id, plan_date, title, start_min, end_min, color, priority, is_done,
                                    push_notified, push_alarm_notified, notify_lead_min, series_id)
    values (old.id, old.user_id, new.plan_date, new.title, new.start_min, new.end_min, new.color, new.priority, new.is_done,
            new.push_notified, new.push_alarm_notified, new.notify_lead_min, old.series_id);
  end if;
  -- dời sang ngày khác: ngày cũ không được "mọc lại" từ luật
  if old.series_id is not null and new.plan_date is distinct from old.plan_date then
    update public.plan_series set skip_dates = array_append(skip_dates, old.plan_date)
     where id = old.series_id and not (old.plan_date = any (skip_dates));
  end if;
  return new;
end $$;
drop trigger if exists daily_plans_expanded_upd on public.daily_plans_expanded;
create trigger daily_plans_expanded_upd instead of update on public.daily_plans_expanded
  for each row execute function public.daily_plans_expanded_upd();

-- Xoá riêng 1 ngày của chuỗi: ghi vào skip_dates (và xoá dòng ngoại lệ nếu có)
create or replace function public.daily_plans_expanded_del() returns trigger language plpgsql set search_path = '' as $$
begin
  delete from public.daily_plans where id = old.id;
  if old.series_id is not null then
    update public.plan_series set skip_dates = array_append(skip_dates, old.plan_date)
     where id = old.series_id and not (old.plan_date = any (skip_dates));
  end if;
  return old;
end $$;
drop trigger if exists daily_plans_expanded_del on public.daily_plans_expanded;
create trigger daily_plans_expanded_del instead of delete on public.daily_plans_expanded
  for each row execute function public.daily_plans_expanded_del();

-- "Áp dụng cho các lần lặp sau": chuỗi cũ kết thúc ở p_after, chuỗi mới (nội dung mới) bắt đầu từ ngày kế tiếp
create or replace function public.plan_series_edit_following(p_series uuid, p_after date, p_title text, p_color text,
                                                             p_start integer, p_end integer, p_priority text) returns void
language plpgsql set search_path = '' as $$
declare s public.plan_series; nid uuid := gen_random_uuid(); f date := p_after + 1;
begin
  select * into s from public.plan_series where id = p_series;
  if not found then return; end if;
  if s.end_date is not null and s.end_date < f then return; end if;
  insert into public.plan_series (id, user_id, title, start_min, end_min, color, priority, start_date, end_date, repeat_rule, skip_dates)
  values (nid, s.user_id, p_title, p_start, p_end, p_color, p_priority, f, s.end_date, s.repeat_rule,
          array(select d from unnest(s.skip_dates) as d where d >= f));
  update public.plan_series set end_date = p_after, skip_dates = array(select d from unnest(skip_dates) as d where d <= p_after)
   where id = p_series;
  update public.daily_plans set series_id = nid, title = p_title, color = p_color, start_min = p_start, end_min = p_end, priority = p_priority
   where series_id = p_series and plan_date >= f;
end $$;

-- Dừng/xoá chuỗi từ ngày p_from (gồm cả ngày đó): các ngày trước đó giữ nguyên làm lịch sử
create or replace function public.plan_series_stop(p_series uuid, p_from date) returns void
language plpgsql set search_path = '' as $$
begin
  delete from public.daily_plans where series_id = p_series and plan_date >= p_from;
  update public.plan_series set end_date = p_from - 1, skip_dates = array(select d from unnest(skip_dates) as d where d < p_from)
   where id = p_series and (end_date is null or end_date >= p_from);
  delete from public.plan_series where id = p_series and end_date is not null and end_date < start_date;
end $$;

grant select, update, delete on public.daily_plans_expanded to authenticated, service_role;
revoke all on public.daily_plans_expanded from anon;
revoke execute on function public.plan_series_edit_following(uuid, date, text, text, integer, integer, text) from public, anon;
revoke execute on function public.plan_series_stop(uuid, date) from public, anon;
grant execute on function public.plan_series_edit_following(uuid, date, text, text, integer, integer, text) to authenticated;
grant execute on function public.plan_series_stop(uuid, date) to authenticated;

-- Dọn chuỗi đã kết thúc quá 14 ngày + ngày bỏ qua đã cũ (03:05 giờ VN mỗi ngày)
create or replace function public.cleanup_plan_series() returns void language plpgsql set search_path = '' as $$
declare cutoff date := (now() at time zone 'Asia/Ho_Chi_Minh')::date - 14;
begin
  delete from public.plan_series where end_date < cutoff;
  update public.plan_series set skip_dates = array(select d from unnest(skip_dates) as d where d >= cutoff)
   where exists (select 1 from unnest(skip_dates) as d where d < cutoff);
end $$;
revoke execute on function public.cleanup_plan_series() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'cleanup-plan-series';
select cron.schedule('cleanup-plan-series', '5 20 * * *', 'select public.cleanup_plan_series()');
