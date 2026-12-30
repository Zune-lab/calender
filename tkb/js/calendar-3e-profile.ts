// @ts-check
// Mục Hồ sơ trong tab Cài Đặt (trước đây là trang profile/ riêng).
import { byId, isSafeImageSrc } from '../../core/shared';
import { sbClient, currentUser, renderHeaderProfile } from './calendar-1-core';

let base64Image: string | null = null;
let profileDirty = false;
let loadedFor = '';

const input = (id: string) => byId(id) as HTMLInputElement;

function setStatus(text: string, kind = '') {
    byId('save-status').textContent = text;
    byId('save-status').className = `save-status ${kind}`;
}

function markProfileDirty() {
    profileDirty = true;
    setStatus('Unsaved changes', 'dirty');
}

function showAvatar(src: string | null) {
    const box = byId('avatar-container');
    box.textContent = '';
    const el = document.createElement(src && isSafeImageSrc(src) ? 'img' : 'i');
    if (el instanceof HTMLImageElement) el.src = src!;
    else el.className = 'fas fa-user-astronaut';
    box.appendChild(el);
    byId('remove-avatar-btn').style.display = src ? 'inline-flex' : 'none';
}

function updateIdentityPreview() {
    byId('avatar-name-preview').textContent = input('display-name').value.trim() || 'No name set';
    byId('avatar-email-preview').textContent = input('hide-email-toggle').checked
        ? 'Your email is hidden from others' : (currentUser?.email || '');
}

// Đổ dữ liệu 1 lần cho mỗi người dùng -> chuyển qua lại giữa các mục không mất phần đang sửa.
function fillProfile() {
    if (!currentUser || loadedFor === currentUser.id) return;
    loadedFor = currentUser.id;
    profileDirty = false;
    setStatus('');
    const meta = currentUser.user_metadata || {};
    base64Image = meta.avatar || null;
    showAvatar(base64Image);
    input('display-name').value = meta.full_name || '';
    input('hide-email-toggle').checked = !!meta.hide_email;
    byId('profile-email').textContent = currentUser.email || '—';
    byId('user-joined').textContent = currentUser.created_at ? new Date(currentUser.created_at).toLocaleDateString('vi-VN') : '—';
    updateIdentityPreview();
}

export function showSettingsSection(name: string) {
    for (const el of document.querySelectorAll<HTMLElement>('[data-settings-section]')) el.hidden = el.dataset.settingsSection !== name;
    for (const el of document.querySelectorAll<HTMLElement>('[data-settings-go]')) el.classList.toggle('active', el.dataset.settingsGo === name);
    if (name === 'profile') fillProfile();
}

async function saveProfile() {
    if (!sbClient || !currentUser) { setStatus('Not connected to Supabase, cannot save.', 'err'); return; }
    const btn = byId('profile-save-btn') as HTMLButtonElement;
    btn.disabled = true;
    setStatus('SYNCING...');
    try {
        const { data, error } = await sbClient.auth.updateUser({
            data: { avatar: base64Image, full_name: input('display-name').value.trim(), hide_email: input('hide-email-toggle').checked },
        });
        if (error) throw error;
        profileDirty = false;
        setStatus('Profile saved!', 'ok');
        if (data?.user) renderHeaderProfile(data.user);
    } catch (err: any) {
        setStatus('Error: ' + err.message, 'err');
    }
    btn.disabled = false;
}

byId('display-name').addEventListener('input', () => { markProfileDirty(); updateIdentityPreview(); });
byId('hide-email-toggle').addEventListener('change', () => { markProfileDirty(); updateIdentityPreview(); });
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
        img.onerror = function() { setStatus('Could not read this image. Choose another JPG, PNG or WebP file.', 'err'); };
        img.src = (event.target?.result as string);
    };
    reader.readAsDataURL(file);
});

byId('remove-avatar-btn').addEventListener('click', () => {
    base64Image = null;
    showAvatar(null);
    input('file-input').value = '';
    markProfileDirty();
});
byId('profile-save-btn').addEventListener('click', saveProfile);
byId('profile-logout-btn').addEventListener('click', () => {
    if (profileDirty && !confirm('You have unsaved changes. Log out anyway?')) return;
    profileDirty = false;
    window.logout();
});
window.addEventListener('beforeunload', (e) => {
    if (profileDirty) { e.preventDefault(); e.returnValue = ''; }
});
for (const el of document.querySelectorAll<HTMLElement>('[data-settings-go]')) {
    el.addEventListener('click', () => showSettingsSection(el.dataset.settingsGo!));
}
