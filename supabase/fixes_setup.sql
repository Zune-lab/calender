-- SỬA LỖI + TỐI ƯU DATABASE (chạy 1 lần trong SQL Editor, chạy lại vẫn an toàn)

-- Dời giờ / ngày công việc -> cho phép báo trước và chuông reo lại (đúng cho mọi client)
create or replace function public.reset_plan_push_flags() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.start_min is distinct from old.start_min or new.plan_date is distinct from old.plan_date then
    new.push_notified := false;
    new.push_alarm_notified := false;
  end if;
  return new;
end $$;
drop trigger if exists daily_plans_reset_push on public.daily_plans;
create trigger daily_plans_reset_push before update on public.daily_plans
  for each row execute function public.reset_plan_push_flags();

-- Dòng cài đặt mới: mốc học kỳ = thứ Hai tuần hiện tại (giờ VN), thay vì 18/05/2026 cố định
alter table public.user_settings alter column semester_start_date
  set default (date_trunc('week', now() at time zone 'Asia/Ho_Chi_Minh'))::date;

-- Index cho khoá ngoại
create index if not exists daily_plans_user_date_idx        on public.daily_plans (user_id, plan_date);
create index if not exists exams_user_idx                   on public.exams (user_id);
create index if not exists push_subscriptions_user_idx      on public.push_subscriptions (user_id);
create index if not exists subject_details_subject_idx      on public.subject_details (subject_id);
create index if not exists subject_details_user_idx         on public.subject_details (user_id);
create index if not exists subjects_user_idx                on public.subjects (user_id);

-- Policy wallpaper_tokens: gọi auth.uid() 1 lần cho cả truy vấn (các bảng khác: xem rls_policies.sql)
alter policy "wallpaper_tokens_own" on public.wallpaper_tokens
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
