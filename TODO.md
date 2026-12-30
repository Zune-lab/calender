# Việc cần làm

## Kiểm tra bằng tay (cần đăng nhập)
- [x] Planner: tạo, sửa, xoá việc; đặt lặp cho một việc đã có
- [x] Popup planner trên điện thoại: mở bàn phím, mở "Màu và nhắc việc", cuộn tới cuối
- [x] Chi tiết môn học: ghi chú, công việc
- [x] Hồ sơ: đổi ảnh, lưu, các nút đi tắt
- [x] Tạo ảnh màn hình khoá

## Chuyển sang TypeScript
- [x] Bật `checkJs` và `strictNullChecks`
- [x] `core/bg-sync.ts`
- [x] `core/supabase-config.ts`
- [x] `core/shared.ts`, `core/theme.ts` (một số chỗ còn `any`)
- [x] `profile/`
- [x] `home/` (một số biến còn kiểu `any`, siết lại khi bật `strict`)
- [x] `tkb/`
- [x] Bật `strict` (bật từng cờ, gồm `noImplicitAny`; nhiều chỗ còn kiểu `any`)

## Dễ mở rộng và tốc độ
- [x] Tách `calendar-5-planner-ui.js`
- [x] Tách phần giao diện của `core/shared.js` sang `core/theme.js`
- [x] Đo thời gian mở trang rồi tối ưu chỗ chậm (đã gộp JS trang lịch; `supabase.js` giữ nguyên)

## Chuyển sang ES module
- [x] `core/` (gói thành `core/core.js`, export gắn tạm lên `window`)
- [x] `profile/`
- [x] `home/` (gói thành `home/main.js`; state dùng chung nằm trong object `dash`)
- [x] `tkb/js/` (gói thành `tkb/js/main.js`)
- [x] Thay `onclick="..."` trong HTML bằng `addEventListener` (trang lịch: `data-on-*` + `tkb/js/calendar-8-events.ts`)
- [ ] Bỏ cầu nối `Object.assign(window, ...)` và `core/bridge.d.ts` khi mọi trang đã là module
- [ ] Cập nhật README và comment còn nói JS là script thường, dùng chung global scope

## Kiểm tra bằng tay sau khi chuyển module (cần đăng nhập)
- [ ] Đăng nhập, đăng xuất
- [ ] Đổi theme, ảnh nền, màu nhấn
- [ ] Trang chủ và TKB hiện đúng dữ liệu
- [ ] Hồ sơ: đổi ảnh, lưu, đăng xuất
- [ ] Xem lại khi mất mạng (trên bản deploy HTTPS)
