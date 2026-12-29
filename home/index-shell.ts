// @ts-check
import { SUPABASE_URL, SUPABASE_KEY } from '../core/supabase-config';
import { withRetry, parseLocalDateStr, resolveDisplayName, STORAGE_KEYS, lsSet, appUrl, offlineRead, getSessionOrOffline, shiftHue, isSafeImageSrc, byId } from '../core/shared';
import { applyTheme } from '../core/theme';
import { dash } from './index';
import { currentWeekIndex, renderHero, refreshActiveWidget } from './index-hero';
// ===== index-shell.js ===== theme, nền, hồ sơ, khởi tạo Dashboard
// Tách ra từ index.js (giữ nguyên thứ tự nạp; xem thẻ <script> trong HTML).

// ==========================================
// ÁP DỤNG THEME ĐÃ LƯU (đọc/áp dụng dùng chung qua applyTheme() ở shared.js; chỉnh theme
// chỉ còn 1 nơi duy nhất — tab Cài Đặt ở TKB — Dashboard chỉ đọc lại để hiển thị đúng)
// ==========================================
applyTheme();

// ==========================================
// ẢNH NỀN TUỲ CHỈNH — giờ dùng chung qua bg-sync.js (đồng bộ với TKB + Hồ Sơ, sửa 1 chỗ ở
// đó là cả 3 trang đổi theo, không còn 3 bản copy-paste khác nhau nữa).
// ==========================================
if (typeof window.syncCustomBackground === 'function') window.syncCustomBackground();

// Ẩn/hiện lại blob ambient NGAY khi ảnh nền tuỳ chỉnh được đổi (từ Cài Đặt TKB, Hồ Sơ, hoặc
// từ 1 tab khác) — không cần đợi tới lần render hero kế tiếp mới cập nhật theo.
function applyCustomBgState(active: boolean, isLightBg: boolean) {
    const ambient = document.querySelector('.ambient-bg');
    if (ambient) (ambient as HTMLElement).style.display = active ? 'none' : '';
    const scrim = document.getElementById('bg-scrim');
    if (scrim) scrim.classList.toggle('active', !!active);
    // FIX "CHỮ KHÓ ĐỌC TRÊN ẢNH NỀN TUỲ CHỈNH": trước đây chữ trên thẻ TKB chỉ đổi theo
    // light/dark mode, không quan tâm ẢNH NỀN thực tế sáng hay tối -> chữ trắng chìm vào ảnh
    // trắng, hoặc chữ đen chìm vào ảnh tối. Giờ bg-sync.js tự ĐO độ sáng trung bình của ảnh
    // (event.detail.isLightBg) và ở đây chỉ cần bật đúng class màu chữ tương ứng — không phụ
    // thuộc đang bật light hay dark mode nữa. Xem rule ở index.css (body.has-custom-bg /
    // body.has-custom-bg.bg-photo-light).
    document.body.classList.toggle('has-custom-bg', !!active);
    document.body.classList.toggle('bg-photo-light', !!active && !!isLightBg);
}
window.addEventListener('customBackgroundChange', (e) => applyCustomBgState((e as CustomEvent).detail.active, (e as CustomEvent).detail.isLightBg));

// ==========================================
// TÔ MÀU AMBIENT BLOB THEO ACCENT (thay cho set background-image phẳng 1 màu cũ)
// ==========================================
export function applyAmbientTint(hexColor: string) {
    if (window.hasCustomBackground()) {
        // Người dùng đã đặt ảnh nền tuỳ chỉnh (ở Cài Đặt TKB/Hồ Sơ) -> ẩn blob, bật lớp kính mờ.
        // Hero có thể được render lại (đổi accent) TRƯỚC KHI bg-sync.js đo xong độ sáng ảnh lần
        // đầu — dùng cache đã đo được gần nhất (mặc định false = coi ảnh tối) thay vì bỏ trống.
        applyCustomBgState(true, window.isCustomBackgroundLight());
        return;
    }
    applyCustomBgState(false, false);
    const blobA = document.getElementById('ambient-blob-a');
    const blobB = document.getElementById('ambient-blob-b');
    if (blobA) blobA.style.background = `radial-gradient(circle, ${hexColor}48 0%, transparent 60%)`;
    // Blob-b: màu BÙ thật (180° - tương phản chuẩn theo lý thuyết màu), nhưng giảm bão hòa
    // + tăng nhẹ độ sáng để nó là "counterpoint" êm dịu, không cạnh tranh gắt với blob-a
    if (blobB) blobB.style.background = `radial-gradient(circle, ${softComplement(hexColor)}32 0%, transparent 60%)`;
}

// Tính màu bù (180°) đã giảm bão hòa + tăng sáng nhẹ -> tương phản nhưng dịu mắt
function softComplement(hex: string) {
    return shiftHue(hex, 180, 0.55, 0.12);
}

function renderProfilePill(user: any, meta: any) {
    const profileWrap = document.querySelector('.top-right-profile');
    if (!profileWrap) return;

    meta = meta || {};

    // 1. Chỉ tìm và cập nhật Avatar/Info, tuyệt đối KHÔNG dùng innerHTML ghi đè để bảo toàn nút Toggle
    let avatarDiv = profileWrap.querySelector('.profile-avatar');
    let infoDiv = profileWrap.querySelector('.profile-info');

    if (meta.avatar) {
        // CÓ AVT: hiển thị ảnh, ẩn phần text thông tin đi. Vẫn gắn title = tên đã resolve
        // (tôn trọng hide_email) để hover vào avatar là biết đang đăng nhập bằng ai, tránh
        // toggle "Ẩn Email công khai" trở nên vô nghĩa với tài khoản đã có avatar.
        profileWrap.classList.add('avatar-only');
        const nameToShow = resolveDisplayName(user, meta);
        if (avatarDiv) {
            // Dựng bằng DOM API (meta.avatar do người dùng ghi vào user_metadata -> không được nối vào innerHTML)
            avatarDiv.textContent = '';
            if (isSafeImageSrc(meta.avatar)) {
                const img = document.createElement('img');
                img.src = meta.avatar;
                img.title = nameToShow;
                img.style.cssText = 'width:100%; height:100%; object-fit:cover; border-radius:50%;';
                avatarDiv.appendChild(img);
            } else {
                avatarDiv.innerHTML = '<i class="fas fa-user-graduate"></i>';
            }
        }
        if (infoDiv) (infoDiv as HTMLElement).style.display = 'none';
    } else {
        // CHƯA CÓ AVT: hiển thị Icon và Email
        profileWrap.classList.remove('avatar-only');
        const nameToShow = resolveDisplayName(user, meta);
        
        if (avatarDiv) avatarDiv.innerHTML = `<i class="fas fa-user-graduate"></i>`;
        if (infoDiv) {
            (infoDiv as HTMLElement).style.display = 'flex';
            const emailDisplay = infoDiv.querySelector('#user-email-display');
            if (emailDisplay) (emailDisplay as HTMLElement).innerText = nameToShow;
        }
    }

    // 2. Click vào khung Avatar/Info -> nhảy sang trang Profile
    (profileWrap as HTMLElement).style.cursor = 'pointer';
    (profileWrap as HTMLElement).title = "Sửa Hồ Sơ Của Bạn";
    (profileWrap as HTMLElement).onclick = () => {
        lsSet(STORAGE_KEYS.profileReturnTo, appUrl('dashboard'));
        navigateWithFade(appUrl('profile'));
    };
}

// navigateWithFade() giờ nằm ở bg-sync.js (dùng chung với calendar.js, tránh lặp code)

// Các thông báo lỗi nằm TRONG #main-dashboard-ui (opacity:0 + pointer-events:none lúc khởi động) —
// nếu không bật lại thì người dùng chỉ thấy màn hình trống trơn dù đã có chữ báo lỗi.
function showMainUI() {
    const mainUI = document.getElementById('main-dashboard-ui');
    if (mainUI) {
        mainUI.style.opacity = '1';
        mainUI.style.pointerEvents = 'auto';
    }
}

// Hiển thị lỗi thống nhất: trước đây 4 nơi tự gán chữ vào hero và bỏ quên khung widget/hồ sơ/thống kê (kẹt "Đang tải...", số 0 như thể mất dữ liệu).
function showDashError(title: string, message: string) {
    const loader = document.getElementById('global-loader');
    if (loader) loader.classList.add('hidden');
    showMainUI();
    byId('mini-tkb-name').innerText = title;
    byId('mini-tkb-time').innerText = message;
    const box = document.getElementById('widget-dynamic-content');
    if (box) box.innerHTML = '<div class="empty-state"><i class="fas fa-triangle-exclamation"></i> Chưa có dữ liệu để hiển thị.</div>';
    const em = document.getElementById('user-email-display');
    if (em && em.textContent?.trim() === 'Đang tải...') em.textContent = '—';
    ['stat-total-subs', 'stat-tkb-count', 'stat-exam-count'].forEach((id) => { const el = document.getElementById(id); if (el) el.innerText = '—'; });
}

export async function initDashboard() {
    // 1. Ép bật màn hình Loading ngay khi hàm bắt đầu chạy
    const loader = document.getElementById('global-loader');
    if (loader) loader.classList.remove('hidden');

    // Kiểm tra thư viện Supabase (CDN) đã load thành công chưa TRƯỚC khi tạo client — tránh
    // crash im lặng nếu mạng lỗi/CDN bị chặn (đồng bộ với cách profile.js đang xử lý).
    if (typeof window.supabase === 'undefined' || !window.supabase.createClient) {
        showDashError("LỖI TẢI THƯ VIỆN", "Không tải được thư viện Supabase (vendor/supabase.js). Hãy tải lại trang; nếu vẫn lỗi, xoá cache của trang rồi mở lại khi có mạng.");
        return;
    }
    try {
        dash.client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    } catch (e: any) {
        // supabase-config.js lỗi/thiếu biến -> trước đây ném lỗi ở ngoài try/catch làm loader kẹt mãi.
        showDashError("LỖI CẤU HÌNH", "Không khởi tạo được Supabase: " + (e && e.message ? e.message : e));
        console.error('[Dashboard] createClient lỗi:', e);
        return;
    }

    // FIX "LOADER TREO VÔ THỜI HẠN NẾU MẤT MẠNG/API LỖI GIỮA CHỪNG": trước đây chỉ có bước kiểm
    // tra CDN Supabase ở trên là được bọc chống lỗi — getSession() và Promise.all() bên dưới hoàn
    // toàn không có try/catch, nên nếu 1 trong các lời gọi mạng đó bị reject (mất mạng giữa chừng,
    // Supabase timeout, RLS chặn...) thì lỗi rơi vào unhandled rejection: loader đứng hình mãi mãi,
    // không có bất kỳ thông báo nào cho người dùng biết chuyện gì đang xảy ra. Thêm watchdog (10s)
    // + bọc try/catch quanh toàn bộ phần còn lại, đồng bộ đúng tinh thần đã áp dụng ở profile.js.
    const dashWatchdog = setTimeout(() => {
        showDashError("TẢI QUÁ LÂU", "Kiểm tra kết nối mạng hoặc mở Console (F12) để xem lỗi chi tiết, rồi tải lại trang.");
    }, 10000);

    try {
        // getSessionOrOffline (shared.js): offline / không làm mới được token -> dùng user đã nhớ để vẫn xem được dữ liệu đã lưu
        const { session } = await getSessionOrOffline(dash.client);
        if (!session) { clearTimeout(dashWatchdog); return window.location.href = appUrl('calendar'); }

        const userId = session.user.id;
        dash.userId = userId;
        const meta = session.user.user_metadata || {};

        renderProfilePill(session.user, meta);

        const [settingsRes, subjectsRes, examsRes, detailsRes] = await Promise.all([
            // maybeSingle(): user chưa có dòng cài đặt là chuyện bình thường, không phải lỗi
            offlineRead('settings', () => withRetry(() => dash.client.from('user_settings').select('semester_start_date').eq('user_id', userId).maybeSingle())),
            offlineRead('subjects', () => withRetry(() => dash.client.from('subjects').select('*').eq('user_id', userId))),
            offlineRead('exams', () => withRetry(() => dash.client.from('exams').select('*').eq('user_id', userId))),
            offlineRead('details-upcoming', () => withRetry(() => dash.client.from('subject_details').select('*').eq('user_id', userId).eq('status', 'upcoming')))
        ]);

        const settingsData = settingsRes && settingsRes.data;
        if (settingsData && settingsData.semester_start_date) {
            dash.semesterStartDate = parseLocalDateStr(settingsData.semester_start_date) || dash.semesterStartDate;
        }

        // Nếu truy vấn CHÍNH thất bại (sau khi đã retry) thì báo lỗi rõ ràng — trước đây data=null bị
        // coi như "chưa có TKB" và hiện nhầm "TRỐNG LỊCH HỌC", khiến người dùng tưởng mất dữ liệu.
        if (subjectsRes.error) throw new Error('Không tải được thời khóa biểu: ' + subjectsRes.error.message);

        // Truy vấn phụ lỗi (sau khi đã retry): không chặn cả trang nhưng phải ghi log, trước đây
        // lỗi bị nuốt và "MÔN THI" hiện 0 như thể người dùng chưa có lịch thi.
        if (examsRes.error) console.warn('[Dashboard] Không tải được lịch thi:', examsRes.error.message);
        if (detailsRes.error) console.warn('[Dashboard] Không tải được ghi chú/bài tập:', detailsRes.error.message);

        dash.subjects = subjectsRes.data || [];
        const allDetails = detailsRes.data || [];
        window.allTasks = allDetails.filter((d: Task) => d.type === 'task');
        window.allNotes = allDetails.filter((d: Task) => d.type === 'note' || d.type === 'notification');

        const now = new Date();
        renderHero(now, currentWeekIndex(now), examsRes.data || []); // renderHero tự cập nhật cả ô thống kê (paintStats)
        refreshActiveWidget();

        showMainUI();

        clearTimeout(dashWatchdog);

        // FIX BUG "1-2 KHUNG HÌNH BỊ MỜ/LOANG MÀU LÚC VỪA VÀO" (giống hệt bug ở calendar.js):
        // #main-dashboard-ui fade-in mất 500ms (transition:opacity 0.5s ease khai báo ở index.html)
        // nhưng loader trước đây chỉ đợi 250ms rồi ẩn -> khi mạng nhanh, loader biến mất TRƯỚC khi UI
        // hiện đủ 100% opacity, lộ ra khung hình mờ/loang trong khoảnh khắc ngắn. Tăng lên 550ms.
        window.hideGlobalLoader(550);
    } catch (err: any) {
        clearTimeout(dashWatchdog);
        showDashError("LỖI KẾT NỐI", "Không tải được dữ liệu: " + (err && err.message ? err.message : "Vui lòng kiểm tra kết nối mạng rồi tải lại trang."));
        console.error('[Dashboard] initDashboard lỗi:', err);
    }
}
