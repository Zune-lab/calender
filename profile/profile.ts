// @ts-check
import '../core'; // phải đứng đầu: chạy phần khởi tạo của core/ trước code trang
import '../core/i18n';
import { SUPABASE_URL, SUPABASE_KEY } from '../core/supabase-config';
import { signOutAndClear, STORAGE_KEYS, lsGet, lsSet, lsRemove, appUrl, isSafeImageSrc, registerAppServiceWorker, byId } from '../core/shared';
import { resolveAccentForUser, applyTheme, bodyBackgroundImageUrl } from '../core/theme';
// SUPABASE_URL / SUPABASE_KEY giờ nằm ở supabase-config.ts (import từ core/), không khai báo riêng ở đây nữa — sửa 1 chỗ là mọi trang đổi theo.

let base64Image: string | null = null;

// ==========================================
// LỐI TẮT CHUYỂN TRANG NHANH (Dashboard / TKB / Lịch Thi / Cài Đặt)
// ==========================================
window.navigateFromProfile = function(url, tabName) {
    if (tabName) lsSet(STORAGE_KEYS.targetTab, tabName);
    window.location.href = url;
};

// ==========================================
// QUAY LẠI ĐÚNG NƠI ĐÃ VÀO PROFILE (TKB hoặc Dashboard)
// ==========================================
window.goBackFromProfile = function() {
    const returnTo = lsGet(STORAGE_KEYS.profileReturnTo) || appUrl('dashboard');
    lsRemove(STORAGE_KEYS.profileReturnTo);
    window.location.href = returnTo;
};

// ==========================================
// 0. MÀU ACCENT CỐ ĐỊNH THEO TÀI KHOẢN (hash từ user ID, tránh trùng màu môn học đã lưu)
//    Cùng 1 tài khoản sẽ luôn ra cùng 1 màu mỗi lần vào Profile, thay vì random mỗi lần tải trang.
//    Ở light-mode: tự giảm sáng/giảm chói vì màu gốc được thiết kế cho nền tối.
// ==========================================
// ACCENT_POOL, hashStringToIndex(), getSavedAccentColor(), resolveAccentForUser()...
// giờ nằm ở shared.ts (import ở đầu file)
let currentAccentBase: string | null = null;

function applyAccentColor(hex: string) {
    currentAccentBase = hex;
    let r = parseInt(hex.slice(1, 3), 16);
    let g = parseInt(hex.slice(3, 5), 16);
    let b = parseInt(hex.slice(5, 7), 16);

    if (document.body.classList.contains('light-mode')) {
        // Giảm sáng ~28% để bớt chói trên nền trắng, vẫn giữ đúng sắc màu gốc
        const darken = 0.72;
        r = Math.round(r * darken);
        g = Math.round(g * darken);
        b = Math.round(b * darken);
    }

    const finalHex = '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
    document.documentElement.style.setProperty('--accent', finalHex);

    // Nếu người dùng đã có ảnh nền tuỳ chỉnh (gán thẳng lên body.style.backgroundImage, xem khối
    // "ẢNH NỀN TUỲ CHỈNH" phía dưới), KHÔNG được ghi đè mất ảnh đó bằng gradient accent này —
    // cả 2 đều dùng chung 1 thuộc tính background-image trên body.
    if (!window.hasCustomBackground()) {
        document.body.style.backgroundImage = `radial-gradient(circle at 30% 0%, ${finalHex}25 0%, transparent 55%)`;
    }
}

function pickAccentForUser(userId: string) {
    // resolveAccentForUser() (shared.ts) = màu tự chọn ở Cài Đặt, nếu chưa có thì hash ổn định theo tài khoản.
    // Trước đây trang này tự lọc ACCENT_POOL theo màu môn học rồi mới hash -> cùng 1 tài khoản ra MÀU KHÁC với
    // Dashboard/TKB dù comment ở shared.ts nói 3 trang dùng chung 1 quy tắc.
    applyAccentColor(resolveAccentForUser(userId));
}

// ==========================================
// 1. THEME — applyTheme() giờ dùng chung ở shared.ts
// ==========================================
applyTheme();
window.addEventListener('themeChanged', () => { if (currentAccentBase) applyAccentColor(currentAccentBase); });

// ==========================================
// ẢNH NỀN TUỲ CHỈNH — trang Hồ Sơ không còn UI tự đổi ảnh nữa (đã bỏ card riêng), chỉ CÒN
// hiển thị lại đúng ảnh nền đã đổi từ Dashboard/TKB, qua bg-sync.ts dùng chung. Lưu ý:
// applyAccentColor() ở trên đã tự kiểm tra hasCustomBackground() để KHÔNG ghi đè mất ảnh
// (cả 2 đều dùng chung thuộc tính background-image của body).
// ==========================================
if (typeof window.syncCustomBackground === 'function') window.syncCustomBackground();
updateTopbarScrimFromBg();

// Nếu ảnh nền đổi (từ trang này, trang khác, hoặc tab khác) trong lúc đang xem Profile, áp lại
// ngay màu accent hiện tại để nó tự quyết định có vẽ gradient hay không (xem applyAccentColor),
// đồng thời lấy lại màu chủ đạo của ảnh mới để tô lại thanh topbar.
window.addEventListener('customBackgroundChange', () => {
    if (currentAccentBase) applyAccentColor(currentAccentBase);
    updateTopbarScrimFromBg();
});

// ==========================================
// THANH TOPBAR LẤY ĐÚNG MÀU ẢNH NỀN — đọc chính background-image đang áp trên <body> (dù là
// ảnh tuỳ chỉnh do bg-sync.ts gán, hay gradient accent do applyAccentColor() gán), lấy màu
// trung bình của ảnh và dùng THẲNG màu đó làm --topbar-scrim, không pha trộn/kéo về đen-trắng
// gì cả — thanh topbar phải đúng màu ảnh nền như yêu cầu. Phần cần đổi để dễ đọc là MÀU CHỮ
// (--topbar-text / --topbar-muted): dựa vào độ sáng của đúng màu đó để chọn chữ trắng hay đen,
// không đụng vào màu thanh.
// ==========================================
function updateTopbarScrimFromBg() {
    const bgUrl = bodyBackgroundImageUrl();

    if (!bgUrl) {
        // Không có ảnh nền tuỳ chỉnh (chỉ có gradient hoặc trống) -> bỏ override, trả lại
        // đúng giá trị mặc định theo theme mà :root / .light-mode đã định nghĩa sẵn.
        document.body.style.removeProperty('--topbar-scrim');
        document.body.style.removeProperty('--topbar-text');
        document.body.style.removeProperty('--topbar-muted');
        return;
    }

    if (!window.measureImageStats) return;
    // Ảnh CORS không đọc được pixel -> null -> giữ nguyên màu scrim mặc định thay vì làm vỡ trang.
    window.measureImageStats(bgUrl).then((st) => {
        if (!st) return;
        // Thanh topbar = đúng màu trung bình của ảnh, không pha gì thêm.
        document.body.style.setProperty('--topbar-scrim', `rgba(${st.r}, ${st.g}, ${st.b}, 0.6)`);
        // Độ sáng cảm nhận của đúng màu đó để chọn chữ trắng hay đen.
        const bgIsLight = (st.luminance ?? 0) > 150;
        document.body.style.setProperty('--topbar-text', bgIsLight ? '#1f2328' : '#ffffff');
        document.body.style.setProperty('--topbar-muted', bgIsLight ? 'rgba(15, 18, 22, 0.65)' : 'rgba(255, 255, 255, 0.75)');
    });
}

// ==========================================
// 2. HIỂN THỊ LỖI RÕ RÀNG NGAY TRÊN TRANG (thay vì đứng im khó hiểu)
// ==========================================
function showFatalError(message: string) {
    const subtitle = document.getElementById('user-email');
    if (subtitle) {
        subtitle.innerText = "⚠ " + message;
        subtitle.style.color = '#ff8a93';
    }
    console.error('[Profile]', message);
}

// Nếu sau 8 giây vẫn chưa load xong -> báo lỗi rõ ràng, tránh im lặng khó hiểu
let loadWatchdog = setTimeout(() => {
    showFatalError("Loading took too long. Check your connection or open the console (F12) for details.");
}, 8000);

// ==========================================
// 3. KHỞI TẠO SUPABASE CLIENT (kiểm tra kỹ trước khi dùng)
// ==========================================
async function bootProfile() {
    if (typeof window.supabase === 'undefined' || !window.supabase.createClient) {
        clearTimeout(loadWatchdog);
        showFatalError("Could not load the Supabase library. Check your connection and reload the page.");
        return;
    }

    const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    window._sbClient = supabase; // để saveProfile() dùng lại, tránh tạo client 2 lần

    let session;
    try {
        const result = await supabase.auth.getSession();
        session = result.data.session;
    } catch (err: any) {
        clearTimeout(loadWatchdog);
        showFatalError("Supabase connection error: " + err.message);
        return;
    }

    clearTimeout(loadWatchdog);

    if (!session) {
        window.location.href = appUrl('calendar');
        return;
    }

    pickAccentForUser(session.user.id);
    updateTopbarScrimFromBg();

    try {
        byId('user-email').innerText = session.user.email;
        byId('user-email').style.color = '';
        const emailField2 = document.getElementById('user-email-2');
        if (emailField2) emailField2.innerText = session.user.email;

        const joined = session.user.created_at ? new Date(session.user.created_at) : null;
        if (joined) {
            byId('user-joined').innerText = joined.toLocaleDateString('vi-VN');
        }

        const meta = session.user.user_metadata || {};

        if (meta.avatar) {
            base64Image = meta.avatar;
            // DOM API thay vì nối chuỗi vào innerHTML (meta.avatar do người dùng ghi, không đáng tin)
            const avatarBox = byId('avatar-container');
            avatarBox.textContent = '';
            if (isSafeImageSrc(meta.avatar)) {
                const avatarImg = document.createElement('img');
                avatarImg.src = meta.avatar;
                avatarBox.appendChild(avatarImg);
            }
            byId('remove-avatar-btn').style.display = 'inline-flex';
        }
        if (meta.full_name) {
            (document.getElementById('display-name') as HTMLInputElement).value = meta.full_name;
        }
        updateIdentityPreview();
        (document.getElementById('hide-email-toggle') as HTMLInputElement).checked = !!meta.hide_email;
    } catch (err: any) {
        showFatalError("Could not show profile data: " + err.message);
    }
}

// ==========================================
// 4. AVATAR UPLOAD (nén ảnh về webp 150x150)
// ==========================================
// Theo dõi thay đổi chưa lưu: ảnh đại diện chỉ được lưu khi bấm "SAVE CHANGES" nên phải báo rõ,
// tránh người dùng đổi ảnh xong rời trang tưởng đã áp dụng.
let profileDirty = false;
function markProfileDirty() {
    profileDirty = true;
    const statusEl = byId('save-status');
    if (statusEl) {
        statusEl.textContent = 'Unsaved changes';
        statusEl.className = 'save-status dirty';
    }
}
// Xem trước tên/email ở thẻ ảnh đại diện (cập nhật theo lúc gõ + theo công tắc ẩn email)
function updateIdentityPreview() {
    const nameEl = document.getElementById('avatar-name-preview');
    const mailEl = document.getElementById('avatar-email-preview');
    const typed = (document.getElementById('display-name') as HTMLInputElement).value.trim();
    const email = (document.getElementById('user-email-2') || {}).innerText || '';
    const hidden = (document.getElementById('hide-email-toggle') as HTMLInputElement).checked;
    if (nameEl) nameEl.textContent = typed || 'No name set';
    if (mailEl) mailEl.textContent = hidden ? 'Your email is hidden from others' : (email === '—' ? '' : email);
}
byId('display-name').addEventListener('input', () => { markProfileDirty(); updateIdentityPreview(); });
byId('hide-email-toggle').addEventListener('change', () => { markProfileDirty(); updateIdentityPreview(); });

window.logoutFromProfile = async function() {
    const msg = profileDirty ? 'You have unsaved changes. Log out anyway?' : 'Log out of your account?';
    if (!confirm(msg)) return;
    profileDirty = false; // bỏ cảnh báo beforeunload vì người dùng đã chủ động xác nhận
    try { await signOutAndClear(window._sbClient); } catch (e) {}
    window.location.href = appUrl('calendar');
};
window.addEventListener('beforeunload', (e) => {
    if (profileDirty) { e.preventDefault(); e.returnValue = ''; }
});

byId('file-input').addEventListener('change', function(e) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(event) {
        const img = new Image();
        img.onload = function() {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            canvas.width = 150; canvas.height = 150;
            const size = Math.min(img.width, img.height);
            const x = (img.width - size) / 2; const y = (img.height - size) / 2;

            if (!ctx) return;
            ctx.drawImage(img, x, y, size, size, 0, 0, 150, 150);
            base64Image = canvas.toDataURL('image/webp', 0.6);
            byId('avatar-container').innerHTML = `<img src="${base64Image}">`;
            byId('remove-avatar-btn').style.display = 'inline-flex';
            markProfileDirty();
        };
        img.onerror = function() { showFatalError('Could not read this image. Choose another JPG, PNG or WebP file.'); };
        img.src = (event.target?.result as string);
    };
    reader.readAsDataURL(file);
});

window.removeAvatar = function() {
    base64Image = null;
    byId('avatar-container').innerHTML = `<i class="fas fa-user-astronaut"></i>`;
    byId('remove-avatar-btn').style.display = 'none';
    (document.getElementById('file-input') as HTMLInputElement).value = '';
    markProfileDirty();
};

// ==========================================
// 5. SAVE
// ==========================================
window.saveProfile = async function() {
    const btn = byId('save-btn');
    const statusEl = byId('save-status');
    const newName = (document.getElementById('display-name') as HTMLInputElement).value.trim();
    const hideEmail = (document.getElementById('hide-email-toggle') as HTMLInputElement).checked;

    if (!window._sbClient) {
        statusEl.textContent = "Not connected to Supabase, cannot save.";
        statusEl.className = 'save-status err';
        return;
    }

    (btn as HTMLInputElement).disabled = true;
    btn.innerText = "SYNCING...";
    statusEl.textContent = '';
    statusEl.className = 'save-status';

    const { error } = await window._sbClient.auth.updateUser({
        data: {
            avatar: base64Image,
            full_name: newName,
            hide_email: hideEmail
        }
    });

    if (error) {
        statusEl.textContent = "Error: " + error.message;
        statusEl.className = 'save-status err';
    } else {
        statusEl.textContent = "Profile saved!";
        statusEl.className = 'save-status ok';
        profileDirty = false;
    }

    (btn as HTMLInputElement).disabled = false;
    btn.innerText = "SAVE CHANGES";
};

bootProfile();

window.addEventListener('load', registerAppServiceWorker);

// Gắn sự kiện thay cho onclick="..." trong profile.html.
for (const el of document.querySelectorAll<HTMLElement>('[data-href]')) {
    el.addEventListener('click', () => window.navigateFromProfile(el.dataset.href!, el.dataset.tab));
}
document.querySelector('[data-action="back"]')?.addEventListener('click', () => window.goBackFromProfile());
document.querySelector('[data-action="logout"]')?.addEventListener('click', () => window.logoutFromProfile());
document.getElementById('remove-avatar-btn')?.addEventListener('click', () => window.removeAvatar());
document.getElementById('save-btn')?.addEventListener('click', () => window.saveProfile());
