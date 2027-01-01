// @ts-check
import { signOutAndClear, STORAGE_KEYS, lsSet, appUrl, readNotifClick, registerAppServiceWorker } from '../core/shared';
import { dash } from './index';
import { initDashboard } from './index-shell';
// ===== index-boot.js ===== nhảy tab vào Workspace + đăng ký Service Worker
// Tách ra từ index.ts.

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
    } catch (e: any) { console.warn('[Dashboard] Logout failed (still redirecting):', e && e.message); }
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

// Gắn sự kiện thay cho onclick="..." trong index.html.
// Uỷ quyền trên document: bắt được cả các phần tử được vẽ lại (list-item).
function handleHomeAction(target: EventTarget | null) {
    const el = (target as Element | null)?.closest<HTMLElement>('[data-tab], [data-widget], [data-href], [data-due], [data-action="logout"]');
    if (!el) return;
    const { tab, widget, href, action } = el.dataset;
    // Ô "Hạn trong 7 ngày": mở tab "Sắp tới hạn" ngay trên trang này
    if ('due' in el.dataset) document.querySelector<HTMLElement>('.widget-tabs [data-widget="2"]')?.click();
    else if (tab) window.goToTab(tab);
    else if (widget) window.switchWidget(Number(widget), el);
    else if (href) window.navigateWithFade(href);
    else if (action === 'logout') window.logout();
}
document.addEventListener('click', (e) => handleHomeAction(e.target));
document.addEventListener('keydown', (e) => {
    // Chỉ cho các nút giả (div role="button"); <button> thật đã tự phát click khi nhấn Enter.
    if (e.key === 'Enter' && (e.target as Element).matches('[role="button"]')) handleHomeAction(e.target);
});
