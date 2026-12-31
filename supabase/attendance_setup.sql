-- ĐIỂM DANH: chỉ lưu buổi cúp ('skip') hoặc lớp nghỉ ('off'); không có dòng = có học.
-- Chạy 1 lần trong Supabase > SQL Editor; an toàn khi chạy lại.
create table if not exists public.class_absences (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  subject_key  text not null,
  class_date   date not null,
  start_period smallint not null check (start_period between 1 and 14),
  periods      smallint not null check (periods between 1 and 14),
  kind         text not null check (kind in ('skip', 'off')),
  primary key (user_id, subject_key, class_date, start_period)
);
alter table public.class_absences enable row level security;
drop policy if exists "own_rows" on public.class_absences;
create policy "own_rows" on public.class_absences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.class_absences to authenticated;
