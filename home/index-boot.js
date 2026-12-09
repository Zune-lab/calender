// @ts-check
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
        if (dashClient) {
            await removePushSubscriptionFor(dashClient); // trước signOut, khi còn quyền xoá dòng subscription
            await dashClient.auth.signOut();
        }
    } catch (e) { console.warn('[Dashboard] Đăng xuất gặp lỗi (vẫn chuyển trang):', e && e.message); }
    OfflineStore.clear(); // xoá bản sao dữ liệu offline của tài khoản này khỏi thiết bị
    navigateWithFade(appUrl('calendar'));
};

initDashboard();

// ==========================================
// PWA: ĐĂNG KÝ SERVICE WORKER
// Cần thiết để trình duyệt cho phép "Cài đặt ứng dụng" (app chạy độc lập, có icon riêng,
// chỉ dùng được trên máy đã cài) và để nhận Push Notification thật (xem sw.js).
// ==========================================
if ('serviceWorker' in navigator) {
    window.addEventListener('load', registerAppServiceWorker);
}