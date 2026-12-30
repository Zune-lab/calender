// @ts-check
import { lsGet, STORAGE_KEYS, byId, escapeHtml, lsSet, fmtLocalDate } from '../../core/shared';
import { getSavedAccentColor } from '../../core/theme';
import { SUPABASE_URL } from '../../core/supabase-config';
import { currentUser, sbClient } from './calendar-1-core';
import { plannerWaitForUser } from './calendar-4-planner-notify';
// =========================================================
// ẢNH NỀN MÀN HÌNH KHOÁ — quản lý link ảnh tự cập nhật (Edge Function `wallpaper`).
// Người dùng tạo 1 TOKEN riêng (bảng wallpaper_tokens, RLS chỉ cho chủ sở hữu) -> app dựng link
//   <SUPABASE_URL>/functions/v1/wallpaper?t=<token>&w=..&h=..&accent=..
// Dán link này vào iOS Shortcuts (Automation hằng ngày) / Tasker để điện thoại tự đặt ảnh nền mới.
// Ảnh xem trước trong Cài Đặt dùng chính link đó nên luôn khớp với ảnh sẽ nhận trên điện thoại.
// =========================================================

const WALLPAPER_SIZES = {
    '1179x2556': 'iPhone 15 / 16 / 17',
    '1290x2796': 'iPhone Plus / Pro Max',
    '1170x2532': 'iPhone 12 / 13 / 14',
    '1080x2400': 'Android (FHD+)',
    '1440x3120': 'Android (QHD+)',
};
let wallpaperToken: any = null;
let wallpaperBusy = false;

function wallpaperGenToken() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);                       // 256 bit ngẫu nhiên mật mã học
    let bin = ''; bytes.forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); // base64url, 43 ký tự
}

function wallpaperSize() {
    let saved: string | null = null;
    saved = lsGet(STORAGE_KEYS.wallpaperSize);
    return saved && Object.prototype.hasOwnProperty.call(WALLPAPER_SIZES, saved) ? saved : '1179x2556';
}

function wallpaperUrl(withCacheBust?: boolean) {
    if (!wallpaperToken) return '';
    const [w, h] = (wallpaperSize() as string).split('x');
    const accent = (typeof getSavedAccentColor === 'function' && getSavedAccentColor()) || '';
    let url = `${SUPABASE_URL}/functions/v1/wallpaper?t=${encodeURIComponent(wallpaperToken)}&w=${w}&h=${h}`;
    if (/^#[0-9a-fA-F]{6}$/.test(accent)) url += `&accent=${accent.slice(1)}`;
    if (withCacheBust) url += `&_=${Date.now()}`;
    return url;
}

function wallpaperRender() {
    const box = document.getElementById('wallpaper-box');
    if (!box) return;
    if (!wallpaperToken) {
        box.innerHTML = `
            <button type="button" class="glass-btn" id="wallpaper-create-btn" style="margin-top: 14px;">Create wallpaper link</button>`;
        byId('wallpaper-create-btn').onclick = () => wallpaperSaveToken(false);
        return;
    }
    const sizeOpts = Object.entries(WALLPAPER_SIZES)
        .map(([k, label]) => `<option value="${k}"${k === wallpaperSize() ? ' selected' : ''}>${escapeHtml(label)} (${k.replace('x', '×')})</option>`).join('');
    box.innerHTML = `
        <div class="wallpaper-layout">
            <div class="wallpaper-phone"><div class="wallpaper-phone-screen">
                <img id="wallpaper-preview" alt="Lock screen wallpaper preview">
                <div class="wallpaper-preview-msg" id="wallpaper-preview-msg">Drawing image…</div>
            </div></div>
            <div class="wallpaper-controls">
                <label class="wallpaper-label" for="wallpaper-size">Screen size</label>
                <select id="wallpaper-size" class="wallpaper-input">${sizeOpts}</select>
                <label class="wallpaper-label" for="wallpaper-url">Image link (keep it private: anyone with it can see your schedule)</label>
                <input id="wallpaper-url" class="wallpaper-input" type="text" readonly>
                <div class="wallpaper-actions">
                    <button type="button" class="glass-btn" id="wallpaper-copy">Copy link</button>
                    <button type="button" class="glass-btn" id="wallpaper-download">Download PNG</button>
                    <button type="button" class="glass-btn" id="wallpaper-refresh">Refresh</button>
                </div>
                <div class="wallpaper-actions">
                    <button type="button" class="glass-btn" id="wallpaper-regen">New link (revoke the old one)</button>
                    <button type="button" class="glass-btn" id="wallpaper-delete">Turn off</button>
                </div>
                <details class="wallpaper-help">
                    <summary>How to update daily on iPhone</summary>
                    <ol>
                        <li>Open the <b>Shortcuts</b> app → <b>Automation</b> tab → create a new <b>Time of Day</b> automation (e.g. 06:00, daily, choose “Run Immediately”).</li>
                        <li>Add the <b>Get Contents of URL</b> action and paste the link above.</li>
                        <li>Add the <b>Set Wallpaper</b> action, choose Lock Screen and turn off “Show Preview”.</li>
                    </ol>
                    Android: use Tasker/MacroDroid to download the URL, then set it as the lock screen wallpaper.
                </details>
            </div>
        </div>`;
    wallpaperLoadPreview();
    (document.getElementById('wallpaper-url') as HTMLInputElement).value = wallpaperUrl(false);
    byId('wallpaper-size').onchange = function () {
        lsSet(STORAGE_KEYS.wallpaperSize, (this as HTMLInputElement).value);
        (document.getElementById('wallpaper-url') as HTMLInputElement).value = wallpaperUrl(false);
        wallpaperLoadPreview();
    };
    byId('wallpaper-refresh').onclick = wallpaperLoadPreview;
    byId('wallpaper-copy').onclick = wallpaperCopy;
    byId('wallpaper-download').onclick = wallpaperDownload;
    byId('wallpaper-regen').onclick = async () => {
        if (await showConfirm('The old link will stop working immediately. You will need to paste the new one into Shortcuts/Tasker. Continue?', 'New link')) wallpaperSaveToken(true);
    };
    byId('wallpaper-delete').onclick = async () => {
        if (await showConfirm('Turning this off deletes the current link. The wallpaper already set on your phone is not affected. Continue?', 'Turn off auto wallpaper')) wallpaperDeleteToken();
    };
}

function wallpaperLoadPreview() {
    const img = document.getElementById('wallpaper-preview');
    const msg = document.getElementById('wallpaper-preview-msg');
    if (!img || !msg) return;
    msg.style.display = 'flex'; msg.textContent = 'Drawing image…'; img.style.opacity = '0';
    img.onload = () => { msg.style.display = 'none'; img.style.opacity = '1'; };
    img.onerror = () => {
        msg.style.display = 'flex';
        msg.textContent = 'Preview unavailable. Make sure the “wallpaper” Edge Function is deployed (see supabase/wallpaper_setup.sql).';
    };
    (img as HTMLScriptElement).src = wallpaperUrl(true);
}

async function wallpaperCopy() {
    const url = wallpaperUrl(false);
    try { await navigator.clipboard.writeText(url); showAlert('Wallpaper link copied.', 'Done'); }
    catch (e) {
        const input = document.getElementById('wallpaper-url');
        if (input) { input.focus(); (input as HTMLInputElement).select(); }
        showAlert('Automatic copy failed. The link is selected: press and hold to copy it.', 'Copy manually');
    }
}

async function wallpaperDownload() {
    const btn = document.getElementById('wallpaper-download');
    if (btn) (btn as HTMLInputElement).disabled = true;
    try {
        const res = await fetch(wallpaperUrl(true));
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const blobUrl = URL.createObjectURL(await res.blob());
        const a = document.createElement('a');
        a.href = blobUrl; a.download = `man-hinh-khoa-${fmtLocalDate(new Date())}.png`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
    } catch (e) {
        showAlert('Could not download the image. Check your connection and that the “wallpaper” Edge Function is deployed.', 'Download error');
    } finally { if (btn) (btn as HTMLInputElement).disabled = false; }
}

async function wallpaperSaveToken(isRegen?: boolean) {
    if (wallpaperBusy || !currentUser) return;
    wallpaperBusy = true;
    const token = wallpaperGenToken();
    const { error } = await sbClient.from('wallpaper_tokens')
        .upsert({ user_id: currentUser.id, token }, { onConflict: 'user_id' });
    wallpaperBusy = false;
    if (error) {
        console.error('[Wallpaper] Failed to save token:', error);
        const missing = error.code === '42P01' || /wallpaper_tokens/.test(error.message || '');
        showAlert(missing
            ? 'The wallpaper_tokens table is missing in Supabase. Run supabase/wallpaper_setup.sql first.'
            : 'Could not create the link: ' + error.message, 'Error');
        return;
    }
    wallpaperToken = token;
    wallpaperRender();
    if (isRegen) showAlert('New link created. Remember to update it in Shortcuts/Tasker.', 'Done');
}

async function wallpaperDeleteToken() {
    if (wallpaperBusy || !currentUser) return;
    wallpaperBusy = true;
    const { error } = await sbClient.from('wallpaper_tokens').delete().eq('user_id', currentUser.id);
    wallpaperBusy = false;
    if (error) { showAlert('Could not turn it off: ' + error.message, 'Error'); return; }
    wallpaperToken = null;
    wallpaperRender();
}

async function wallpaperInit() {
    if (!document.getElementById('wallpaper-box')) return;
    if (!(await plannerWaitForUser())) return;
    wallpaperToken = null; // đổi tài khoản không tải lại trang: không được giữ token (link xem lịch) của người trước
    const { data, error } = await sbClient.from('wallpaper_tokens').select('token').eq('user_id', currentUser.id).maybeSingle();
    // Bảng chưa tạo (42P01) = người dùng chưa bật tính năng: vẫn hiện nút tạo, lỗi cụ thể báo khi bấm
    if (!error && data) wallpaperToken = data.token;
    wallpaperRender();
}

// Gọi lại mỗi khi có người dùng MỚI đăng nhập (handleSession ở calendar-1-core.ts) — trước đây chỉ chạy 1 lần lúc
// mở trang: đăng nhập sau 10s thì hộp ảnh nền không bao giờ khởi tạo, đổi tài khoản thì hiện nhầm link của tài khoản cũ.
window.onUserSessionStart = (window.onUserSessionStart || []).concat(wallpaperInit);
