import { parseLocalDateStr, fmtLocalDate } from '../../core/shared';
// Bộ chọn ngày/giờ tự vẽ cho popup planner (thay bảng mặc định của trình duyệt).
// Input gốc vẫn giữ (chỉ ẩn) nên code đọc/ghi .value cũ không cần sửa.
function initPlannerPickers() {
    const ids = ['planner-editor-date', 'planner-editor-start', 'planner-editor-end'];
    const inputs = ids.map(id => (document.getElementById(id) as HTMLInputElement | null));
    const [dateIn, startIn, endIn] = inputs;
    if (!dateIn || !startIn || !endIn || dateIn.dataset.ppInit) return;
    dateIn.dataset.ppInit = '1';

    const panel = document.createElement('div');
    panel.className = 'pp-panel';
    panel.hidden = true;
    /** @type {HTMLInputElement | null} */
    let active: any = null;
    let view = new Date();
    const two = (/** @type {number} */ n: number) => String(n).padStart(2, '0');
    const proto = (Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value') as PropertyDescriptor);
    const triggers = new Map();

    function close() {
        panel.hidden = true;
        active = null;
        triggers.forEach(t => t.setAttribute('aria-expanded', 'false'));
    }

    function label(/** @type {HTMLInputElement} */ input: HTMLInputElement) {
        const v = input.value;
        if (input !== dateIn) return v || '--:--';
        const d = parseLocalDateStr(v);
        if (!d) return 'Pick a date';
        const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
        return `${dow}, ${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
    }

    function pick(/** @type {string} */ value: string) {
        if (!active) return;
        active.value = value;
        active.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function renderDate() {
        const y = view.getFullYear(), m = view.getMonth();
        const offset = (new Date(y, m, 1).getDay() + 6) % 7;
        const today = fmtLocalDate(new Date());
        let days = '<span></span>'.repeat(offset);
        for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
            const s = fmtLocalDate(new Date(y, m, d));
            const off = !!dateIn && !!dateIn.min && s < dateIn.min;
            const cls = `cdp-day${off ? ' cdp-past' : ''}${s === today ? ' cdp-today' : ''}${s === dateIn?.value ? ' cdp-selected' : ''}`;
            days += `<button type="button" class="${cls}" data-date="${s}"${off ? ' disabled' : ''}>${d}</button>`;
        }
        panel.innerHTML = `
            <div class="cdp-header">
                <button type="button" class="cdp-nav" data-nav="-1" aria-label="Previous month">‹</button>
                <span class="cdp-month-label">${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m]} ${y}</span>
                <button type="button" class="cdp-nav" data-nav="1" aria-label="Next month">›</button>
            </div>
            <div class="cdp-weekdays"><span>T2</span><span>T3</span><span>T4</span><span>T5</span><span>T6</span><span>T7</span><span>CN</span></div>
            <div class="cdp-days">${days}</div>`;
    }

    function renderTime() {
        const [h, m] = (active?.value || '08:00').split(':').map(Number);
        const col = (/** @type {string} */ kind: string, /** @type {number} */ len: number, /** @type {number} */ step: any, /** @type {number} */ cur: any, /** @type {string} */ name: string) =>
            `<div class="pp-col" role="group" aria-label="${name}">${Array.from({ length: len }, (_, i) =>
                `<button type="button" class="pp-item${i * step === cur ? ' on' : ''}" data-${kind}="${i * step}">${two(i * step)}</button>`).join('')}</div>`;
        panel.innerHTML = `<div class="pp-head"><span>Hour</span><span>Minute</span></div>
            <div class="pp-cols">${col('h', 24, 1, h, 'Hour')}${col('m', 12, 5, m, 'Minute')}</div>`;
    }

    // Bảng chọn nổi đè lên popup: đặt dưới nút, thiếu chỗ thì lật lên, luôn nằm trong màn hình
    function place(/** @type {HTMLElement} */ btn: HTMLElement) {
        const r = btn.getBoundingClientRect(), pad = 8;
        panel.style.width = (active === dateIn ? Math.min(280, innerWidth - 2 * pad) : Math.max(active?.tagName === 'SELECT' ? 210 : 160, r.width)) + 'px';
        const w = panel.offsetWidth, h = panel.offsetHeight;
        const top = r.bottom + 6 + h <= innerHeight - pad || r.top - 6 - h < pad ? r.bottom + 6 : r.top - 6 - h;
        panel.style.left = Math.max(pad, Math.min(innerWidth - w - pad, r.left + (r.width - w) / 2)) + 'px';
        panel.style.top = Math.max(pad, Math.min(innerHeight - h - pad, top)) + 'px';
    }

    inputs.forEach(node => {
        const input = (node as HTMLInputElement);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = input.className + ' pp-trigger';
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-label', input === dateIn ? 'Pick a date' : input === startIn ? 'Start time' : 'End time');
        input.after(btn);
        input.style.display = 'none';
        triggers.set(input, btn);
        const sync = () => { btn.textContent = label(input); };
        // Code popup gán thẳng .value (không phát sự kiện) -> bắt ở setter để chữ trên nút luôn khớp
        Object.defineProperty(input, 'value', {
            configurable: true,
            get: () => proto.get?.call(input),
            set: v => { proto.set?.call(input, v); sync(); }
        });
        // Ô ngày nháy đỏ khi chọn ngày đã qua -> chuyển hiệu ứng sang nút
        new MutationObserver(() => btn.classList.toggle('is-invalid', input.classList.contains('is-invalid')))
            .observe(input, { attributes: true, attributeFilter: ['class'] });
        sync();
        btn.addEventListener('click', () => {
            if (active === input) { close(); return; }
            close();
            active = input;
            btn.setAttribute('aria-expanded', 'true');
            // Gắn trong #planner-editor (ngoài khung cuộn): không làm popup phình, bấm vào không bị tính là bấm ra ngoài
            document.getElementById('planner-editor')?.appendChild(panel);
            panel.hidden = false;
            if (input === dateIn) {
                const d = parseLocalDateStr(input.value) || new Date();
                view = new Date(d.getFullYear(), d.getMonth(), 1);
                renderDate();
            } else renderTime();
            place(btn);
            panel.querySelectorAll('.pp-col').forEach(c => {
                const on = (c.querySelector('.on') as HTMLElement | null);
                if (on) c.scrollTop = on.offsetTop - (c.clientHeight - on.offsetHeight) / 2;
            });
        });
    });

    panel.addEventListener('click', e => {
        e.stopPropagation();
        const b = ((e.target as Element).closest('button') as HTMLButtonElement | null);
        if (!b || !active) return;
        const { nav, date, h, m, opt } = b.dataset;
        if (opt !== undefined) { pick(opt); close(); }
        else if (nav) { view.setMonth(view.getMonth() + Number(nav)); renderDate(); }
        else if (date) { pick(date); close(); }
        else {
            const [oh, om] = (active.value || '08:00').split(':');
            pick(`${h !== undefined ? two(Number(h)) : oh}:${m !== undefined ? two(Number(m)) : om}`);
            if (m !== undefined) close(); // chọn phút là xong
            else b.parentElement?.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        }
    });

    // Hai ô <select> của popup (nhắc trước, số tuần lặp): cùng kiểu danh sách nổi
    ['planner-editor-remind', 'planner-repeat-weeks'].forEach(id => {
        const sel = (document.getElementById(id) as HTMLSelectElement | null);
        if (!sel) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = sel.className + ' pp-trigger pp-select';
        btn.setAttribute('aria-expanded', 'false');
        sel.after(btn);
        sel.style.display = 'none';
        triggers.set(sel, btn);
        const sync = () => { btn.textContent = sel.selectedOptions[0]?.textContent || ''; };
        const sp = (Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value') as PropertyDescriptor);
        Object.defineProperty(sel, 'value', {
            configurable: true,
            get: () => sp.get?.call(sel),
            set: v => { sp.set?.call(sel, v); sync(); }
        });
        new MutationObserver(sync).observe(sel, { childList: true, subtree: true, characterData: true });
        sync();
        btn.addEventListener('click', e => {
            e.preventDefault(); // nút nằm trong <label>
            if (active === (sel as any)) { close(); return; }
            close();
            active = (sel as any);
            btn.setAttribute('aria-expanded', 'true');
            panel.replaceChildren(...[...sel.options].map(o => {
                const item = document.createElement('button');
                item.type = 'button';
                item.className = 'pp-item pp-option' + (o.selected ? ' on' : '');
                item.dataset.opt = o.value;
                item.textContent = o.textContent;
                return item;
            }));
            document.getElementById('planner-editor')?.appendChild(panel);
            panel.hidden = false;
            place(btn);
        });
    });

    // Bấm chỗ khác, cuộn popup hoặc đổi cỡ màn hình thì thu bảng lại
    document.addEventListener('pointerdown', e => {
        const t = (e.target as Node);
        if (!panel.hidden && !panel.contains(t) && ![...triggers.values()].some(b => b.contains(t))) close();
    }, true);
    document.addEventListener('scroll', e => { if (!panel.hidden && !panel.contains((e.target as Node))) close(); }, true);
    window.addEventListener('resize', close);

    // Đóng popup hoặc mở việc khác thì thu bảng chọn lại
    const editor = document.getElementById('planner-editor');
    if (editor) new MutationObserver(close).observe(editor, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) close(); });
}

initPlannerPickers();
