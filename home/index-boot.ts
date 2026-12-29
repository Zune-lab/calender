// @ts-check
import { signOutAndClear, STORAGE_KEYS, lsSet, appUrl, readNotifClick, registerAppServiceWorker } from '../core/shared';
import { dash } from './index';
import { initDashboard } from './index-shell';
// ===== index-boot.js ===== nhảy tab vào Workspace + đăng ký Service Worker
// Tách ra từ index.js (giữ nguyên thứ tự nạp; xem thẻ <script> trong HTML).

// ==========================================
// CẦU NỐI NHẢY TAB TỪ DASHBOARD VÀO WORKSPACE
// ==========================================
window.goToTab = function(tabName) {
    lsSet(STORAGE_KEYS.targetTab, tabName);
    navigateWithFade(appUrl('calendar'));
};

window.logout = async () => {
    try {
        await signOutAndClear(dash.client);
    } catch (e: any) { console.warn('[Dashboard] Đăng xuất gặp lỗi (vẫn chuyển trang):', e && e.message); }
    navigateWithFade(appUrl('calendar'));
};

initDashboard();

// iOS có thể mở app vào trang chủ (start_url) dù bấm từ thông báo -> chuyển sang Workspace
const followNotifClick = () => [0, 800, 2500].forEach((ms) => setTimeout(async () => {
    if (!document.hidden && await readNotifClick(false)) location.replace(appUrl('calendar'));
}, ms));
followNotifClick();
document.addEventListener('visibilitychange', followNotifClick);

// ==========================================
// PWA: ĐĂNG KÝ SERVICE WORKER
// Cần thiết để trình duyệt cho phép "Cài đặt ứng dụng" (app chạy độc lập, có icon riêng,
// chỉ dùng được trên máy đã cài) và để nhận Push Notification thật (xem sw.js).
// ==========================================
if ('serviceWorker' in navigator) {
    window.addEventListener('load', registerAppServiceWorker);
}