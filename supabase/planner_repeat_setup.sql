-- Việc lặp lại trong Kế Hoạch Ngày: mỗi lần lặp là 1 dòng daily_plans riêng, các dòng cùng chuỗi có chung series_id.
-- Thêm cột (nullable, việc cũ = NULL = không lặp) + index để sửa/xoá "các lần lặp sau" nhanh.
alter table public.daily_plans add column if not exists series_id uuid;
create index if not exists daily_plans_series_idx on public.daily_plans (series_id) where series_id is not null;
