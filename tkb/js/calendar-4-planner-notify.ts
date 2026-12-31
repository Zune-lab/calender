// @ts-check
import { t } from '../../core/i18n';
import { sbClient, currentUser } from './calendar-1-core';
import { dayLabelVN, lsGet, STORAGE_KEYS, lsSet, registerAppServiceWorker, fmtLocalDate, daysBetweenDateStrings, getPriorityInfo, fmtMinutesHM } from '../../core/shared';
import { tkbState } from './calendar-0-state';
// Việc lặp chỉ lưu 1 dòng ở bảng plan_series. Đọc kế hoạch ngày (việc thật + các ngày bung ra từ luật) và sửa/tick xong/xoá 1 ngày
// đều gọi qua hàm RPC (view nằm ở schema `planner` nên không hiện trong danh sách bảng) — xem supabase/planner_series_single_row.sql
// và supabase/planner_hide_view.sql. plannerPlansRead() dùng chain .select/.eq/.gte như đọc bảng bình thường.
// Truyền (từ ngày, đến ngày) để DB chỉ bung việc lặp trong khoảng đó (xem supabase/planner_plans_range.sql); bỏ trống = cả cửa sổ mặc định.
export const plannerPlansRead = (/** @type {string=} */ from: any, /** @type {string=} */ to: any) => sbClient.rpc('planner_plans', from && to ? { p_from: from, p_to: to } : {});
export const plannerPlanUpdate = (id: number | string, patch: any) => sbClient.rpc('planner_plan_update', { p_id: id, p_patch: patch });
export const plannerPlanDelete = (id: number | string) => sbClient.rpc('planner_plan_delete', { p_id: id });
// ===== calendar-4-planner-notify.ts =====
// Phần 4/5 của calendar.js.
// Nội dung: hằng số Kế Hoạch Ngày (PLANNER_HOUR_PX, PRIORITY_LEVELS...), đăng ký thông báo
// đẩy (push), thông báo theo phút (checkUpcomingPlannerNotifications), thông báo theo hạn
// (checkUpcomingDeadlineNotifications). initDayPlanner() nằm ở file kế tiếp và dùng các
// hằng số/hàm khai báo trong file này.

// =========================================
// 8. KẾ HOẠCH NGÀY (DAY PLANNER) — XEM CẢ TUẦN
//    Kéo/vẽ trực tiếp trên từng cột ngày (Thứ 2 -> Chủ Nhật) để tạo việc.
//    Mỗi khối gắn với 1 ngày cụ thể (plan_date), lưu Supabase bảng "daily_plans".
// =========================================
export const PLANNER_HOUR_PX = 64;       // chiều cao 1 giờ trên lưới (px) — NGUỒN DUY NHẤT: được đẩy sang CSS qua biến --planner-hour-px ngay bên dưới
document.documentElement.style.setProperty('--planner-hour-px', PLANNER_HOUR_PX + 'px');
export const PLANNER_SNAP_MIN = 15;      // bước làm tròn khi kéo (phút)
export const PLANNER_MIN_DURATION = 15;  // độ dài tối thiểu 1 khối việc (phút)
export const PLANNER_COLORS = ['#6C9BFF', '#4C7DFF', '#FF7A93', '#F5528C', '#3FC1A9', '#1DA88A', '#FFAE63', '#FF8A3D', '#B18AF5', '#8C5CF2', '#5FCBEB', '#2FA9D6', '#F5CC5C', '#E8A33D', '#8FE3A8', '#E86C6C', '#C9A0FF', '#7FD3C6'];
// Tên thứ của 1 Date: dayLabelVN() (shared.ts) dùng quy ước 2..8 (8 = Chủ Nhật), Date.getDay() là 0..6.
export function plannerDayName(d: Date) { return dayLabelVN(d.getDay() === 0 ? 8 : d.getDay() + 1); }









// =========================================
// 8b. THÔNG BÁO CHO KẾ HOẠCH — 2 LỚP SONG SONG
//    Lớp 1 (LOCAL POLL): JS trong tab tự kiểm tra mỗi 30s -> phản hồi tức thì khi đang mở app.
//    Lớp 2 (PUSH THẬT): đăng ký Service Worker + Push Subscription, server (Supabase Edge
//    Function + pg_cron) sẽ bắn Web Push tới máy bạn -> nhận được kể cả khi tắt hẳn trình duyệt.
// =========================================
const PLANNER_NOTIF_POLL_MS = 30000;   // tần suất kiểm tra phía client (30s)
const PLANNER_DEADLINE_POLL_MS = 30 * 60 * 1000; // thông báo theo Hạn (ngày): 30 phút/lần
let plannerDeadlineTimer: any = null;

// MỤC 2: THỜI GIAN BÁO TRƯỚC CHO KẾ HOẠCH — GIỜ CÓ THỂ TỰ TÙY CHỈNH (Cài Đặt Workspace)
// Trước đây bị cố định cứng "const PLANNER_NOTIF_LEAD_MIN = 5". Giờ đọc từ localStorage, người
// dùng chọn ở Cài Đặt (savePlannerNotifLead), mặc định vẫn là 5 phút nếu chưa từng chọn.
export function getPlannerNotifLeadMin() {
    const v = parseInt(lsGet(STORAGE_KEYS.plannerNotifLeadMin) ?? '', 10);
    return Number.isFinite(v) && v > 0 ? v : 5;
}
window.savePlannerNotifLead = function(minutes) {
    lsSet(STORAGE_KEYS.plannerNotifLeadMin, minutes);
    plannerSyncLeadToServer(); // server là bên gửi push nền -> phải biết số phút bạn chọn (trước đây chỉ lưu trên máy nên luôn báo 5 phút)
};

// Đẩy số phút báo trước lên user_settings.notif_lead_min (Edge Function đọc cột này). Chỉ ghi cột này: upsert không đụng
// semester_start_date. Lỗi (offline...) bỏ qua — lần mở sau / lần bật thông báo sau sẽ đồng bộ lại.
async function plannerSyncLeadToServer() {
    try {
        if (typeof currentUser === 'undefined' || !currentUser || !sbClient) return;
        await sbClient.from('user_settings').upsert(
            { user_id: currentUser.id, notif_lead_min: getPlannerNotifLeadMin() }, { onConflict: 'user_id' });
    } catch (e) { /* ignore */ }
}

// Lúc mở app: số đã lưu trên server là bản đúng -> kéo về máy. Chỉ đẩy lên khi server chưa có mà máy này đã từng chọn,
// kẻo máy chưa chọn gì ghi đè mặc định 5 phút lên lựa chọn làm ở máy khác.
async function plannerPullLeadFromServer() {
    try {
        if (typeof currentUser === 'undefined' || !currentUser || !sbClient) return;
        const { data, error } = await sbClient.from('user_settings').select('notif_lead_min').eq('user_id', currentUser.id).maybeSingle();
        if (error) return;
        if (data && data.notif_lead_min > 0) lsSet(STORAGE_KEYS.plannerNotifLeadMin, data.notif_lead_min);
        else if (lsGet(STORAGE_KEYS.plannerNotifLeadMin)) await plannerSyncLeadToServer();
    } catch (e) { /* ignore */ }
}

// iPhone chỉ cho web push khi app được "Thêm vào Màn hình chính" và mở từ icon đó (iOS 16.4+).
function plannerIsIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function plannerIsStandalone() {
    return !!(navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches));
}

// Nút "Gửi thông báo thử": nhờ server gửi 1 push thật tới máy này -> kiểm tra cả chuỗi (đăng ký thiết bị, VAPID, Apple/Google push).
window.sendTestPush = async function() {
    const out = document.getElementById('planner-push-test-result');
    const btn = document.getElementById('planner-push-test-btn');
    const say = (m: any) => { if (out) out.innerText = m; };
    if (plannerIsIOS() && !plannerIsStandalone()) {
        say('On iPhone: tap Share → "Add to Home Screen", open the app FROM THAT ICON (not Safari) and turn notifications on there.');
        return;
    }
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !plannerNotifEnabled()) {
        say('Turn on the Notifications switch above first.');
        return;
    }
    if (btn) (btn as HTMLInputElement).disabled = true;
    say('Registering this device and sending a test...');
    try {
        const ok = await plannerSubscribePush(); // đảm bảo thiết bị này đã nằm trong push_subscriptions
        if (!ok) { say('Could not register this device for push (see Console). Turn the Notifications switch off and on again.'); return; }
        const { data, error } = await sbClient.functions.invoke('planner-push-cron', { body: { test: true } });
        if (error) {
            say('Could not reach the push server: ' + (error.message || error) + '. The "planner-push-cron" function may not be deployed (see supabase/push_setup.sql).');
        } else if (data && data.reason === 'no_subscription') {
            say('The server sees none of your devices. Turn the Notifications switch off and on again.');
        } else if (data && data.ok) {
            say('Sent. If nothing appears in a few seconds: iPhone Settings → Notifications → SGU Workspace → turn on "Allow Notifications".');
        } else if (data && data.errors && data.errors.some((c: any) => c === 401 || c === 403)) {
            say('Apple/Google rejected the VAPID key (code ' + data.errors.join(',') + '). Check that the VAPID_SUBJECT secret is a real email and the VAPID pair matches the public key in the app.');
        } else {
            say('Sending failed' + (data && data.errors ? ' (code ' + data.errors.join(',') + ')' : '') + '. Try turning the Notifications switch off and on again.');
        }
    } catch (e: any) {
        say('Error: ' + (e.message || e));
    } finally {
        if (btn) (btn as HTMLInputElement).disabled = false;
    }
};

// MỤC 3: 3 MỨC ĐỘ QUAN TRỌNG (PRIORITY_LEVELS + getPriorityInfo) giờ nằm ở shared.ts, dùng chung với Dashboard.
let plannerNotifTimer: any = null;
// TIẾNG CHUÔNG BÁO ĐÚNG GIỜ (giống báo thức/Google Calendar) — xem chi tiết ở mục "CHUÔNG BÁO
// ĐÚNG GIỜ" phía dưới. AudioContext phải được tạo/resume trong 1 cử chỉ bấm thật của người
// dùng thì mới phát được ở lần gọi sau (browser chặn tự phát âm thanh không do người dùng bấm).
let plannerAlarmAudioCtx: any = null;

// Khóa công khai VAPID — an toàn khi để lộ ở client (chỉ khóa RIÊNG TƯ mới cần giữ bí mật,
// khóa đó nằm trong Edge Function secrets, không xuất hiện ở đây).
const PLANNER_PUSH_VAPID_PUBLIC_KEY = 'BCXQlGtO9PuaFC_ywqPcqSViUWZ6h2c6z9Tk0NK-pPZ21KtPKgorTGcZ4bEDp6mSaNlHTcR5uljXFR03aRKG4E8';

// initPlannerNotifications() chạy lúc DOMContentLoaded, TRƯỚC khi phiên đăng nhập kịp khôi phục
// (currentUser còn null) -> trước đây đăng ký push lúc mở trang luôn lỗi "reading 'id' of null" (bị
// nuốt trong try/catch) và lần kiểm tra đầu tiên bị bỏ qua. Đợi tối đa ~10s cho tới khi có user.
export function plannerWaitForUser(timeoutMs = 10000) {
    return new Promise((resolve) => {
        if (currentUser) return resolve(true);
        const t0 = Date.now();
        const timer = setInterval(() => {
            if (currentUser) { clearInterval(timer); resolve(true); }
            else if (Date.now() - t0 > timeoutMs) { clearInterval(timer); resolve(false); }
        }, 250);
    });
}

// Hiện thông báo: ưu tiên qua Service Worker (bắt buộc trên Android Chrome / PWA iOS — `new Notification()`
// ném "Illegal constructor" ở đó nên trước đây thông báo cục bộ không bao giờ hiện trên điện thoại),
// lỗi/không có SW thì rơi về `new Notification()`.
async function plannerShowNotification(title: any, options: any) {
    options = { ...options, body: options.body && t(options.body), actions: options.actions?.map((a: any) => ({ ...a, title: t(a.title) })) };
    try {
        if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg && reg.showNotification) { await reg.showNotification(title, options); return true; }
        }
    } catch (e) { /* rơi xuống nhánh dưới */ }
    try { new Notification(title, { ...options, actions: undefined }); return true; } // constructor không nhận actions
    catch (e: any) { console.warn('[PlannerNotif] Could not show the notification:', e.message); return false; }
}

function plannerUrlBase64ToUint8Array(base64String: string) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    return Uint8Array.from([...rawData].map(c => c.charCodeAt(0)));
}

const plannerRegisterServiceWorker = registerAppServiceWorker; // shared.ts

async function plannerSubscribePush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
    if (!(await plannerWaitForUser())) return false;
    const reg = await plannerRegisterServiceWorker();
    if (!reg) return false;

    try {
        let sub = await reg.pushManager.getSubscription();
        // Đổi cặp khoá VAPID thì đăng ký CŨ (tạo bằng khoá cũ) bị push service từ chối. Phát hiện lệch khoá -> huỷ và đăng ký lại.
        if (sub && sub.options && sub.options.applicationServerKey) {
            const have = new Uint8Array(sub.options.applicationServerKey);
            const want = plannerUrlBase64ToUint8Array(PLANNER_PUSH_VAPID_PUBLIC_KEY);
            if (have.length !== want.length || have.some((b, i) => b !== want[i])) {
                try { await sbClient.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); } catch (e) { /* ignore */ }
                await sub.unsubscribe();
                sub = null;
            }
        }
        if (!sub) {
            sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: plannerUrlBase64ToUint8Array(PLANNER_PUSH_VAPID_PUBLIC_KEY),
            });
        }
        const json = sub.toJSON();
        const { error } = await sbClient.from('push_subscriptions').upsert({
            user_id: currentUser.id,
            endpoint: json.endpoint,
            p256dh: (json.keys as Record<string, string>).p256dh,
            auth: (json.keys as Record<string, string>).auth,
        }, { onConflict: 'endpoint' });
        if (error) { console.warn('[PlannerPush] Failed to save the subscription:', error.message); return false; }
        await plannerPullLeadFromServer();
        return true;
    } catch (e: any) {
        console.warn('[PlannerPush] Could not subscribe to push:', e.message);
        return false;
    }
}

async function plannerUnsubscribePush() {
    if (!('serviceWorker' in navigator)) return;
    try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) return;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
            await sbClient.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
            await sub.unsubscribe();
        }
    } catch (e: any) { console.warn('[PlannerPush] Failed to unsubscribe from push:', e.message); }
}

// Tạo (hoặc resume) AudioContext dùng cho chuông báo — gọi trong cử chỉ bấm của người dùng thì mới phát được.
function ensurePlannerAudioCtx() {
    try {
        if (!plannerAlarmAudioCtx) plannerAlarmAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
        else if (plannerAlarmAudioCtx.state === 'suspended') plannerAlarmAudioCtx.resume();
    } catch (e: any) { console.warn('[PlannerAlarm] The browser does not support Web Audio:', e.message); }
}

// Điều kiện để được phép bắn thông báo (trước đây chép nguyên 3 lần ở 3 hàm check*)
function plannerCanNotify() {
    return !!currentUser && plannerNotifEnabled() && typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

function plannerNotifEnabled() {
    return lsGet(STORAGE_KEYS.plannerNotifEnabled) === '1';
}

function plannerNotifStatusText() {
    if (typeof Notification === 'undefined') return 'This browser does not support notifications.';
    if (Notification.permission === 'denied') return 'Notifications are blocked. Turn them back on in your browser settings.';
    if (plannerIsIOS() && !plannerIsStandalone()) return 'On iPhone: tap Share → "Add to Home Screen", then open the app from that icon to get notifications while it is closed.';
    if (Notification.permission === 'granted' && plannerNotifEnabled()) return 'On. Planner reminders ' + getPlannerNotifLeadMin() + ' minutes early and on time, plus note and task due dates by priority. Sent by the server, so they arrive even when the app is closed.';
    return 'Off.';
}

function renderPlannerNotifStatus(customMessage?: string) {
    const el = document.getElementById('planner-notif-status');
    if (el) el.innerText = customMessage || plannerNotifStatusText();
}

export function initPlannerNotifications() {
    const toggle = document.getElementById('planner-notif-toggle');
    if (!toggle) return;

    const supported = typeof Notification !== 'undefined';
    if (!supported) {
        (toggle as HTMLInputElement).disabled = true;
        renderPlannerNotifStatus();
        return;
    }

    (toggle as HTMLInputElement).checked = plannerNotifEnabled() && Notification.permission === 'granted';
    renderPlannerNotifStatus();

    toggle.addEventListener('change', async function () {
        if ((this as HTMLInputElement).checked) {
            // FIX: nhiều trình duyệt CHẶN hộp thoại xin quyền Notification khi trang đang chạy
            // trong iframe (vd khung xem trước nhúng của VS Code/editor) -> requestPermission()
            // ném lỗi hoặc treo im lặng, khiến toggle bật lên rồi tự bật lại về OFF ngay lập tức,
            // nhìn giống như "không bật được". Bọc try/catch để bắt đúng trường hợp này và báo rõ.
            if (window.self !== window.top) {
                (this as HTMLInputElement).checked = false;
                renderPlannerNotifStatus('Notification permission cannot be requested inside an embedded preview (iframe). Open this page in a normal browser tab (not through VS Code or an editor) and turn it on again.');
                return;
            }
            try {
                let perm = Notification.permission;
                if (perm === 'default') {
                    perm = await Notification.requestPermission();
                }
                if (perm === 'granted') {
                    lsSet(STORAGE_KEYS.plannerNotifEnabled, '1');
                    // Tạo AudioContext NGAY TRONG cử chỉ bấm này (bắt buộc — trình duyệt chặn phát
                    // âm thanh không do người dùng chủ động bấm). Giữ lại để tái dùng lúc chuông
                    // reo sau này, dù lúc đó chỉ chạy từ setInterval (không có cử chỉ bấm mới).
                    ensurePlannerAudioCtx();
                    startPlannerNotifPolling();
                    await plannerSubscribePush(); // đăng ký nhận Push thật từ server (chạy nền được)
                    // Thông báo xác nhận nhẹ để người dùng biết đã bật thành công
                    // Qua plannerShowNotification (Service Worker): `new Notification()` ném "Illegal constructor"
                    // trên Android Chrome/PWA iOS -> rơi vào catch bên dưới và công tắc tự tắt dù đã được cấp quyền.
                    plannerShowNotification(t('Notifications on'), { body: 'You will be reminded ' + getPlannerNotifLeadMin() + ' minutes before daily planner tasks, and about note and task due dates by priority, even when the browser is closed.' });
                } else {
                    (this as HTMLInputElement).checked = false;
                    lsSet(STORAGE_KEYS.plannerNotifEnabled, '0');
                }
            } catch (e: any) {
                (this as HTMLInputElement).checked = false;
                lsSet(STORAGE_KEYS.plannerNotifEnabled, '0');
                renderPlannerNotifStatus('Could not request notification permission: ' + e.message + ' (try a normal browser tab instead of an embedded preview)');
                return;
            }
        } else {
            lsSet(STORAGE_KEYS.plannerNotifEnabled, '0');
            stopPlannerNotifPolling();
            await plannerUnsubscribePush();
        }
        renderPlannerNotifStatus();
    });

    // Nếu trước đó người dùng đã bật và quyền vẫn còn -> tự chạy lại poll + đảm bảo push
    // subscription vẫn còn hiệu lực ngay khi mở app, không cần bật tay lại mỗi lần.
    if (plannerNotifEnabled() && Notification.permission === 'granted') {
        startPlannerNotifPolling();
        plannerSubscribePush();
        // Lần này KHÔNG có cử chỉ bấm mới (trang vừa tải lại) -> AudioContext tạo ra sẽ ở trạng
        // thái "suspended" (bị khoá). Lắng nghe cú click ĐẦU TIÊN bất kỳ ở đâu trên trang (mở
        // modal, đổi tab, v.v.) để âm thầm resume() ngay khi có cơ hội, không cần người dùng
        // phải bật/tắt lại thông báo mới có chuông.
        ensurePlannerAudioCtx(); // lỗi/không hỗ trợ -> bỏ qua, chuông không phát nhưng thông báo chữ vẫn chạy
        const unlockPlannerAlarm = () => {
            if (plannerAlarmAudioCtx && plannerAlarmAudioCtx.state === 'suspended') plannerAlarmAudioCtx.resume();
        };
        document.addEventListener('click', unlockPlannerAlarm, { once: true });
        document.addEventListener('keydown', unlockPlannerAlarm, { once: true });
    }
}

function startPlannerNotifPolling() {
    if (plannerNotifTimer) return; // đã chạy rồi, tránh chạy trùng nhiều interval
    // kiểm tra ngay 1 lần (đợi có user, không bỏ qua rồi chờ thêm 30s như trước)
    plannerWaitForUser().then((ok) => {
        if (!ok || !plannerNotifTimer) return;
        checkTodayPlannerBlocks();
        checkUpcomingDeadlineNotifications(); // MỤC 3: thông báo theo Hạn (ngày)
    });
    plannerNotifTimer = setInterval(checkTodayPlannerBlocks, PLANNER_NOTIF_POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkTodayPlannerBlocks(); }); // quay lại tab: kiểm tra bù ngay
    // Thông báo theo HẠN (ngày) chỉ cần kiểm tra thưa: mỗi key chỉ bắn 1 lần/ngày, trước đây 2 truy vấn
    // Supabase mỗi 30 giây (~5.700 lượt/ngày/tab) cho kết quả gần như không đổi.
    plannerDeadlineTimer = setInterval(checkUpcomingDeadlineNotifications, PLANNER_DEADLINE_POLL_MS);
}

// GỘP 2 HÀM (báo trước N phút + chuông báo đúng giờ) VỀ CHUNG 1 LẦN QUERY DUY NHẤT: cả hai vốn
// đọc CÙNG bảng daily_plans với CÙNG điều kiện lọc (user_id + plan_date hôm nay), chỉ khác nhau
// ở LOGIC xử lý sau khi có dữ liệu — tách riêng thành 2 lần gọi Supabase mỗi 30 giây là dư thừa
// không cần thiết. Query 1 lần ở đây, rồi truyền thẳng data cho cả 2 hàm logic bên dưới.
async function checkTodayPlannerBlocks() {
    if (!plannerCanNotify()) return;
    // Tab đang ẩn: server (planner-push-cron) đã gửi push nên không hỏi database mỗi 30 giây vô ích
    if (document.hidden) return;

    const todayStr = fmtLocalDate(new Date());
    const { data, error } = await plannerPlansRead(todayStr, todayStr)
        .select('id, title, start_min, end_min, is_done, notify_lead_min')
        .eq('user_id', currentUser.id)
        .eq('plan_date', todayStr);
    if (error || !data) return;

    checkUpcomingPlannerNotifications(data, todayStr); // 1 hàm duy nhất lo cả "nhắc trước" lẫn "đúng giờ"
}

function stopPlannerNotifPolling() {
    if (plannerNotifTimer) { clearInterval(plannerNotifTimer); plannerNotifTimer = null; }
    if (plannerDeadlineTimer) { clearInterval(plannerDeadlineTimer); plannerDeadlineTimer = null; }
}

// Tập id "đã báo" lưu localStorage — trước đây có 3 cặp hàm load/save gần như y hệt nhau.
// keepKey(key, todayStr) quyết định mốc nào còn thuộc HÔM NAY (giữ lại), phần còn lại bị bỏ để không phình mãi.
function loadIdSet(storageKey: string) {
    try { return new Set(JSON.parse(lsGet(storageKey) || '[]')); }
    catch (e) { return new Set(); }
}
function saveIdSet(storageKey: string, set: any, keepKey: (key: string, todayStr: string) => any) {
    const todayStr = fmtLocalDate(new Date());
    if (!lsSet(storageKey, JSON.stringify([...set].filter((k) => keepKey(k, todayStr))))) console.warn('[Notif] Could not save the sent reminders (storage full or blocked).');
}
const startsWithToday = (key: string, todayStr: string) => key.startsWith(todayStr + '_');
// Mốc báo Hạn có dạng detail_<ngày hạn>_<id>_<lead|due> / plan_<ngày>_<id>_lead: giữ tới khi ngày hạn qua (trước đây key chứa NGÀY HÔM NAY
// nên mỗi ngày trong cửa sổ báo trước lại bắn thêm 1 lần).
const notPastDue = (key: string, todayStr: string) => { const m = key.match(/_(\d{4}-\d{2}-\d{2})_/); return !m || m[1] >= todayStr; };
function plannerNotifiedSet() { return loadIdSet(STORAGE_KEYS.plannerNotifiedIds); }
function plannerSaveNotifiedSet(set: any) { saveIdSet(STORAGE_KEYS.plannerNotifiedIds, set, startsWithToday); }
function plannerAlarmFiredSet() { return loadIdSet(STORAGE_KEYS.plannerAlarmFiredIds); }
function plannerSaveAlarmFiredSet(set: any) { saveIdSet(STORAGE_KEYS.plannerAlarmFiredIds, set, startsWithToday); }
function deadlineNotifiedSet() { return loadIdSet(STORAGE_KEYS.deadlineNotifiedIds); }
function deadlineSaveNotifiedSet(set: any) { saveIdSet(STORAGE_KEYS.deadlineNotifiedIds, set, notPastDue); }

// =========================================
// CHUÔNG BÁO ĐÚNG GIỜ (giống báo thức/Google Calendar) — TÁCH RIÊNG khỏi thông báo "báo trước
// N phút" ở checkUpcomingPlannerNotifications() phía dưới, vì đó là 2 khái niệm khác nhau:
//   - "Báo trước N phút" (đã có từ trước): 1 thông báo CHỮ im lặng, bắn sớm trong khoảng
//     [0, N phút] TRƯỚC giờ bắt đầu, chỉ bắn ĐÚNG 1 LẦN mỗi việc/ngày.
//   - "Chuông báo đúng giờ" (MỚI): phát tiếng chuông + thông báo riêng, bắn đúng lúc GIỜ THẬT
//     đã điểm (không phải trước đó), y như báo thức thật.
// Dùng bộ nhớ đã lưu (plannerAlarmFiredIds) riêng, không dùng chung set với "báo trước N phút"
// ở trên, để 2 cơ chế không đụng/chặn lẫn nhau.
// GIỚI HẠN: chuông chỉ phát được khi TAB ĐANG MỞ (kể cả chạy nền, không cần đang xem trang này)
// vì Web Audio API cần trình duyệt đang chạy để phát âm thanh tuỳ chỉnh. Khi tắt hẳn trình
// duyệt, vẫn nhận được thông báo hệ thống qua Push (sw.js) như bình thường, kèm âm thanh mặc
// định của hệ điều hành (không tuỳ biến được vì đó là giới hạn chung của Web Push, không phải
// thiếu sót ở đây).
// =========================================
// Phát 3 tiếng "tinh" ngắn liên tiếp bằng Web Audio (không cần file âm thanh ngoài nào).
function playPlannerAlarmSound() {
    if (!plannerAlarmAudioCtx) return;
    if (plannerAlarmAudioCtx.state === 'suspended') plannerAlarmAudioCtx.resume();
    const ctx = plannerAlarmAudioCtx;
    [0, 0.35, 0.7].forEach(offset => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880; // note A5 — âm "tinh" quen thuộc kiểu chuông báo
        const t0 = ctx.currentTime + offset;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.35, t0 + 0.02);   // vào nhanh
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28); // tắt dần, tránh tiếng "tách" khó chịu
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.3);
    });
}

export function plannerClearNotifiedFor(dateStr: string, id: number | string) {
    const set = plannerNotifiedSet();
    if (set.delete(`${dateStr}_${id}`)) plannerSaveNotifiedSet(set);
    // Dời giờ/hoãn việc phải cho phép CHUÔNG ĐÚNG GIỜ reo lại ở giờ mới (trước đây chỉ xoá mốc "báo
    // trước", chuông đã reo rồi thì hoãn sang giờ khác vẫn im lặng).
    const alarmSet = plannerAlarmFiredSet();
    if (alarmSet.delete(`${dateStr}_${id}`)) plannerSaveAlarmFiredSet(alarmSet);
}

// MỖI VIỆC CHỈ CÓ 1 THÔNG BÁO TẠI MỖI THỜI ĐIỂM (giống Google Calendar): 1 lần "nhắc trước N phút" rồi 1 lần "đúng giờ".
// Cả hai dùng CHUNG 1 tag (evt_<ngày>_<id>) nên lần sau thay thế lần trước trong khay thông báo thay vì chất đống; cùng tag với
// push từ server nên máy nào nhận cả hai nguồn vẫn chỉ thấy 1 thông báo. Nếu cả hai mốc cùng đến hạn (mở app trễ) thì chỉ báo mốc
// mới nhất (đúng giờ) — không báo mốc cũ đã qua.
export async function checkUpcomingPlannerNotifications(data?: any, todayStr?: string) {
    if (!plannerCanNotify()) return;

    const now = new Date();
    // Một số nơi gọi không kèm data (vừa đăng nhập, vừa lưu 1 việc) -> tự query lấy.
    if (!data) {
        todayStr = fmtLocalDate(now);
        const { data: fetched, error } = await plannerPlansRead(todayStr, todayStr)
            .select('id, title, start_min, end_min, is_done, notify_lead_min')
            .eq('user_id', currentUser.id)
            .eq('plan_date', todayStr);
        if (error || !fetched) return;
        data = fetched;
    }
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const defaultLead = getPlannerNotifLeadMin();

    const notified = plannerNotifiedSet();   // mốc "nhắc trước" đã xử lý
    const fired = plannerAlarmFiredSet();    // mốc "đúng giờ" đã xử lý
    let changed = false;

    // Cùng tag nên đè lên thông báo từ server: phải mang đủ nút "Hoãn" + dữ liệu như sw.js
    const snoozeOptions = (id: number | string) => ({
        data: { snooze: { id, date: todayStr }, url: `${location.origin}${location.pathname}?snooze=${encodeURIComponent(id)}&date=${todayStr}` },
        actions: [{ action: 'snooze', title: 'Snooze 10 min' }],
    });

    data.forEach((b: any) => {
        if (b.is_done) return; // đã xong thì khỏi báo
        const minsUntil = b.start_min - nowMin;
        const lead = b.notify_lead_min ?? defaultLead; // việc có đặt riêng thì dùng số riêng
        const key = `${todayStr}_${b.id}`;
        const title = b.title || 'Untitled task';
        const tag = `evt_${key}`;

        if (minsUntil <= 0 && minsUntil >= -5 && !fired.has(key)) {
            // Đúng giờ (cho trễ tối đa 5 phút vì tab nền bị giãn timer). Đánh dấu luôn mốc nhắc trước: không bao giờ báo "còn N phút" sau giờ bắt đầu.
            plannerShowNotification('⏰ Time for: ' + title, { body: `Starts at ${plannerFmtHM(b.start_min)}`, tag, requireInteraction: true, ...snoozeOptions(b.id) });
            playPlannerAlarmSound();
            fired.add(key); notified.add(key);
            changed = true;
        } else if (minsUntil > 0 && minsUntil <= lead && !notified.has(key)) {
            plannerShowNotification(title, { body: `In ${minsUntil} minutes, starts at ${plannerFmtHM(b.start_min)}`, tag, ...snoozeOptions(b.id) });
            notified.add(key);
            changed = true;
        } else if (minsUntil < -5 && !notified.has(key)) {
            notified.add(key); fired.add(key); // đã quá hạn báo: chỉ đánh dấu, không báo bù
            changed = true;
        }
    });

    if (changed) { plannerSaveNotifiedSet(notified); plannerSaveAlarmFiredSet(fired); }
}

// =========================================
// MỤC 3: THÔNG BÁO THEO "HẠN" (NGÀY) DỰA TRÊN MỨC ƯU TIÊN — chỉ cho Ghi chú/Công việc có đặt Hạn
// Khác với checkUpcomingPlannerNotifications (báo theo PHÚT, cho việc có giờ cụ thể hôm nay),
// hàm này báo theo NGÀY — áp dụng cho: (1) Ghi chú/Công việc có đặt "Hạn" (subject_details.due_date),
// và (2) việc trong Kế Hoạch Ngày (daily_plans, dùng plan_date làm "hạn"). Số ngày báo trước tuỳ
// theo mức ưu tiên (PRIORITY_LEVELS.leadDays: quan trọng=7, bình thường=5, không quan trọng lắm=3).
// Dùng CHUNG kênh thông báo (Notification API) và điều kiện bật/tắt với Kế Hoạch (plannerNotifEnabled()).
// =========================================
async function checkUpcomingDeadlineNotifications() {
    if (!plannerCanNotify()) return;

    const todayStr = fmtLocalDate(new Date());
    const notified = deadlineNotifiedSet();
    let changed = false;

    // (1) Ghi chú / Công việc có đặt Hạn
    const { data: details, error: detailsErr } = await sbClient.from('subject_details')
        .select('id, content, type, due_date, priority')
        .eq('user_id', currentUser.id)
        .eq('status', 'upcoming')
        .not('due_date', 'is', null);

    if (!detailsErr && details) {
        details.forEach((item: any) => {
            const daysUntil = daysBetweenDateStrings(todayStr, item.due_date);
            const leadDays = getPriorityInfo(item.priority).leadDays;
            // 2 mốc / mục: 1 lần khi VÀO cửa sổ báo trước (lead) và 1 lần đúng ngày hạn (due) — không báo lại mỗi ngày.
            const stage = daysUntil === 0 ? 'due' : 'lead';
            const key = `detail_${item.due_date}_${item.id}_${stage}`;
            if (daysUntil >= 0 && daysUntil <= leadDays && !notified.has(key)) {
                const label = item.type === 'task' ? 'Task' : 'Note';
                const body = daysUntil === 0
                    ? `Due today! (${getPriorityInfo(item.priority).label})`
                    : `${daysUntil} days until due: ${getPriorityInfo(item.priority).label}`;
                plannerShowNotification(`${label}: ${item.content || '(no content)'}`, { body, tag: key });
                notified.add(key);
                changed = true;
            }
        });
    }

    // Việc trong Kế Hoạch Ngày KHÔNG còn báo "Còn N ngày nữa": việc có giờ chỉ nhắc trước N phút + đúng giờ (như Google Calendar).

    if (changed) deadlineSaveNotifiedSet(notified);
}

export function plannerGetMonday(date: any) {
    const d = new Date(date);
    const day = d.getDay(); // 0=CN ... 6=T7
    const diff = (day === 0 ? -6 : 1 - day);
    d.setDate(d.getDate() + diff);
    d.setHours(0, 0, 0, 0);
    return d;
}
tkbState.plannerWeekStart = plannerGetMonday(new Date());
export const plannerFmtHM = fmtMinutesHM; // shared.ts
export function plannerIsSameDate(a: Date, b: Date) { return fmtLocalDate(a) === fmtLocalDate(b); }
export function plannerSnap(min: number) { return Math.round(min / PLANNER_SNAP_MIN) * PLANNER_SNAP_MIN; }
export function plannerPxToMin(px: number) { return Math.max(0, Math.min(1440, (px / PLANNER_HOUR_PX) * 60)); }
// plannerEscapeText() đã bị xóa (dùng đúng escapeHtml() ở shared.ts thay thế) — trước đây file
// này tự viết lại 1 bản escape HTML riêng (qua trick innerText -> innerHTML) làm CÙNG một việc
// escapeHtml() đã làm, chỉ khác cách triển khai. 2 bản riêng biệt dễ lệch nhau nếu sau này chỉ
// sửa đúng 1 chỗ (y hệt lý do escapeHtml/parseVNExamDate/ACCENT_POOL... đã được gom về shared.ts
// trước đó). shared.ts được nạp TRƯỚC mọi file calendar-*.js trong calendar.html nên escapeHtml()
// luôn có sẵn ở đây.
export function plannerWeekDates() {
    const arr: any[] = [];
    for (let i = 0; i < 7; i++) {
        const d = new Date(tkbState.plannerWeekStart);
        d.setDate(d.getDate() + i);
        arr.push(d);
    }
    return arr;
}