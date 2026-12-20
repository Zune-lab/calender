-- Lặp "Đến khi tôi đổi" trong Kế Hoạch Ngày: chuỗi không có ngày kết thúc.
-- repeat_rule = NULL  -> chuỗi hữu hạn (hoặc việc không lặp), như cũ.
-- repeat_rule = 'daily' hoặc 'weekly:1,3,5' (T2=1 ... CN=7) -> chuỗi còn mở: app tự tạo thêm các ngày kế tiếp
-- mỗi khi mở Kế Hoạch Ngày. Xoá "các lần lặp sau" sẽ bỏ repeat_rule của chuỗi để nó dừng hẳn.
-- Chạy file này 1 lần trong Supabase SQL Editor (sau planner_repeat_setup.sql).
alter table public.daily_plans add column if not exists repeat_rule text;
