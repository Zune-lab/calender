import { STORAGE_KEYS, lsGet } from './shared';
// Giao diện: màu nhấn, sáng/tối, màu thanh trạng thái (tách từ shared.ts, nạp NGAY SAU shared.ts)
// ---------------------------------------------------------
// MÀU ACCENT HỆ THỐNG — dùng chung cho index.ts (Dashboard), tkb/calendar.js (khi ở
// trạng thái chưa/đã hết lịch) và profile/profile.ts (avatar accent).
// Trước đây MỖI file có 1 bản ACCENT_POOL + hashStringToIndex() RIÊNG (dễ lệch nếu chỉ sửa
// 1 chỗ) -> gộp về đây làm nguồn DUY NHẤT.
//
// Mặc định: hash ổn định theo user ID (cùng tài khoản luôn ra cùng màu, khỏi cần lưu DB).
// Người dùng có thể tự chọn màu khác ở tab Cài Đặt (tkb/calendar.html) -> lưu vào
// localStorage 'customAccent' (giống cơ chế customBg/subjectCustomColors đã có sẵn),
// khi đó màu tự chọn sẽ được ưu tiên áp dụng ở CẢ 3 trang.
// ---------------------------------------------------------
export const ACCENT_POOL = ['#FF3366', '#00C9FF', '#7c3aed', '#11998e', '#FDBB2D', '#22C1C3', '#E100FF', '#92FE9D', '#0A84FF', '#f97316'];

export function hashStringToIndex(str: string, arrayLength: number) {
    if (!str) return 0;
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return hash % arrayLength;
}

export function getSavedAccentColor() {
    try { return localStorage.getItem(STORAGE_KEYS.customAccent) || null; } catch (e) { return null; }
}

export function setSavedAccentColor(hex: string) {
    try { localStorage.setItem(STORAGE_KEYS.customAccent, hex); } catch (e: any) { console.warn('[Accent] Could not save the color (storage full?):', e.message); }
}

export function clearSavedAccentColor() {
    try { localStorage.removeItem(STORAGE_KEYS.customAccent); } catch (e) {}
}

// Màu accent cuối cùng cho 1 user: ưu tiên màu tự chọn đã lưu (nếu có), nếu chưa
// từng đổi thì rơi về hash ổn định theo userId trong ACCENT_POOL mặc định.
export function resolveAccentForUser(userId: string) {
    return getSavedAccentColor() || ACCENT_POOL[hashStringToIndex(userId, ACCENT_POOL.length)];
}

// ---------------------------------------------------------
// THEME (SÁNG/TỐI) — đọc localStorage('theme') và bật/tắt class 'light-mode' trên <body>.
// Trước đây index.ts và profile.ts mỗi nơi tự viết lại y hệt đoạn if/else này (calendar.js
// còn có thêm phần ghi + toggle UI riêng ở tab Cài Đặt nên vẫn giữ lại phần đó ở calendar.js,
// chỉ dùng chung hàm này cho phần ĐỌC/ÁP DỤNG lúc khởi trang).
// Trả về true/false (đang ở light-mode hay không) để nơi gọi tự đồng bộ UI riêng nếu cần
// (vd: checkbox toggle ở trang Cài Đặt).
// ---------------------------------------------------------
export function applyTheme() {
    // MẶC ĐỊNH LIGHT MODE: trước đây chưa lưu gì trong localStorage thì rơi về dark (so sánh
    // === 'light' fail khi giá trị là null) -> đổi lại: chỉ khi người dùng ĐÃ TỪNG tự chọn dark
    // (lưu rõ 'dark') thì mới tắt light-mode, còn lại (kể cả chưa từng chọn gì) mặc định sáng.
    //
    // HỖ TRỢ THÊM GIÁ TRỊ 'system': khi người dùng bật "Theo giao diện hệ thống" ở tab Cài Đặt,
    // localStorage('theme') lưu đúng chuỗi 'system' thay vì 'light'/'dark' -> đọc thẳng theme
    // hiện tại của HĐH qua matchMedia('(prefers-color-scheme: dark)') mỗi lần hàm này chạy.
    const isLight = getIsLightForCurrentThemeSetting();
    document.body.classList.toggle('light-mode', isLight);
    syncStatusBarArea(); // vùng trên cùng (status bar) đổi theo chế độ sáng/tối
    return isLight;
}

export function getIsLightForCurrentThemeSetting() {
    let saved: any = null;
    try { saved = localStorage.getItem(STORAGE_KEYS.theme); } catch (e) { /* localStorage bị chặn (chế độ riêng tư...) -> mặc định sáng */ }
    if (saved === 'system') {
        return !(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    }
    return saved !== 'dark';
}

// Khi đang ở chế độ 'system' mà người dùng đổi theme của HĐH/trình duyệt NGAY LÚC app đang mở
// (không cần tải lại trang) -> tự áp lại theme + bắn sự kiện 'themeChanged' để trang nào có UI
// riêng cần đồng bộ (vd. công tắc Sáng/Tối ở tab Cài Đặt của calendar.js) tự cập nhật theo.
// addEventListener('change') là API chuẩn hiện đại; addListener() là fallback cho trình duyệt
// cũ hơn (đã bị deprecated nhưng vẫn còn 1 số WebView cũ chỉ hỗ trợ bản này).
if (window.matchMedia) {
    const _systemThemeMql = window.matchMedia('(prefers-color-scheme: dark)');
    const _onSystemThemeChange = function () {
        if (lsGet(STORAGE_KEYS.theme) === 'system') {
            const isLight = applyTheme();
            window.dispatchEvent(new CustomEvent('themeChanged', { detail: { isLight } }));
        }
    };
    if (_systemThemeMql.addEventListener) _systemThemeMql.addEventListener('change', _onSystemThemeChange);
    else if (_systemThemeMql.addListener) _systemThemeMql.addListener(_onSystemThemeChange);
}

// ---------------------------------------------------------
// VÙNG TRÊN CÙNG (thanh trạng thái / tai thỏ trên iPhone) — NGUỒN DUY NHẤT cho cả 3 trang.
// Thanh trạng thái để "default" (iOS tự tô, không phủ dải mờ): màu lấy theo <html> và theme-color, nên
// cập nhật cả 2 theo ảnh nền để thanh liền màu với trang.
// Hàm này chỉ lo phần màu: theme-color + màu nền <html> theo chế độ sáng/tối, rồi theo MÀU TRUNG BÌNH dải trên cùng của
// ảnh nền tuỳ chỉnh nếu có (bg-sync.ts -> measureImageStats) để lúc ảnh chưa tải / khi kéo giãn vẫn liền màu với ảnh.
// KHÔNG còn lớp mờ riêng đè lên thanh trạng thái (lớp đó chính là "mảng" lạ ở trên).
// ---------------------------------------------------------
export const STATUS_BAR_THEME_COLOR = { dark: '#08090c', light: '#e2e8f0' }; // = --bg-color của 3 trang (manifest dùng #08090c)
let _statusBarSeq = 0; // yêu cầu đo ảnh cũ bị bỏ khi đã có yêu cầu mới (đổi ảnh/đổi theme liên tục)

export function setThemeColorMeta(color: string) {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute('name', 'theme-color');
        document.head.appendChild(meta);
    }
    if (meta.getAttribute('content') !== color) meta.setAttribute('content', color);
}

// iOS (status bar "default") tô thanh trạng thái theo màu nền <body>, nên phải gán cả <body> lẫn <html>.
// '' = trả về màu trong CSS. 'important' để thắng rule nền của chế độ sáng/tối.
export function setPageBaseColor(color: string) {
    [document.documentElement, document.body].forEach((el) => {
        if (color) el.style.setProperty('background-color', color, 'important');
        else el.style.removeProperty('background-color');
    });
}

// URL ảnh nền đang áp trên <body> (computed style có thể có NHIỀU lớp: gradient + url ảnh; lấy url() CUỐI CÙNG), hoặc null.
// Dùng chung cho tính độ tương phản topbar ở TKB và Hồ sơ (trước đây mỗi nơi tự bóc bằng regex riêng).
export function bodyBackgroundImageUrl() {
    const matches = [...getComputedStyle(document.body).backgroundImage.matchAll(/url\((['"]?)(.*?)\1\)/g)];
    return matches.length ? matches[matches.length - 1][2] : null;
}

export function syncStatusBarArea() {
    if (!document.body) { document.addEventListener('DOMContentLoaded', syncStatusBarArea, { once: true }); return; }
    const isLight = document.body.classList.contains('light-mode');
    const bgUrl = lsGet(STORAGE_KEYS.customBg);
    const seq = ++_statusBarSeq;

    setThemeColorMeta(isLight ? STATUS_BAR_THEME_COLOR.light : STATUS_BAR_THEME_COLOR.dark);
    // Không có ảnh nền tuỳ chỉnh: trả màu nền về CSS (tối/sáng theo theme).
    if (!bgUrl) setPageBaseColor('');

    if (bgUrl && typeof window.measureImageStats === 'function') {
        window.measureImageStats(bgUrl, 0.06).then((st) => { // 6% trên cùng của ảnh = đúng phần nằm dưới thanh trạng thái
            if (seq !== _statusBarSeq || !st) return;
            const c = 'rgb(' + st.r + ', ' + st.g + ', ' + st.b + ')';
            setThemeColorMeta(c);
            setPageBaseColor(c);
        });
    }
}
window.addEventListener('customBackgroundChange', syncStatusBarArea); // bg-sync.ts: đổi/xoá ảnh nền
window.addEventListener('themeChanged', syncStatusBarArea);
// KHÔNG gọi ngay: STORAGE_KEYS (const, khai báo phía dưới file này) chưa khởi tạo lúc đoạn này chạy -> đợi hết lượt nạp script.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', syncStatusBarArea, { once: true });
else setTimeout(syncStatusBarArea, 0);

// Đổi theme thủ công (calendar-1 trước đây tự ghi class + localStorage ở 3 chỗ)
export function setThemePreference(value: 'light' | 'dark' | 'system') { // 'light' | 'dark' | 'system'
    try { localStorage.setItem(STORAGE_KEYS.theme, value); } catch (e) {}
    return refreshTheme();
}

// Áp lại theme và báo cho phần UI tính màu bằng JS (tint TKB, màu accent hồ sơ) khi sáng/tối thật sự đổi
export function refreshTheme() {
    const wasLight = document.body.classList.contains('light-mode');
    const isLight = applyTheme();
    if (wasLight !== isLight) window.dispatchEvent(new CustomEvent('themeChanged', { detail: { isLight } }));
    return isLight;
}
// Đổi theme ở tab khác, hoặc quay lại bằng nút Back (bfcache giữ nguyên class cũ)
window.addEventListener('storage', (e) => { if (e.key === STORAGE_KEYS.theme || e.key === null) refreshTheme(); });
window.addEventListener('pageshow', (e) => { if (e.persisted) refreshTheme(); });
