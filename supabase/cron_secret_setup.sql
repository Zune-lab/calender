-- Secret riêng để chỉ cron của bạn gọi được planner-push-cron. Làm đúng thứ tự:
--   1) Chạy file này trong SQL Editor, copy giá trị cron_secret ở kết quả (không commit, không gửi cho ai).
--   2) Chạy lại supabase/push_setup.sql (job cron sẽ gửi kèm secret).
--   3) supabase functions deploy planner-push-cron
--   4) supabase secrets set CRON_SECRET=<giá trị vừa copy>
select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'cron_secret')
 where not exists (select 1 from vault.secrets where name = 'cron_secret');

select decrypted_secret as cron_secret from vault.decrypted_secrets where name = 'cron_secret';
