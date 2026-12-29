# Việc cần làm

## Kiểm tra bằng tay (cần đăng nhập)
- [ ] Planner: tạo, sửa, xoá việc; đặt lặp cho một việc đã có
- [ ] Popup planner trên điện thoại: mở bàn phím, mở "Màu và nhắc việc", cuộn tới cuối
- [ ] Chi tiết môn học: ghi chú, công việc
- [ ] Hồ sơ: đổi ảnh, lưu, các nút đi tắt
- [ ] Tạo ảnh màn hình khoá

## Chuyển sang TypeScript
- [x] Bật `checkJs` và `strictNullChecks`
- [x] `core/bg-sync.ts`
- [x] `core/supabase-config.ts`
- [x] `core/shared.ts`, `core/theme.ts` (một số chỗ còn `any`)
- [x] `profile/`
- [x] `home/` (một số biến còn kiểu `any`, siết lại khi bật `strict`)
- [ ] `tkb/` (xong các file planner; còn các file `calendar-1` đến `calendar-3`, `6`, `7-wallpaper`)
- [ ] Bật `strict`

## Dễ mở rộng và tốc độ
- [x] Tách `calendar-5-planner-ui.js`
- [x] Tách phần giao diện của `core/shared.js` sang `core/theme.js`
- [ ] Đo thời gian mở trang rồi tối ưu chỗ chậm
