# calender

## License

Copyright (c) 2026 Zune (https://github.com/Zune-lab)

The **code** in this repository is released under the [MIT License](./LICENSE).
You can reuse it, but you must keep the copyright notice and the license text.

Personal content (photos, names, texts, audio, documents and anything that
belongs to the people or events featured here) is **not** licensed for reuse.
Please do not present this work as your own.

Original repository: https://github.com/Zune-lab/calender

## Cấu trúc thư mục

```
index.html, sw.js, manifest.json   # phải nằm ở gốc: URL trang chủ + phạm vi (scope) của service worker
core/      # dùng chung mọi trang: shared.ts, theme.ts, bg-sync.ts, supabase-config.js, fonts.css, loader.css (loader dùng chung), globals.d.ts (kiểu, chỉ để typecheck)
assets/    # icon ứng dụng (192/512/maskable)
home/      # trang Dashboard: index.css + index*.js (chia theo mảng: schedule, shell, hero, boot)
tkb/       # trang Thời khóa biểu: calendar.html, js/, css/, assets/ (ảnh công tắc), 404-error-face.html
profile/   # trang Hồ sơ
vendor/    # thư viện + font tự host
config/    # tsconfig*.json (npm run typecheck)
scripts/   # build-site.js: gom + minify vào _site/, tự sinh danh sách precache cho sw.js
tests/     # npm test
supabase/  # SQL + Edge Functions;   mobile/  # bản Android / iOS
```

Chạy thử trên máy: `npm run dev` rồi mở http://localhost:8000 (có file `.ts` nên không mở thẳng từ mã nguồn được; sửa code xong chạy lại lệnh).

Các file JS của mỗi trang là **script thường (không phải module)** dùng chung 1 global scope, nên **thứ tự thẻ `<script>`
trong HTML là thứ tự nạp** và phải giữ nguyên (tên có hậu tố `1`, `1b`, `2`, `2b`... đã xếp theo đúng thứ tự đó).
Khi tách thêm file: cắt tại ranh giới giữa các khối cấp cao nhất, thêm vào HTML đúng vị trí, rồi thêm vào `config/tsconfig*.json`.
Chỉ cần không có code chạy ngay lúc nạp tham chiếu tới hàm/biến khai báo ở file nạp sau (hàm khai báo chỉ được hoist trong cùng 1 file).

## Offline & thư viện tự host

- Font Inter, Font Awesome, supabase-js, xlsx, html2canvas nằm trong `vendor/` + `core/fonts.css` (không còn phụ thuộc CDN); service worker precache toàn bộ.
- Xem lại TKB / Lịch thi / Ghi chú / Kế hoạch khi mất mạng: mỗi truy vấn đọc thành công được lưu bản sao (`OfflineStore` trong `shared.js`, theo tài khoản); mất mạng thì dùng bản đã lưu và hiện nhãn "Đang offline" (chỉ đọc). Đăng xuất xoá bản sao.
- Cần mở app ít nhất 1 lần có mạng (và đã đăng nhập) để có dữ liệu offline. Service worker không chạy trên `localhost` (xem `IS_LOCAL_DEV`) nên test offline trên bản deploy HTTPS.
- Nâng phiên bản thư viện: tải lại file vào `vendor/`. Danh sách precache và số version cache của `sw.js` do `npm run build` tự sinh, không cần sửa tay.

## Thông báo push chạy nền (không cần mở app)
Toàn bộ thông báo (báo trước N phút cho Kế Hoạch, chuông đúng giờ, báo Hạn công việc/ghi chú) do **server** gửi mỗi phút qua Edge Function `planner-push-cron` + pg_cron; app chỉ đăng ký thiết bị. Thiết lập 1 lần: chạy `supabase/push_setup.sql`, deploy function, đặt secrets `VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT` (email THẬT — iPhone từ chối subject giả). iPhone: phải "Thêm vào Màn hình chính" và mở app từ icon, rồi vào Cài đặt bấm **Gửi thông báo thử** để kiểm tra cả chuỗi. Test logic server: `supabase/functions/planner-push-cron/test/`.

## Hiệu năng (đã tối ưu)

- **Service worker**: HTML network-first; JS/CSS có `?v=<hash nội dung>` (do `npm run build` gắn vào HTML) và font/ảnh phục vụ **cache-first** -> mở lại app không còn phải hỏi mạng ~30 file. Có test mô phỏng ở `tests/sw.test.js`.
- **Font Awesome đã cắt gọn** (chỉ còn các icon app dùng, ~23 KB thay vì ~260 KB). Khi thêm icon `fa-...` mới phải chạy lại `python3 scripts/subset-fa.py --src <thư mục FA đầy đủ>` (xem hướng dẫn đầu file script), nếu không icon mới sẽ hiện ô vuông.
- **Font Inter**: dải `latin-ext` đã loại ký tự tiếng Việt (do file `vietnamese` đã đủ) nên chữ Việt không còn tải thêm file 85 KB.
- HTML được minify khi build; có `preconnect` tới Supabase.
- CSS: trên màn <=1024px hoặc khi bật "giảm chuyển động", blob nền đứng yên và bỏ blur lồng nhau trên từng thẻ môn (xem cuối `calendar-7-layout-refresh.css` và `home/index.css`).
