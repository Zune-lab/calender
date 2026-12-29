// =========================================
// SGU WORKSPACE - SERVICE WORKER
// 2 nhiệm vụ:
//  1) Cache "app shell" (HTML/CSS/JS tĩnh) -> cho phép cài thành app + mở được cả khi mất mạng
//     (dữ liệu TKB/ghi chú vẫn cần mạng để đồng bộ với Supabase, nhưng ít nhất app MỞ ĐƯỢC).
//  2) Nhận Push từ server (Supabase Edge Function) và hiển thị Notification thật, kể cả khi
//     không có tab nào của web đang mở.
// =========================================

// FIX: Dùng path TƯƠNG ĐỐI (không có dấu / ở đầu) và tự tính theo self.registration.scope,
// để hoạt động đúng dù chạy ở domain gốc (Live Server) hay dưới 1 subpath khi deploy
// (vd GitHub Pages: https://user.github.io/ten-repo/...).
// Số version cache cũng do build-site.js tự đặt theo hash nội dung (đổi file nào là cache cũ tự bị dọn).
const CACHE_NAME = 'sgu-workspace-v20';
const SNOOZE_MIN = 10;  // nút "Hoãn" trên thông báo
const EXTEND_MIN = 30;  // nút "+phút" (khớp EXTEND_MIN trong calendar-7-planner-endcheck.js)
const CLICK_CACHE = 'sgu-click'; // lưu thông báo vừa bấm: iOS hay làm mất ?query và postMessage
const CALENDAR_PAGE = 'tkb/calendar.html'; // trang mở khi bấm thông báo (trước đây gõ lặp ở 3 chỗ)
// Danh sách file precache do scripts/build-site.js TỰ ĐIỀN lúc build (mọi file trong _site trừ sw.js, LICENSE và
// thư viện nạp lười). Không cần sửa tay khi thêm/đổi tên file; local (Live Server) SW không can thiệp nên để trống.
const APP_SHELL_RELATIVE = [];

// FIX BUG "SỬA/XÓA CODE XONG RELOAD LOCAL VẪN THẤY BẢN CŨ": khi chạy local (Live Server...),
// SW cũ trả file từ cache trước rồi mới tải bản mới ngầm -> phải reload 2 lần mới thấy thay đổi
// (hoặc không bao giờ thấy nếu file đã bị xóa khỏi ổ đĩa mà cache vẫn còn). Ở local, SW không
// can thiệp request và không giữ cache nào.
const IS_LOCAL_DEV = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);

// Trang HTML dự phòng khi offline: /tkb/ hoặc /tkb -> tkb/calendar.html, /profile/ -> profile/profile.html, còn lại index.html.
function offlinePageFor(req) {
    const path = new URL(req.url).pathname;
    const rel = path.slice(new URL(self.registration.scope).pathname.length);
    let target = 'index.html';
    if (/^tkb\/?$/.test(rel)) target = CALENDAR_PAGE;
    else if (/^profile\/?$/.test(rel)) target = 'profile/profile.html';
    return caches.match(scopedUrl(target), { ignoreSearch: true }).then((c) => c || caches.match(scopedUrl('index.html')));
}

function scopedUrl(relativePath) {
    return new URL(relativePath, self.registration.scope).href;
}

self.addEventListener('install', (event) => {
    self.skipWaiting(); // kích hoạt SW mới ngay, không cần đợi user đóng hết tab cũ
    if (IS_LOCAL_DEV) return;
    const appShell = APP_SHELL_RELATIVE.map(scopedUrl);
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => Promise.all(appShell.map((u) =>
                cache.add(new Request(u, { cache: 'reload' })).catch((e) => console.warn('[SW] Không precache được', u, e.message))
            )))
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((names) =>
            Promise.all(names.filter((n) => IS_LOCAL_DEV || (n !== CACHE_NAME && n !== CLICK_CACHE)).map((n) => caches.delete(n)))
        ).then(() => self.clients.claim()) // chiếm quyền kiểm soát các tab đang mở ngay lập tức
    );
});

// Chiến lược (đã tối ưu tốc độ mở app):
//  - TRANG HTML: NETWORK-FIRST (cache:'no-cache' -> hỏi lại server, 304 nếu không đổi), fallback cache khi mất mạng / treo >4s.
//    Nhờ vậy push code xong chỉ cần reload 1 lần là thấy bản mới.
//  - JS/CSS có ?v=<hash> (build-site.js gắn vào HTML): CACHE-FIRST theo ĐÚNG url. URL đổi theo nội dung nên cache-first
//    không bao giờ lệch phiên bản với HTML mới, và mở lại app không còn phải hỏi mạng ~30 file như trước.
//  - Font / ảnh / icon / manifest (không có ?v): cache-first từ bản precache của phiên bản hiện tại (mỗi lần deploy là 1 cache mới).
//  Cái gì chưa có trong cache thì tải mạng rồi lưu lại.
const HTML_TIMEOUT_MS = 4000;

function networkFirst(req, isHTML) {
    return Promise.race([
        fetch(req, { cache: 'no-cache' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), HTML_TIMEOUT_MS)),
    ]).then((res) => {
        // Chỉ cache phản hồi 200 đầy đủ (cache.put ném lỗi với 206 Partial) và nuốt lỗi ghi cache
        // để không sinh "unhandled rejection" / không ảnh hưởng phản hồi đang trả về.
        if (res.ok && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((c) =>
        // Offline: ưu tiên đúng trang được hỏi (kể cả khi URL có thư mục không đuôi .html, vd '/tkb/'),
        // rồi mới rơi về index.html. respondWith(undefined) làm trình duyệt báo lỗi khó hiểu -> trả Response lỗi có chủ đích.
        c || (isHTML ? offlinePageFor(req) : null) || Response.error()
    ));
}

function cacheFirst(req, exactUrl) {
    return caches.open(CACHE_NAME)
        .then((cache) => cache.match(req, { ignoreSearch: !exactUrl }).then((hit) => {
            if (hit) return hit;
            return fetch(req).then((res) => {
                if (res.ok && res.status === 200) cache.put(req, res.clone()).catch(() => {});
                return res;
            });
        }))
        // Cache hỏng / mất mạng và chưa có file: thử bản cũ nào còn sót, không thì báo lỗi rõ ràng.
        .catch(() => caches.match(req, { ignoreSearch: true }).then((c) => c || Response.error()));
}

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (IS_LOCAL_DEV) return; // local: để trình duyệt tự xử lý, không cache
    if (req.method !== 'GET' || !req.url.startsWith(self.location.origin)) return; // bỏ qua request tới Supabase/CDN ngoài

    const isHTML = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
    if (isHTML) { event.respondWith(networkFirst(req, true)); return; }

    const url = new URL(req.url);
    const hasVersion = url.searchParams.has('v') && /\.(?:js|css|png|svg|ico)$/.test(url.pathname);
    event.respondWith(cacheFirst(req, hasVersion));
});

// Nhận push message từ server (planner-push-cron Edge Function bắn qua Web Push)
self.addEventListener('push', (event) => {
    let payload = { title: 'SGU Workspace', body: 'Bạn có một việc sắp tới giờ.' };
    try {
        if (event.data) payload = event.data.json();
    } catch (e) {
        if (event.data) payload.body = event.data.text();
    }

    const title = payload.title || 'SGU Workspace';
    const q = payload.check ? ['check', payload.check] : payload.snooze ? ['snooze', payload.snooze] : null;
    const options = {
        body: payload.body || '',
        icon: payload.icon || scopedUrl('assets/icon-192.png'),
        badge: payload.badge || scopedUrl('assets/badge-96.png'),
        tag: payload.tag || 'sgu-planner',
        renotify: true, // cùng tag (vd bấm "Gửi thử" nhiều lần) vẫn rung/kêu lại thay vì thay thế im lặng
        data: {
            url: payload.url || scopedUrl(CALENDAR_PAGE) + (q ? `?${q[0]}=${encodeURIComponent(q[1].id)}&date=${q[1].date}` : ''),
            check: payload.check || null,
            snooze: payload.snooze || null,
        },
        // iPhone không hiện các nút này (chạm vào thông báo để trả lời trong app)
        // Đủ 4 lựa chọn như trong app; máy chỉ hiện được Notification.maxActions nút đầu (thường là 2)
        actions: payload.check ? [{ action: 'done', title: '✓ Xong rồi' }, { action: 'more', title: `+${EXTEND_MIN} phút` },
            { action: 'tomorrow', title: 'Dời sang mai' }, { action: 'skip', title: 'Để sau' }]
            : payload.snooze ? [{ action: 'snooze', title: `Hoãn ${SNOOZE_MIN} phút` }] : [],
        vibrate: [100, 50, 100],
        requireInteraction: !!payload.check, // câu hỏi cần trả lời thì nằm lại (Android/máy tính)
    };

    event.waitUntil(self.registration.showNotification(title, options));
});

// Bấm vào notification -> mở (hoặc focus) đúng trang Kế Hoạch Ngày
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    let targetUrl = (event.notification.data && event.notification.data.url) || scopedUrl(CALENDAR_PAGE);
    // Bấm nút "Hoãn" -> app tự lưu 10 phút; bấm vào thân thông báo -> app hỏi số phút
    const min = event.action === 'snooze' ? SNOOZE_MIN : 0;
    const snooze = event.notification.data && event.notification.data.snooze;
    if (min && snooze) targetUrl += `&min=${min}`;
    const check = event.notification.data && event.notification.data.check;
    const act = ['done', 'more', 'tomorrow', 'skip'].includes(event.action) ? event.action : null;
    if (check && act) targetUrl += `&act=${act}`;

    // Ghi lại TRƯỚC rồi mới mở/focus app, để trang nào mở lên cũng đọc được
    const saved = caches.open(CLICK_CACHE)
        .then((c) => c.put(scopedUrl('__notif-click'), new Response(JSON.stringify({ url: targetUrl, at: Date.now() }))))
        .catch(() => {});

    event.waitUntil(
        saved.then(() => self.clients.matchAll({ type: 'window', includeUncontrolled: true })).then((clientList) => {
            for (const client of clientList) {
                if (client.url.includes(CALENDAR_PAGE) && 'focus' in client) {
                    if (check) client.postMessage({ type: 'planner-end-check', check: { ...check, act } });
                    if (snooze) client.postMessage({ type: 'planner-snooze', snooze: { ...snooze, min } });
                    return client.focus();
                }
            }
            if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
        })
    );
});