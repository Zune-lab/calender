// Bộ chọn ngày/giờ tự vẽ cho popup planner (thay bảng mặc định của trình duyệt).
// Input gốc vẫn giữ (chỉ ẩn) nên code đọc/ghi .value cũ không cần sửa.
function initPlannerPickers() {
    const ids = ['planner-editor-date', 'planner-editor-start', 'planner-editor-end'];
    const inputs = ids.map(id => /** @type {HTMLInputElement | null} */ (document.getElementById(id)));
    const [dateIn, startIn, endIn] = inputs;
    if (!dateIn || !startIn || !endIn || dateIn.dataset.ppInit) return;
    dateIn.dataset.ppInit = '1';

    const panel = document.createElement('div');
    panel.className = 'pp-panel';
    panel.hidden = true;
    /** @type {HTMLInputElement | null} */
    let active = null;
    let view = new Date();
    const two = (/** @type {number} */ n) => String(n).padStart(2, '0');
    const proto = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'));
    const triggers = new Map();

    function close() {
        panel.hidden = true;
        active = null;
        triggers.forEach(t => t.setAttribute('aria-expanded', 'false'));
    }
    const fit = () => { if (typeof plannerFitEditor === 'function') plannerFitEditor(); };

    function label(/** @type {HTMLInputElement} */ input) {
        const v = input.value;
        if (input !== dateIn) return v || '--:--';
        const d = parseLocalDateStr(v);
        if (!d) return 'Chọn ngày';
        const dow = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'][d.getDay()];
        return `${dow}, ${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
    }

    function pick(/** @type {string} */ value) {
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
                <button type="button" class="cdp-nav" data-nav="-1" aria-label="Tháng trước">‹</button>
                <span class="cdp-month-label">Tháng ${m + 1}, ${y}</span>
                <button type="button" class="cdp-nav" data-nav="1" aria-label="Tháng sau">›</button>
            </div>
            <div class="cdp-weekdays"><span>T2</span><span>T3</span><span>T4</span><span>T5</span><span>T6</span><span>T7</span><span>CN</span></div>
            <div class="cdp-days">${days}</div>`;
    }

    function renderTime() {
        const [h, m] = (active?.value || '08:00').split(':').map(Number);
        const cell = (/** @type {string} */ kind, /** @type {number} */ n, /** @type {boolean} */ on) =>
            `<button type="button" class="cdp-day${on ? ' cdp-selected' : ''}" data-${kind}="${n}">${two(n)}</button>`;
        panel.innerHTML = `
            <div class="pp-label">Giờ</div>
            <div class="pp-grid">${Array.from({ length: 24 }, (_, i) => cell('h', i, i === h)).join('')}</div>
            <div class="pp-label">Phút</div>
            <div class="pp-grid">${Array.from({ length: 12 }, (_, i) => cell('m', i * 5, i * 5 === m)).join('')}</div>`;
    }

    inputs.forEach(node => {
        const input = /** @type {HTMLInputElement} */ (node);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = input.className + ' pp-trigger';
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-label', input === dateIn ? 'Chọn ngày' : input === startIn ? 'Giờ bắt đầu' : 'Giờ kết thúc');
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
            if (active === input) { close(); fit(); return; }
            close();
            active = input;
            btn.setAttribute('aria-expanded', 'true');
            (input === dateIn ? btn : /** @type {Element} */ (startIn.parentElement)).after(panel);
            panel.classList.toggle('pp-for-date', input === dateIn);
            if (input === dateIn) {
                const d = parseLocalDateStr(input.value) || new Date();
                view = new Date(d.getFullYear(), d.getMonth(), 1);
                renderDate();
            } else renderTime();
            panel.hidden = false;
            fit();
        });
    });

    panel.addEventListener('click', e => {
        e.stopPropagation();
        const b = /** @type {HTMLButtonElement | null} */ (/** @type {Element} */ (e.target).closest('button'));
        if (!b || !active) return;
        const { nav, date, h, m } = b.dataset;
        if (nav) { view.setMonth(view.getMonth() + Number(nav)); renderDate(); }
        else if (date) { pick(date); close(); }
        else {
            const [oh, om] = (active.value || '08:00').split(':');
            pick(`${h !== undefined ? two(Number(h)) : oh}:${m !== undefined ? two(Number(m)) : om}`);
            if (m !== undefined) close(); else renderTime();
        }
        fit();
    });

    // Đóng popup hoặc mở việc khác thì thu bảng chọn lại
    const editor = document.getElementById('planner-editor');
    if (editor) new MutationObserver(close).observe(editor, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) { close(); fit(); } });
}

initPlannerPickers();
