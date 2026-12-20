// @ts-check
// Việc lặp chỉ lưu 1 dòng ở bảng plan_series. Đọc kế hoạch ngày (việc thật + các ngày bung ra từ luật) và sửa/tick xong/xoá 1 ngày
// đều gọi qua hàm RPC (view nằm ở schema `planner` nên không hiện trong danh sách bảng) — xem supabase/planner_series_single_row.sql
// và supabase/planner_hide_view.sql. plannerPlansRead() dùng chain .select/.eq/.gte như đọc bảng bình thường.
// Truyền (từ ngày, đến ngày) để DB chỉ bung việc lặp trong khoảng đó (xem supabase/planner_plans_range.sql); bỏ trống = cả cửa sổ mặc định.
const plannerPlansRead = (/** @type {string=} */ from, /** @type {string=} */ to) => sbClient.rpc('planner_plans', from && to ? { p_from: from, p_to: to } : {});
const plannerPlanUpdate = (id, patch) => sbClient.rpc('planner_plan_update', { p_id: id, p_patch: patch });
const plannerPlanDelete = (id) => sbClient.rpc('planner_plan_delete', { p_id: id });
// ===== calendar-4-planner-notify.js =====
// Phần 4/5 của calendar.js. Nạp SAU calendar-3-personalization.js.
// Nội dung: hằng số Kế Hoạch Ngày (PLANNER_HOUR_PX, PRIORITY_LEVELS...), đăng ký thông báo
// đẩy (push), thông báo theo phút (checkUpcomingPlannerNotifications), thông báo theo hạn
// (checkUpcomingDeadlineNotifications). initDayPlanner() nằm ở file kế tiếp và dùng các
// hằng số/hàm khai báo trong file này.

// =========================================
// 8. KẾ HOẠCH NGÀY (DAY PLANNER) — XEM CẢ TUẦN
//    Kéo/vẽ trực tiếp trên từng cột ngày (Thứ 2 -> Chủ Nhật) để tạo việc.
//    Mỗi khối gắn với 1 ngày cụ thể (plan_date), lưu Supabase bảng "daily_plans".
// =========================================
const PLANNER_HOUR_PX = 64;       // chiều cao 1 giờ trên lưới (px) — NGUỒN DUY NHẤT: được đẩy sang CSS qua biến --planner-hour-px ngay bên dưới
document.documentElement.style.setProperty('--planner-hour-px', PLANNER_HOUR_PX + 'px');
const PLANNER_SNAP_MIN = 15;      // bước làm tròn khi kéo (phút)
const PLANNER_MIN_DURATION = 15;  // độ dài tối thiểu 1 khối việc (phút)
const PLANNER_COLORS = ['#6C9BFF', '#4C7DFF', '#FF7A93', '#F5528C', '#3FC1A9', '#1DA88A', '#FFAE63', '#FF8A3D', '#B18AF5', '#8C5CF2', '#5FCBEB', '#2FA9D6', '#F5CC5C', '#E8A33D', '#8FE3A8', '#E86C6C', '#C9A0FF', '#7FD3C6'];
// Tên thứ của 1 Date: dayLabelVN() (shared.js) dùng quy ước 2..8 (8 = Chủ Nhật), Date.getDay() là 0..6.
function plannerDayName(d) { return dayLabelVN(d.getDay() === 0 ? 8 : d.getDay() + 1); }

let plannerWeekStart = plannerGetMonday(new Date());
let plannerBlocksByDate = {};   // { 'YYYY-MM-DD': [ {id,title,start_min,end_min,color} ] }
let plannerDrag = null;
let plannerEditingDraft = null; // { id, dateStr, title, start_min, end_min, color }
let plannerNowTimer = null;
let plannerNowVisBound = false; // chỉ gắn listener visibilitychange 1 lần
let plannerBuilt = false;

// =========================================
// 8b. THÔNG BÁO CHO KẾ HOẠCH — 2 LỚP SONG SONG
//    Lớp 1 (LOCAL POLL): JS trong tab tự kiểm tra mỗi 30s -> phản hồi tức thì khi đang mở app.
//    Lớp 2 (PUSH THẬT): đăng ký Service Worker + Push Subscription, server (Supabase Edge
//    Function + pg_cron) sẽ bắn Web Push tới máy bạn -> nhận được kể cả khi tắt hẳn trình duyệt.
// =========================================
const PLANNER_NOTIF_POLL_MS = 30000;   // tần suất kiểm tra phía client (30s)
const PLANNER_DEADLINE_POLL_MS = 30 * 60 * 1000; // thông báo theo Hạn (ngày): 30 phút/lần
let plannerDeadlineTimer = null;

// MỤC 2: THỜI GIAN BÁO TRƯỚC CHO KẾ HOẠCH — GIỜ CÓ THỂ TỰ TÙY CHỈNH (Cài Đặt Workspace)
// Trước đây bị cố định cứng "const PLANNER_NOTIF_LEAD_MIN = 5". Giờ đọc từ localStorage, người
// dùng chọn ở Cài Đặt (savePlannerNotifLead), mặc định vẫn là 5 phút nếu chưa từng chọn.
function getPlannerNotifLeadMin() {
    const v = parseInt(lsGet(STORAGE_KEYS.plannerNotifLeadMin), 10);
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
    } catch (e) { /* bỏ qua */ }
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
    } catch (e) { /* bỏ qua */ }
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
    const say = (m) => { if (out) out.innerText = m; };
    if (plannerIsIOS() && !plannerIsStandalone()) {
        say('Trên iPhone: bấm Chia sẻ → "Thêm vào Màn hình chính", rồi mở app TỪ ICON đó (không mở bằng Safari) và bật thông báo ở đó.');
        return;
    }
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !plannerNotifEnabled()) {
        say('Hãy bật công tắc Thông báo ở trên trước.');
        return;
    }
    if (btn) /** @type {HTMLInputElement} */ (btn).disabled = true;
    say('Đang đăng ký thiết bị và gửi thử...');
    try {
        const ok = await plannerSubscribePush(); // đảm bảo thiết bị này đã nằm trong push_subscriptions
        if (!ok) { say('Không đăng ký được thiết bị nhận push (xem Console). Thử tắt rồi bật lại công tắc Thông báo.'); return; }
        const { data, error } = await sbClient.functions.invoke('planner-push-cron', { body: { test: true } });
        if (error) {
            say('Không gọi được máy chủ push: ' + (error.message || error) + '. Có thể chưa deploy function "planner-push-cron" (xem supabase/push_setup.sql).');
        } else if (data && data.reason === 'no_subscription') {
            say('Máy chủ chưa thấy thiết bị nào của bạn. Tắt rồi bật lại công tắc Thông báo.');
        } else if (data && data.ok) {
            say('Đã gửi. Nếu vài giây sau vẫn không thấy: iPhone Cài đặt → Thông báo → SGU Workspace → bật "Cho phép thông báo".');
        } else if (data && data.errors && data.errors.some((c) => c === 401 || c === 403)) {
            say('Apple/Google từ chối khoá VAPID (mã ' + data.errors.join(',') + '). Kiểm tra secret VAPID_SUBJECT là email thật và cặp VAPID khớp khoá công khai trong app.');
        } else {
            say('Gửi thất bại' + (data && data.errors ? ' (mã ' + data.errors.join(',') + ')' : '') + '. Thử tắt/bật lại công tắc Thông báo.');
        }
    } catch (e) {
        say('Lỗi: ' + (e.message || e));
    } finally {
        if (btn) /** @type {HTMLInputElement} */ (btn).disabled = false;
    }
};

// MỤC 3: 3 MỨC ĐỘ QUAN TRỌNG (PRIORITY_LEVELS + getPriorityInfo) giờ nằm ở shared.js, dùng chung với Dashboard.
let plannerNotifTimer = null;
// TIẾNG CHUÔNG BÁO ĐÚNG GIỜ (giống báo thức/Google Calendar) — xem chi tiết ở mục "CHUÔNG BÁO
// ĐÚNG GIỜ" phía dưới. AudioContext phải được tạo/resume trong 1 cử chỉ bấm thật của người
// dùng thì mới phát được ở lần gọi sau (browser chặn tự phát âm thanh không do người dùng bấm).
let plannerAlarmAudioCtx = null;

// Khóa công khai VAPID — an toàn khi để lộ ở client (chỉ khóa RIÊNG TƯ mới cần giữ bí mật,
// khóa đó nằm trong Edge Function secrets, không xuất hiện ở đây).
const PLANNER_PUSH_VAPID_PUBLIC_KEY = 'BCXQlGtO9PuaFC_ywqPcqSViUWZ6h2c6z9Tk0NK-pPZ21KtPKgorTGcZ4bEDp6mSaNlHTcR5uljXFR03aRKG4E8';

// initPlannerNotifications() chạy lúc DOMContentLoaded, TRƯỚC khi phiên đăng nhập kịp khôi phục
// (currentUser còn null) -> trước đây đăng ký push lúc mở trang luôn lỗi "reading 'id' of null" (bị
// nuốt trong try/catch) và lần kiểm tra đầu tiên bị bỏ qua. Đợi tối đa ~10s cho tới khi có user.
function plannerWaitForUser(timeoutMs = 10000) {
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
async function plannerShowNotification(title, options) {
    try {
        if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg && reg.showNotification) { await reg.showNotification(title, options); return true; }
        }
    } catch (e) { /* rơi xuống nhánh dưới */ }
    try { new Notification(title, options); return true; }
    catch (e) { console.warn('[PlannerNotif] Không bắn được thông báo:', e.message); return false; }
}

function plannerUrlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    return Uint8Array.from([...rawData].map(c => c.charCodeAt(0)));
}

const plannerRegisterServiceWorker = registerAppServiceWorker; // shared.js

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
                try { await sbClient.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); } catch (e) { /* bỏ qua */ }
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
            p256dh: json.keys.p256dh,
            auth: json.keys.auth,
        }, { onConflict: 'endpoint' });
        if (error) { console.warn('[PlannerPush] Lỗi lưu subscription:', error.message); return false; }
        await plannerPullLeadFromServer();
        return true;
    } catch (e) {
        console.warn('[PlannerPush] Không đăng ký được push:', e.message);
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
    } catch (e) { console.warn('[PlannerPush] Lỗi hủy đăng ký push:', e.message); }
}

// Tạo (hoặc resume) AudioContext dùng cho chuông báo — gọi trong cử chỉ bấm của người dùng thì mới phát được.
function ensurePlannerAudioCtx() {
    try {
        if (!plannerAlarmAudioCtx) plannerAlarmAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
        else if (plannerAlarmAudioCtx.state === 'suspended') plannerAlarmAudioCtx.resume();
    } catch (e) { console.warn('[PlannerAlarm] Trình duyệt không hỗ trợ Web Audio:', e.message); }
}

// Điều kiện để được phép bắn thông báo (trước đây chép nguyên 3 lần ở 3 hàm check*)
function plannerCanNotify() {
    return !!currentUser && plannerNotifEnabled() && typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

function plannerNotifEnabled() {
    return lsGet(STORAGE_KEYS.plannerNotifEnabled) === '1';
}

function plannerNotifStatusText() {
    if (typeof Notification === 'undefined') return 'Trình duyệt này không hỗ trợ thông báo.';
    if (Notification.permission === 'denied') return 'Bạn đã chặn quyền thông báo — vào cài đặt trình duyệt để bật lại.';
    if (plannerIsIOS() && !plannerIsStandalone()) return 'Trên iPhone: bấm Chia sẻ → "Thêm vào Màn hình chính", rồi mở app từ icon đó mới nhận được thông báo khi đã tắt app.';
    if (Notification.permission === 'granted' && plannerNotifEnabled()) return 'Đang bật — báo Kế Hoạch trước ' + getPlannerNotifLeadMin() + ' phút, báo đúng giờ, và báo Hạn Ghi chú/Công việc theo mức ưu tiên. Máy chủ gửi nên nhận được kể cả khi đã tắt app.';
    return 'Đang tắt.';
}

function renderPlannerNotifStatus(customMessage) {
    const el = document.getElementById('planner-notif-status');
    if (el) el.innerText = customMessage || plannerNotifStatusText();
}

function initPlannerNotifications() {
    const toggle = document.getElementById('planner-notif-toggle');
    if (!toggle) return;

    const supported = typeof Notification !== 'undefined';
    if (!supported) {
        /** @type {HTMLInputElement} */ (toggle).disabled = true;
        renderPlannerNotifStatus();
        return;
    }

    /** @type {HTMLInputElement} */ (toggle).checked = plannerNotifEnabled() && Notification.permission === 'granted';
    renderPlannerNotifStatus();

    toggle.addEventListener('change', async function () {
        if (/** @type {HTMLInputElement} */ (this).checked) {
            // FIX: nhiều trình duyệt CHẶN hộp thoại xin quyền Notification khi trang đang chạy
            // trong iframe (vd khung xem trước nhúng của VS Code/editor) -> requestPermission()
            // ném lỗi hoặc treo im lặng, khiến toggle bật lên rồi tự bật lại về OFF ngay lập tức,
            // nhìn giống như "không bật được". Bọc try/catch để bắt đúng trường hợp này và báo rõ.
            if (window.self !== window.top) {
                /** @type {HTMLInputElement} */ (this).checked = false;
                renderPlannerNotifStatus('Không thể xin quyền thông báo trong khung xem trước nhúng (iframe). Hãy mở trang này ở một tab trình duyệt bình thường (không qua VS Code/editor) rồi bật lại.');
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
                    plannerShowNotification('Đã bật thông báo', { body: 'Mình sẽ báo trước ' + getPlannerNotifLeadMin() + ' phút cho việc trong Kế Hoạch Ngày, và báo Hạn cho Ghi chú/Công việc theo mức ưu tiên — kể cả khi bạn tắt trình duyệt.' });
                } else {
                    /** @type {HTMLInputElement} */ (this).checked = false;
                    lsSet(STORAGE_KEYS.plannerNotifEnabled, '0');
                }
            } catch (e) {
                /** @type {HTMLInputElement} */ (this).checked = false;
                lsSet(STORAGE_KEYS.plannerNotifEnabled, '0');
                renderPlannerNotifStatus('Không xin được quyền thông báo: ' + e.message + ' (thử mở trang ở tab trình duyệt bình thường thay vì khung xem trước nhúng)');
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

    const todayStr = fmtLocalDate(new Date());
    const { data, error } = await plannerPlansRead(todayStr, todayStr)
        .select('id, title, start_min, end_min, is_done')
        .eq('user_id', currentUser.id)
        .eq('plan_date', todayStr);
    if (error || !data) return;

    checkUpcomingPlannerNotifications(data, todayStr);
    checkPlannerAlarmArrival(data, todayStr);
}

function stopPlannerNotifPolling() {
    if (plannerNotifTimer) { clearInterval(plannerNotifTimer); plannerNotifTimer = null; }
    if (plannerDeadlineTimer) { clearInterval(plannerDeadlineTimer); plannerDeadlineTimer = null; }
}

// Tập id "đã báo" lưu localStorage — trước đây có 3 cặp hàm load/save gần như y hệt nhau.
// keepKey(key, todayStr) quyết định mốc nào còn thuộc HÔM NAY (giữ lại), phần còn lại bị bỏ để không phình mãi.
function loadIdSet(storageKey) {
    try { return new Set(JSON.parse(lsGet(storageKey) || '[]')); }
    catch (e) { return new Set(); }
}
function saveIdSet(storageKey, set, keepKey) {
    const todayStr = fmtLocalDate(new Date());
    if (!lsSet(storageKey, JSON.stringify([...set].filter((k) => keepKey(k, todayStr))))) console.warn('[Notif] Không lưu được mốc đã báo (bộ nhớ đầy/bị chặn).');
}
const startsWithToday = (key, todayStr) => key.startsWith(todayStr + '_');
// Mốc báo Hạn có dạng detail_<ngày hạn>_<id>_<lead|due> / plan_<ngày>_<id>_lead: giữ tới khi ngày hạn qua (trước đây key chứa NGÀY HÔM NAY
// nên mỗi ngày trong cửa sổ báo trước lại bắn thêm 1 lần).
const notPastDue = (key, todayStr) => { const m = key.match(/_(\d{4}-\d{2}-\d{2})_/); return !m || m[1] >= todayStr; };
function plannerNotifiedSet() { return loadIdSet(STORAGE_KEYS.plannerNotifiedIds); }
function plannerSaveNotifiedSet(set) { saveIdSet(STORAGE_KEYS.plannerNotifiedIds, set, startsWithToday); }
function plannerAlarmFiredSet() { return loadIdSet(STORAGE_KEYS.plannerAlarmFiredIds); }
function plannerSaveAlarmFiredSet(set) { saveIdSet(STORAGE_KEYS.plannerAlarmFiredIds, set, startsWithToday); }
function deadlineNotifiedSet() { return loadIdSet(STORAGE_KEYS.deadlineNotifiedIds); }
function deadlineSaveNotifiedSet(set) { saveIdSet(STORAGE_KEYS.deadlineNotifiedIds, set, notPastDue); }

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

// Kiểm tra mọi việc hôm nay xem có việc nào VỪA ĐIỂM đúng giờ bắt đầu chưa (cho phép trễ tối đa
// 1 phút so với lúc poll thực sự chạy, vì poll cách nhau 30s — đủ để không bỏ lỡ mốc chính xác
// dù JS timer có thể trôi vài giây). Chỉ báo ĐÚNG 1 LẦN mỗi việc/ngày.
async function checkPlannerAlarmArrival(data, todayStr) {
    if (!plannerCanNotify()) return;

    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();

    const fired = plannerAlarmFiredSet();
    let changed = false;

    data.forEach(b => {
        if (b.is_done) return; // việc đã tick xong rồi thì khỏi báo thức nữa
        const key = `${todayStr}_${b.id}`;
        if (nowMin >= b.start_min && nowMin <= b.start_min + 5 && !fired.has(key)) { // 5 phút: tab nền bị giãn timer, cửa sổ 1 phút hay trượt mất; `fired` đảm bảo chỉ 1 lần
            plannerShowNotification('⏰ Đến giờ: ' + (b.title || 'Việc chưa đặt tên'), {
                body: `Bắt đầu lúc ${plannerFmtHM(b.start_min)}`,
                tag: 'alarm_' + key,
                requireInteraction: true, // giữ nguyên trên màn hình tới khi người dùng bấm tắt, giống báo thức thật
            });
            playPlannerAlarmSound();
            fired.add(key);
            changed = true;
        }
    });

    if (changed) plannerSaveAlarmFiredSet(fired);
}

function plannerClearNotifiedFor(dateStr, id) {
    const set = plannerNotifiedSet();
    if (set.delete(`${dateStr}_${id}`)) plannerSaveNotifiedSet(set);
    // Dời giờ/hoãn việc phải cho phép CHUÔNG ĐÚNG GIỜ reo lại ở giờ mới (trước đây chỉ xoá mốc "báo
    // trước", chuông đã reo rồi thì hoãn sang giờ khác vẫn im lặng).
    const alarmSet = plannerAlarmFiredSet();
    if (alarmSet.delete(`${dateStr}_${id}`)) plannerSaveAlarmFiredSet(alarmSet);
}

async function checkUpcomingPlannerNotifications(data, todayStr) {
    if (!plannerCanNotify()) return;

    const now = new Date();
    // 2 CHỖ GỌI KHÁC (đăng nhập xong, vừa lưu 1 việc mới) không có sẵn data để truyền vào —
    // vẫn giữ khả năng tự query lấy data khi không được gọi kèm tham số, để không phải sửa lại
    // 2 nơi đó. Chỉ khi gọi TỪ checkTodayPlannerBlocks() (vòng lặp poll mỗi 30s, tần suất cao
    // nhất) mới thực sự tận dụng được data đã có sẵn, tránh query Supabase thừa.
    if (!data) {
        todayStr = fmtLocalDate(now);
        const { data: fetched, error } = await plannerPlansRead(todayStr, todayStr)
            .select('id, title, start_min, end_min, is_done')
            .eq('user_id', currentUser.id)
            .eq('plan_date', todayStr);
        if (error || !fetched) return;
        data = fetched;
    }
    const nowMin = now.getHours() * 60 + now.getMinutes();

    const notified = plannerNotifiedSet();
    let changed = false;

    data.forEach(b => {
        if (b.is_done) return; // việc đã tick xong thì khỏi báo (chuông đúng giờ + cron server vốn đã bỏ qua, riêng nhánh này trước đây quên)
        const minsUntil = b.start_min - nowMin;
        const key = `${todayStr}_${b.id}`;
        // Báo khi còn 0-5 phút nữa (kể cả khi vừa mới bắt đầu, phòng trường hợp máy đang tắt/app
        // đang đóng đúng lúc mốc 5 phút trôi qua), và chỉ báo ĐÚNG 1 LẦN cho mỗi việc mỗi ngày.
        if (minsUntil <= getPlannerNotifLeadMin() && minsUntil >= -1 && !notified.has(key)) {
            const body = minsUntil > 0
                ? `Còn ${minsUntil} phút nữa tới giờ — bắt đầu lúc ${plannerFmtHM(b.start_min)}`
                : `Đã tới giờ (${plannerFmtHM(b.start_min)})`;
            // tag giống push từ server (planner_<id>) -> nếu cả 2 cùng tới, trình duyệt thay thế nhau thay vì báo 2 lần
            plannerShowNotification(b.title || 'Việc chưa đặt tên', { body, tag: `planner_${b.id}` });
            notified.add(key);
            changed = true;
        }
    });

    if (changed) plannerSaveNotifiedSet(notified);
}

// =========================================
// MỤC 3: THÔNG BÁO THEO "HẠN" (NGÀY) DỰA TRÊN MỨC ƯU TIÊN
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
        details.forEach(item => {
            const daysUntil = daysBetweenDateStrings(todayStr, item.due_date);
            const leadDays = getPriorityInfo(item.priority).leadDays;
            // 2 mốc / mục: 1 lần khi VÀO cửa sổ báo trước (lead) và 1 lần đúng ngày hạn (due) — không báo lại mỗi ngày.
            const stage = daysUntil === 0 ? 'due' : 'lead';
            const key = `detail_${item.due_date}_${item.id}_${stage}`;
            if (daysUntil >= 0 && daysUntil <= leadDays && !notified.has(key)) {
                const label = item.type === 'task' ? 'Công việc' : 'Ghi chú';
                const body = daysUntil === 0
                    ? `Hôm nay là hạn chót! (${getPriorityInfo(item.priority).label})`
                    : `Còn ${daysUntil} ngày nữa tới hạn — ${getPriorityInfo(item.priority).label}`;
                plannerShowNotification(`${label}: ${item.content || '(không có nội dung)'}`, { body, tag: key });
                notified.add(key);
                changed = true;
            }
        });
    }

    // (2) Việc trong Kế Hoạch Ngày — dùng plan_date làm "hạn". Chỉ cần xét trong vòng tối đa số
    // ngày của mức ưu tiên cao nhất (hiện là 7 ngày) kể từ hôm nay.
    const maxLeadDays = Math.max(...Object.values(PRIORITY_LEVELS).map(p => p.leadDays));
    const futureLimit = new Date();
    futureLimit.setDate(futureLimit.getDate() + maxLeadDays);
    const { data: plans, error: plansErr } = await sbClient.from('daily_plans')
        .select('id, title, plan_date, priority, series_id')
        .eq('user_id', currentUser.id)
        .eq('is_done', false) // việc đã xong không cần nhắc
        .gte('plan_date', todayStr)
        .lte('plan_date', fmtLocalDate(futureLimit));

    if (!plansErr && plans) {
        plans.forEach(item => {
            if (item.series_id) return; // việc lặp: không báo "Còn N ngày nữa" cho từng lần (đã có báo trước + chuông đúng giờ trong ngày)
            const daysUntil = daysBetweenDateStrings(todayStr, item.plan_date);
            const leadDays = getPriorityInfo(item.priority).leadDays;
            // Việc trong Kế Hoạch đã có báo theo PHÚT trong ngày -> ở đây chỉ báo 1 lần khi vào cửa sổ báo trước (không báo đúng ngày).
            const key = `plan_${item.plan_date}_${item.id}_lead`;
            if (daysUntil > 0 && daysUntil <= leadDays && !notified.has(key)) {
                const body = `Còn ${daysUntil} ngày nữa — ${getPriorityInfo(item.priority).label}`;
                plannerShowNotification(`Kế hoạch: ${item.title || 'Việc chưa đặt tên'}`, { body, tag: key });
                notified.add(key);
                changed = true;
            }
        });
    }

    if (changed) deadlineSaveNotifiedSet(notified);
}

function plannerGetMonday(date) {
    const d = new Date(date);
    const day = d.getDay(); // 0=CN ... 6=T7
    const diff = (day === 0 ? -6 : 1 - day);
    d.setDate(d.getDate() + diff);
    d.setHours(0, 0, 0, 0);
    return d;
}
const plannerFmtHM = fmtMinutesHM; // shared.js
function plannerIsSameDate(a, b) { return fmtLocalDate(a) === fmtLocalDate(b); }
function plannerSnap(min) { return Math.round(min / PLANNER_SNAP_MIN) * PLANNER_SNAP_MIN; }
function plannerPxToMin(px) { return Math.max(0, Math.min(1440, (px / PLANNER_HOUR_PX) * 60)); }
// plannerEscapeText() đã bị xóa (dùng đúng escapeHtml() ở shared.js thay thế) — trước đây file
// này tự viết lại 1 bản escape HTML riêng (qua trick innerText -> innerHTML) làm CÙNG một việc
// escapeHtml() đã làm, chỉ khác cách triển khai. 2 bản riêng biệt dễ lệch nhau nếu sau này chỉ
// sửa đúng 1 chỗ (y hệt lý do escapeHtml/parseVNExamDate/ACCENT_POOL... đã được gom về shared.js
// trước đó). shared.js được nạp TRƯỚC mọi file calendar-*.js trong calendar.html nên escapeHtml()
// luôn có sẵn ở đây.
function plannerWeekDates() {
    const arr = [];
    for (let i = 0; i < 7; i++) {
        const d = new Date(plannerWeekStart);
        d.setDate(d.getDate() + i);
        arr.push(d);
    }
    return arr;
}