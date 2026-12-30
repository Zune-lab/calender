// @ts-check
import { byId, escapeHtml, getSessionOrOffline, OfflineStore, showOfflineBadge, fmtLocalDate, lsGet, STORAGE_KEYS, pad2, fmtDM, isSafeImageSrc, resolveDisplayName, offlineRead, withRetry, parseLocalDateStr, MAX_SEMESTER_WEEKS, isPasswordLeaked, APP_ROOT_URL, authErrorVN, signUpEmailAlreadyExists, appUrl } from '../../core/shared';
import { SUPABASE_URL, SUPABASE_KEY } from '../../core/supabase-config';
import { renderNeonColorButtons, renderAccentColorPresets, initCustomDatePicker, initNotifLeadCustomSelect } from './calendar-3-personalization';
import { initPriorityPickers } from './calendar-2b-subject-modal';
import { getPlannerNotifLeadMin, initPlannerNotifications, checkUpcomingPlannerNotifications } from './calendar-4-planner-notify';
import { applyTheme, setThemePreference, bodyBackgroundImageUrl, resolveAccentForUser } from '../../core/theme';
import { applyTargetTabInstant, loadTimetable } from './calendar-1b-tabs-week';
import { tkbState } from './calendar-0-state';
import { plannerPrefetchCurrentWeek } from './calendar-5-planner-ui';
// ===== calendar-1-core.js =====
// Phần 1 của calendar.js (tách file để dễ bảo trì, mỗi file < 600 dòng).
// Nội dung: biến trạng thái, custom dialog, khởi tạo trang, tương phản thanh đầu trang, xử lý phiên đăng nhập.
// Tiếp theo là calendar-1b-tabs-week.js: menu hồ sơ, chuyển tab, chọn tuần, nhập Excel, loadTimetable().
// LƯU Ý: các file được nạp bằng nhiều thẻ <script> KHÔNG dùng module, nên vẫn chia sẻ chung
// 1 global scope — PHẢI giữ đúng thứ tự nạp trong calendar.html:
// calendar-1-core -> 1b-tabs-week -> 2-timetable -> 2b-subject-modal -> 3-personalization
// -> 4-planner-notify -> 5-planner-ui -> 5a-planner-drag-editor -> 5b-planner-overview -> 6 -> 7

// SUPABASE_URL / SUPABASE_KEY giờ nằm ở supabase-config.js (load trước file này trong
// calendar.html), không khai báo riêng ở đây nữa — sửa 1 chỗ là mọi trang đổi theo.
// Không gọi window.supabase.createClient() ngay ở top-level nữa — nếu CDN Supabase load lỗi/chậm
// (mạng yếu, bị chặn), việc này sẽ ném lỗi ngay lúc parse file và crash toàn bộ calendar.js trước
// khi bất kỳ dòng nào khác kịp chạy. Dời việc khởi tạo có kiểm tra vào bên trong DOMContentLoaded
// (đồng bộ với cách profile.js đang xử lý sự cố này).
// URL thư viện nạp THEO NHU CẦU (không còn chặn trang lúc khởi động bằng ~1.2MB script ít khi dùng)
export const XLSX_CDN_URL = new URL('vendor/xlsx.full.min.js', APP_ROOT_URL || new URL('../', location.href)).href;
export const HTML2CANVAS_CDN_URL = new URL('vendor/html2canvas-pro.min.js', APP_ROOT_URL || new URL('../', location.href)).href;
export let sbClient: any = null;

export let currentUser: any = null;

 

// getSavedSubjectColors() / saveSubjectColor() giờ nằm ở shared.js (dùng chung với
// index.js và profile.js, tránh mỗi nơi tự JSON.parse localStorage riêng)



// FIX BUG "THANH MỜ KHÔNG PHỦ HẾT CÁC THỨ": lưu ResizeObserver để hủy bản cũ mỗi lần render lại
// bảng TKB, tránh tạo nhiều observer chồng chéo gây rò rỉ bộ nhớ.


// =========================================
// 0. CUSTOM DIALOG LOGIC (THAY THẾ ALERT/CONFIRM)
// =========================================
// Hộp thoại dùng chung. Cải tiến so với bản cũ:
//  - Xếp HÀNG ĐỢI: gọi liên tiếp (vd lỗi + thông báo) không còn làm 2 hộp thoại giẫm lên cùng 1 cặp
//    nút (trước đây bấm "Đồng ý" ở hộp sau lại resolve luôn cả hộp trước -> xác nhận xoá bị trả
//    lời nhầm).
//  - Nội dung được ESCAPE HTML: thông báo lỗi của Supabase thường trích nguyên giá trị người dùng
//    nhập/nhập từ Excel (vd `invalid input syntax ... "<img onerror=...>"`) -> trước đây gán thẳng
//    vào innerHTML là lỗ hổng XSS chỉ cần mở 1 file Excel được tạo sẵn. Chỉ đổi \n thành <br>.
//  - Phím Esc đóng hộp thoại (Hủy với hộp xác nhận).
let _dialogQueue: Promise<any> = Promise.resolve();
window.showCustomDialog = function(message, isConfirm = false, title = "Thông báo") {
    const run = () => new Promise((resolve) => {
        const overlay = byId('custom-dialog-overlay');
        const titleEl = byId('custom-dialog-title');
        const msgEl = byId('custom-dialog-msg');
        const cancelBtn = byId('custom-dialog-cancel');
        const okBtn = byId('custom-dialog-ok');

        titleEl.textContent = title;
        msgEl.innerHTML = escapeHtml(message).replace(/\n/g, '<br>');
        cancelBtn.style.display = isConfirm ? 'inline-flex' : 'none';
        overlay.classList.remove('hidden');

        const onOk = () => finish(true);
        const onCancel = () => finish(false);
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); finish(isConfirm ? false : true); } };
        function finish(result: boolean) {
            overlay.classList.add('hidden');
            okBtn.removeEventListener('click', onOk);
            cancelBtn.removeEventListener('click', onCancel);
            document.removeEventListener('keydown', onKey, true);
            resolve(result);
        }
        okBtn.addEventListener('click', onOk);
        cancelBtn.addEventListener('click', onCancel);
        document.addEventListener('keydown', onKey, true);
        okBtn.focus();
    });
    const p = _dialogQueue.then(run);
    _dialogQueue = p.catch(() => {});
    return p;
};

window.showAlert = (msg, title) => window.showCustomDialog(msg, false, title);
window.showConfirm = (msg, title) => window.showCustomDialog(msg, true, title);


// =========================================
// 1. QUẢN LÝ ĐĂNG NHẬP & CHUYỂN TAB
// =========================================
document.addEventListener('DOMContentLoaded', () => {
    // Kiểm tra thư viện Supabase (CDN) đã load thành công chưa TRƯỚC khi tạo client — tránh
    // crash im lặng nếu mạng lỗi/CDN bị chặn, hiện thông báo rõ ràng thay vì treo màn hình loading.
    if (typeof window.supabase === 'undefined' || !window.supabase.createClient) {
        const loader = document.getElementById('global-loader');
        if (loader) loader.classList.add('hidden');
        window.showCustomDialog && window.showCustomDialog(
            "Không tải được thư viện Supabase (CDN). Kiểm tra kết nối mạng rồi tải lại trang.",
            false, "Lỗi kết nối"
        );
        console.error('[TKB] Không tải được thư viện Supabase (CDN).');
        return;
    }
    sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

    // getSessionOrOffline (shared.js): mất mạng / token không làm mới được -> dùng user đã nhớ để vẫn xem được dữ liệu đã lưu
    getSessionOrOffline(sbClient).then(({ session }) => handleSession(session));
    sbClient.auth.onAuthStateChange((_event: string, session: AuthSession) => { handleSession(session); });
    if (navigator.onLine === false && OfflineStore.getUser()) showOfflineBadge();

    updateDesktopClock();
    setInterval(() => { if (!document.hidden) updateDesktopClock(); }, 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) updateDesktopClock(); });

    // Làm mới badge "Còn X phút nữa!" mỗi 60s CHỈ bằng cách vẽ lại từ dữ liệu đã tải (không gọi
    // Supabase mỗi phút như trước — dữ liệu lịch thi không đổi theo thời gian, chỉ có chữ đếm ngược đổi).
    setInterval(() => {
        const examsPane = document.getElementById('tab-exams');
        if (!document.hidden && examsPane && examsPane.classList.contains('active') && typeof renderExamsFromCache === 'function') {
            renderExamsFromCache();
        }
    }, 60000);
    renderNeonColorButtons();
    renderAccentColorPresets();
    initPriorityPickers();

    // FIX: 2 ô chọn "Hạn" (note-due-date, task-due-date) trước đây không giới hạn gì, người
    // dùng bấm vào lịch có thể chọn lùi về NGÀY ĐÃ QUA (vô lý vì hạn công việc/ghi chú không
    // thể ở quá khứ). Set min = đúng ngày hôm nay -> trình duyệt tự khoá, không cho bấm chọn
    // ngày trước đó trong lịch popup nữa (chỉ chọn được hôm nay trở đi).
    const todayInputStr = fmtLocalDate(new Date());
    ['note-due-date', 'task-due-date'].forEach(id => {
        const el = document.getElementById(id);
        if (el) (el as HTMLInputElement).min = todayInputStr;
    });
    initCustomDatePicker('note-due-date');
    initCustomDatePicker('task-due-date');

    const plannerLeadSelect = document.getElementById('planner-notif-lead-select');
    if (plannerLeadSelect) (plannerLeadSelect as HTMLInputElement).value = String(getPlannerNotifLeadMin());
    initNotifLeadCustomSelect();
    
    const themeToggle = document.getElementById('theme-toggle');
    const themeSystemToggle = document.getElementById('theme-system-toggle');

    // Bật/tắt trạng thái khoá của công tắc thủ công (Sáng/Tối) tuỳ theo có đang ở chế độ
    // "Theo giao diện hệ thống" hay không — không cho bấm công tắc thủ công khi HĐH đang
    // quyết định theme, tránh gây hiểu nhầm là đổi được nhưng bấm không ăn thua gì.
    function syncManualSwitchLockState(isSystemMode: boolean) {
        if (!themeToggle) return;
        (themeToggle as HTMLInputElement).disabled = isSystemMode;
        (themeToggle as HTMLInputElement).checked = applyTheme();
    }

    if (themeToggle) {
        const isSystemModeNow = lsGet(STORAGE_KEYS.theme) === 'system';
        if (themeSystemToggle) (themeSystemToggle as HTMLInputElement).checked = isSystemModeNow;
        syncManualSwitchLockState(isSystemModeNow);

        // Đổi công tắc thủ công -> luôn thoát khỏi chế độ "Theo giao diện hệ thống" (nếu đang
        // bật), vì người dùng vừa tự chọn rõ ràng 1 theme cụ thể.
        themeToggle.addEventListener('change', function() {
            // Mỗi lần đổi là vẽ lại toàn bộ nền + lớp kính (nặng trên iPhone) -> khoá ngắn, vẽ xong mới cho bấm tiếp
            themeToggle.style.pointerEvents = 'none';
            setTimeout(() => { themeToggle.style.pointerEvents = ''; }, 900);
            if (themeSystemToggle) (themeSystemToggle as HTMLInputElement).checked = false;
            setThemePreference((this as HTMLInputElement).checked ? 'light' : 'dark');
        });
    }

    if (themeSystemToggle) {
        themeSystemToggle.addEventListener('change', function() {
            // Tắt "Theo hệ thống" -> chốt lại đúng theme đang hiển thị ngay lúc tắt thành
            // 1 lựa chọn thủ công rõ ràng (light/dark), để công tắc bên cạnh hoạt động lại bình thường.
            setThemePreference((this as HTMLInputElement).checked ? 'system' : (document.body.classList.contains('light-mode') ? 'light' : 'dark'));
            syncManualSwitchLockState((this as HTMLInputElement).checked);
        });
    }

    // HĐH/trình duyệt đổi theme NGAY LÚC đang mở trang, trong khi đang ở chế độ "Theo hệ thống"
    // -> shared.js đã tự áp lại + bắn sự kiện 'themeChanged', ở đây chỉ cần đồng bộ lại UI công
    // tắc thủ công (vẫn đang bị khoá) cho khớp với theme mới.
    window.addEventListener('themeChanged', function() {
        if (themeToggle && (themeToggle as HTMLInputElement).disabled) (themeToggle as HTMLInputElement).checked = applyTheme();
    });

    initPlannerNotifications();
    
    // ẢNH NỀN TUỲ CHỈNH — giờ dùng chung qua bg-sync.js (đồng bộ với Dashboard + Hồ Sơ, sửa
    // 1 chỗ ở đó là cả 3 trang đổi theo). window._customBgReadyPromise được bg-sync.js tự set.
    if (window.syncCustomBackground) window.syncCustomBackground();
    else window._customBgReadyPromise = Promise.resolve();

    // Đo độ sáng ảnh nền lần đầu SAU KHI bg-sync.js đã gán xong background-image cho <body>
    // (nếu chờ luôn thì có thể đo phải ảnh nền mặc định cũ, chưa kịp đổi sang ảnh người dùng chọn).
    initAdaptiveHeaderContrast();
    (window._customBgReadyPromise || Promise.resolve()).then(scheduleTopbarContrastUpdate);

    const shareMenu = document.getElementById("share-menu-widget");
    const shareToggleBtn = document.getElementById("share-toggle-btn");
    
    if (shareToggleBtn && shareMenu) {
        shareToggleBtn.addEventListener("click", () => { shareMenu.classList.toggle("active"); });
        document.addEventListener('click', (e) => {
            if (!shareMenu.contains((e.target as Node))) shareMenu.classList.remove("active");
        });
    }

    // ẢNH NỀN TUỲ CHỈNH — input file cũng dùng chung qua bg-sync.js (xem attachBgFileInput):
    // validate dung lượng + đọc base64 + lưu localStorage + gán vào body đều nằm ở đó.
    if (window.attachBgFileInput) window.attachBgFileInput('custom-bg-file');
});

function updateDesktopClock() {
    const timeEl = document.getElementById('live-time');
    const dateEl = document.getElementById('live-date');
    if (!timeEl || !dateEl) return;

    const now = new Date();
    // Tự format HH:MM — toLocaleTimeString('en-US', {hour12:false}) hiện "24:05" thay vì "00:05" ở Chrome.
    timeEl.innerText = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    // Hiển thị tiếng Việt, đúng thứ tự ngày/tháng: "Thứ Hai, 12/10"
    const VN_WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    dateEl.innerText = `${VN_WEEKDAYS[now.getDay()]}, ${fmtDM(now)}`;
}

// =========================================
// TỰ ĐỘNG ĐỔI MÀU CHỮ ĐỒNG HỒ + TIÊU ĐỀ HEADER THEO ĐỘ SÁNG ẢNH NỀN
// =========================================
// Đồng hồ (.clock-widget) và tiêu đề giữa (.center-title) trước giờ luôn cố định chữ trắng —
// hợp với nền tối mặc định, nhưng khi người dùng đổi ảnh nền tuỳ chỉnh (sáng màu, ví dụ ảnh
// chụp ban ngày) thì chữ trắng dễ bị mờ/khó đọc. Đoạn dưới tự lấy MẪU vùng trên cùng của ảnh
// nền hiện tại (đúng chỗ header nằm đè lên) để đo độ sáng trung bình, rồi gắn/gỡ class
// "bg-is-light" trên <body> — CSS (xem calendar-3-desktop-layout.css) dựa vào class
// này để tự chuyển chữ + text-shadow sang tông tối khi ảnh nền đủ sáng, và ngược lại.
let _bgContrastRAF: any = null;
function scheduleTopbarContrastUpdate() {
    if (_bgContrastRAF) return;
    _bgContrastRAF = requestAnimationFrame(() => { _bgContrastRAF = null; updateTopbarContrast(); });
}

function updateTopbarContrast() {
    // bodyBackgroundImageUrl() (shared.js): lấy url() CUỐI CÙNG trong backgroundImage (có thể nhiều lớp).
    const url = bodyBackgroundImageUrl();
    if (!url) {
        document.body.classList.remove('bg-is-light');
        return;
    }

    // Dùng chung bộ đo của bg-sync.js (chỉ lấy dải TRÊN CÙNG ~28% — đúng chỗ .dashboard-topbar nằm đè).
    // Ảnh CORS không đọc được pixel / ảnh lỗi -> null -> giữ màu chữ mặc định.
    if (!window.measureImageStats) return;
    window.measureImageStats(url, 0.28).then((st) => {
        if (st) document.body.classList.toggle('bg-is-light', (st.luminance ?? 0) > 150);
    });
}

function initAdaptiveHeaderContrast() {
    updateTopbarContrast();
    // Theo dõi MỌI lần <body> đổi background-image (bg-sync.js gán trực tiếp qua style inline,
    // dù đổi bằng URL hay upload file) để tự đo lại độ sáng ngay khi ảnh nền thay đổi, không cần
    // sửa gì trong bg-sync.js.
    const observer = new MutationObserver(scheduleTopbarContrastUpdate);
    observer.observe(document.body, { attributes: true, attributeFilter: ['style'] });
}

// escapeHtml() và parseVNExamDate() giờ nằm ở shared.js (load trước file này trong calendar.html)

function handleSession(session: AuthSession) {
    const loader = document.getElementById('global-loader');
    
    // ĐÃ XÓA LỆNH TẮT LOADER SỚM Ở ĐÂY

    if (session) {
        if (currentUser && currentUser.id === session.user.id) {
            // Cùng 1 người (sự kiện auth lặp lại: INITIAL_SESSION, TOKEN_REFRESHED, SIGNED_IN khi quay lại
            // tab...) -> chỉ cập nhật bản user mới nhất. KHÔNG tắt loader ở đây: lần tải đầu có thể còn
            // đang dang dở, tắt sớm sẽ lộ khung hình dở dang (đúng lỗi "khung hình mờ" đã từng sửa ở dưới).
            currentUser = session.user;
            return;
        }

        currentUser = session.user;
        const meta = currentUser.user_metadata;
        // Cho các module tách file (vd ảnh nền màn hình khoá) tự khởi tạo lại theo NGƯỜI DÙNG MỚI
        (window.onUserSessionStart || []).forEach((fn) => { try { fn(); } catch (e: any) { console.warn('[Session] hook lỗi:', e.message); } });

        // FIX "ĐỔI MÀU ACCENT KHÔNG HOẠT ĐỘNG": trang TKB trước giờ CHƯA BAO GIỜ set biến CSS
        // --accent theo tài khoản hay theo màu tự chọn — luôn dùng đúng 1 màu mặc định cứng khai
        // báo trong CSS, nên nút "Áp màu tự pha" / "Random" ở Cài Đặt dù có hoạt động cũng không
        // thấy đổi gì trên giao diện thật. Set ngay khi đăng nhập xong, đồng bộ đúng logic ưu tiên
        // với trang Dashboard (index.js): ưu tiên màu tự chọn ở Cài Đặt (customAccent), rơi về
        // màu hash ổn định theo tài khoản nếu chưa từng tự chọn (xem resolveAccentForUser ở shared.js).
        if (typeof resolveAccentForUser === 'function') {
            document.documentElement.style.setProperty('--accent', resolveAccentForUser(currentUser.id));
        }
        const emailSpan = document.getElementById('user-email-display');
        const profilePill = document.querySelector('.profile-pill');
        const displayArea = document.getElementById('profile-display-area');

        if (emailSpan && profilePill && displayArea) {
            const oldImg = displayArea.querySelector('.custom-avatar-img');
            if (oldImg) oldImg.remove();

            if (meta && meta.avatar && isSafeImageSrc(meta.avatar)) {
                // Vẫn gắn title = tên đã resolve (tôn trọng hide_email) lên avatar, để hover
                // vào là biết đang đăng nhập bằng ai — trước đây nhánh này bỏ qua hoàn toàn
                // resolveDisplayName(), khiến toggle "Ẩn Email công khai" vô nghĩa với tài
                // khoản đã có avatar.
                const img = document.createElement('img');
                img.src = meta.avatar;
                img.className = 'custom-avatar-img';
                img.style.cssText = 'object-fit:cover;';
                img.title = resolveDisplayName(currentUser, meta);

                displayArea.insertBefore(img, emailSpan);
                emailSpan.style.display = 'none'; 
                profilePill.classList.add('avatar-mode'); 
            } else {
                const nameToShow = resolveDisplayName(currentUser, meta);
                emailSpan.innerText = nameToShow;
                emailSpan.style.display = 'inline-block';
                profilePill.classList.remove('avatar-mode'); 
            }
        }
        
        applyTargetTabInstant();
        byId('auth-screen').classList.add('hidden');
        byId('main-app').style.opacity = '1';
        byId('main-app').style.pointerEvents = 'auto';
        
        (async () => {
            try {
                // maybeSingle(): chưa có dòng cài đặt là bình thường (không retry/không báo lỗi)
                const { data, error } = await offlineRead('settings', () => withRetry(() => sbClient.from('user_settings').select('semester_start_date').eq('user_id', currentUser.id).maybeSingle()));
                if (error) {
                    // Không chặn cả trang chỉ vì lỗi mốc ngày bắt đầu kỳ học — dùng tạm giá trị mặc định
                    // (semesterStartDate khai báo sẵn ở đầu file) và vẫn tiếp tục tải TKB/Lịch thi bên dưới.
                    console.error('Lỗi tải cài đặt học kỳ:', error);
                } else if (data && data.semester_start_date) {
                    tkbState.semesterStartDate = parseLocalDateStr(data.semester_start_date) || tkbState.semesterStartDate;
                }
                await loadTimetable();
                loadExams();
                if (typeof plannerPrefetchCurrentWeek === 'function') plannerPrefetchCurrentWeek(); // chạy nền, không giữ loader
                checkUpcomingPlannerNotifications();
                // Đợi thêm cả ảnh nền tuỳ chỉnh (nếu có) tải xong trước khi tắt loader.
                await Promise.race([window._customBgReadyPromise, new Promise((r) => setTimeout(r, 4000))]);
            } catch (err) {
                console.error('[TKB] Lỗi khi tải dữ liệu ban đầu:', err);
            } finally {
                // finally: trước đây nếu loadTimetable() ném lỗi thì dòng tắt loader bị bỏ qua -> kẹt màn
                // hình loading vĩnh viễn. 900ms để #main-app (fade-in 500ms) kịp hiện trọn vẹn trước khi
                // loader ẩn đi, không lộ khung hình mờ/loang màu lúc vừa vào.
                window.hideGlobalLoader(900);
            }
        })();

    } else {
        // Offline mà đã có user được nhớ: sự kiện auth "hết phiên" do KHÔNG làm mới được token không phải đăng xuất thật -> giữ nguyên màn hình.
        if (navigator.onLine === false && OfflineStore.getUser()) return;
        currentUser = null;
        byId('auth-screen').classList.remove('hidden');
        byId('main-app').style.opacity = '0';
        byId('main-app').style.pointerEvents = 'none';
        
        // Đảm bảo tắt loader nếu đang ở trang đăng nhập
        setTimeout(() => {
            if (loader) loader.classList.add('hidden');
        }, 300);
    }
}

window.maxSemesterWeek = MAX_SEMESTER_WEEKS; 

let authMode = 'login';
window.switchAuthTab = function(mode) {
    if (authMode === mode) return; 
    authMode = mode;
    byId('tab-slider').style.transform = mode === 'register' ? 'translateX(100%)' : 'translateX(0)';
    byId('tab-login').classList.toggle('active', mode === 'login');
    byId('tab-register').classList.toggle('active', mode === 'register');
    const authBtn = document.getElementById('auth-submit-btn');
    if (authBtn) authBtn.textContent = mode === 'register' ? 'Đăng Ký' : 'Đăng Nhập';
    const authPass = document.getElementById('auth-password');
    if (authPass) authPass.setAttribute('autocomplete', mode === 'register' ? 'new-password' : 'current-password');
    
    const formContent = byId('auth-form-content');
    formContent.classList.add('fade-out');
    setTimeout(() => {
        byId('auth-submit-btn').innerText = mode === 'login' ? 'Bắt Đầu' : 'Tạo Tài Khoản';
        byId('auth-greeting').innerText = mode === 'login' ? 'Mừng bạn quay trở lại' : 'Bắt đầu hành trình mới';
        byId('auth-icon-login').style.display = mode === 'login' ? 'block' : 'none';
        byId('auth-icon-register').style.display = mode === 'register' ? 'block' : 'none';
        formContent.classList.remove('fade-out');
    }, 150);
    byId('auth-error').innerText = ''; 
}

window.handleAuth = async function(e) {
    e.preventDefault();
    const email = (document.getElementById('auth-email') as HTMLInputElement).value;
    const password = (document.getElementById('auth-password') as HTMLInputElement).value;
    const errorEl = byId('auth-error');
    errorEl.innerText = 'Đang xử lý...';
    const submitBtn = document.getElementById('auth-submit-btn');
    if (submitBtn) (submitBtn as HTMLInputElement).disabled = true; // chống bấm đúp khi mạng chậm (đăng ký 2 lần / bị giới hạn tốc độ)

    let result;
    try {
        const cleanEmail = email.trim();
        if (authMode === 'register' && await isPasswordLeaked(password)) {
            errorEl.innerText = 'Mật khẩu này đã từng bị lộ trên mạng. Hãy chọn mật khẩu khác.';
            return;
        }
        result = authMode === 'login' ? await sbClient.auth.signInWithPassword({ email: cleanEmail, password }) : await sbClient.auth.signUp({ email: cleanEmail, password, options: { emailRedirectTo: APP_ROOT_URL } });
    } catch (err) {
        result = { error: { message: 'Không kết nối được máy chủ. Vui lòng kiểm tra mạng rồi thử lại.' } };
    } finally {
        if (submitBtn) (submitBtn as HTMLInputElement).disabled = false;
    }
    if (result.error) {
        console.error('[Auth] Lỗi', authMode === 'login' ? 'đăng nhập:' : 'đăng ký:', result.error.status, result.error.code, result.error.message);
        errorEl.innerText = authErrorVN(result.error);
        return;
    }

    errorEl.innerText = '';

    // Email đã có tài khoản: Supabase vẫn trả "thành công" (không lỗi, không session) nên trước đây app báo nhầm "kiểm tra email" dù
    // sẽ không có thư nào gửi đi. Báo đúng và chuyển sang tab Đăng Nhập.
    if (authMode === 'register' && signUpEmailAlreadyExists(result)) {
        await showAlert('Email này đã được đăng ký rồi. Hãy đăng nhập bằng email này.', 'Email đã tồn tại');
        switchAuthTab('login');
        return;
    }

    // ĐĂNG KÝ NHƯNG CHƯA CÓ SESSION: dự án đang bật "Confirm email" ở Supabase Auth ->
    // signUp() trả về THÀNH CÔNG (không có result.error) nhưng result.data.session vẫn là null,
    // vì tài khoản còn phải chờ người dùng bấm link xác nhận trong email mới thật sự đăng nhập
    // được. Trước đây cứ thấy "không lỗi" là redirect thẳng sang index.html -> index.js kiểm
    // tra session thấy null lại bắn NGƯỢC về calendar.html ngay lập tức, vòng vo vô nghĩa và dễ
    // gây hiểu lầm là lỗi. Giờ tách riêng case này: báo rõ cần kiểm tra email, rồi tự chuyển về
    // tab Đăng Nhập để họ quay lại đăng nhập sau khi đã xác nhận, KHÔNG redirect đi đâu cả.
    if (authMode === 'register' && !(result.data && result.data.session)) {
        await showAlert('Đăng ký thành công! Vui lòng kiểm tra email và bấm vào link xác nhận trước khi đăng nhập.', 'Xác nhận Email');
        switchAuthTab('login');
        return;
    }

    if (authMode === 'register') {
        await showAlert('Đăng ký tài khoản thành công! Bạn có thể bắt đầu sử dụng.', 'Thành công');
    }

    // ĐĂNG NHẬP/ĐĂNG KÝ THÀNH CÔNG VÀ ĐÃ CÓ SESSION NGAY (đăng nhập bình thường, hoặc đăng ký mà
    // dự án KHÔNG bật xác nhận email) -> LUÔN VỀ index.html (Dashboard), không ở lại calendar.html
    // như trước. Chỉ áp dụng ngay sau khi submit form (ở đây) — KHÔNG đụng vào handleSession(), vì
    // handleSession còn được gọi mỗi lần MỞ SẴN calendar.html khi đã đăng nhập từ trước (vd bấm
    // thẳng link TKB) -> trường hợp đó vẫn phải hiện app TKB tại chỗ, không được tự động bắn về
    // index.html mỗi lần vào trang.
    navigateWithFade(appUrl('dashboard'));
}
