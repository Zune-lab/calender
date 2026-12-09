// @ts-check
// ===== calendar-5-planner-ui.js =====
// Phần 5/5 của calendar.js. Nạp SAU calendar-4-planner-notify.js (dùng chung các hằng số/hàm
// khai báo ở đó, ví dụ PLANNER_HOUR_PX, fmtLocalDate...).
// Nội dung: dựng lưới tuần Kế Hoạch Ngày, kéo-thả tạo/sửa/xoá khối việc, popup sửa việc.

// ---- Không cho thêm/dời việc về NGÀY ĐÃ QUA (so chuỗi YYYY-MM-DD là đủ, vì cùng định dạng) ----
// Việc đã có ở ngày cũ vẫn sửa/tick/xóa bình thường; chỉ chặn TẠO MỚI và DỜI SANG ngày cũ khác.
function plannerIsPastDate(dateStr) {
    return !!dateStr && dateStr < fmtLocalDate(new Date());
}

function initDayPlanner() {
    const header = document.getElementById('planner-week-header');
    const hoursCol = document.getElementById('planner-hours-col');
    const tracksWrap = document.getElementById('planner-week-tracks');
    if (!header || !hoursCol || !tracksWrap) return;

    if (!plannerBuilt) {
        plannerBuilt = true;

        let hoursHtml = '';
        for (let h = 0; h < 24; h++) {
            hoursHtml += `<div class="planner-hour-label" style="height:${PLANNER_HOUR_PX}px;">${String(h).padStart(2, '0')}:00</div>`;
        }
        hoursCol.innerHTML = hoursHtml;

        // 7 ô header + 7 cột ngày (Thứ 2 -> Chủ Nhật)
        let headerHtml = '';
        let tracksHtml = '';
        for (let i = 0; i < 7; i++) {
            headerHtml += `<div class="planner-day-header" id="planner-dh-${i}"><span class="dh-name"></span><span class="dh-date"></span></div>`;
            tracksHtml += `<div class="planner-day-col" id="planner-col-${i}" data-index="${i}" style="height:${24 * PLANNER_HOUR_PX}px;"></div>`;
        }
        header.insertAdjacentHTML('beforeend', headerHtml);
        tracksWrap.innerHTML = tracksHtml;

        // 7 cột "cả ngày" (xem renderPlannerAllDay() — hiện Ghi chú/Công việc sắp tới Hạn)
        const alldayRow = document.getElementById('planner-allday-row');
        if (alldayRow) {
            let alldayHtml = '';
            for (let i = 0; i < 7; i++) {
                alldayHtml += `<div class="planner-allday-col" id="planner-allday-${i}"></div>`;
            }
            alldayRow.insertAdjacentHTML('beforeend', alldayHtml);
            // Bấm vào 1 thẻ "cả ngày" bất kỳ -> tick Hoàn thành (dùng lại đúng markTaskDone()
            // đã có ở calendar-2-timetable-modal.js), rồi tải lại dải này để thẻ biến mất ngay.
            alldayRow.addEventListener('click', async (e) => {
                const chip = /** @type {HTMLButtonElement} */ (/** @type {Element} */ (e.target).closest('.planner-allday-chip'));
                if (!chip || chip.disabled) return;
                const id = chip.dataset.id; // giữ nguyên chuỗi (parseInt làm hỏng id dạng UUID)
                if (!id) return;
                chip.disabled = true;
                await window.markTaskDone(id);
                loadPlannerBlocks();
            });
        }

        tracksWrap.addEventListener('pointerdown', onPlannerTracksPointerDown);

        buildPlannerColorSwatches();

        // Chọn nhanh độ dài: giờ kết thúc = giờ bắt đầu + N phút (không cần gõ/canh giờ kết thúc)
        const durWrap = document.getElementById('planner-editor-dur');
        if (durWrap) {
            durWrap.addEventListener('click', (e) => {
                const btn = /** @type {HTMLButtonElement} */ (/** @type {Element} */ (e.target).closest('button[data-min]'));
                if (!btn) return;
                const st = plannerParseHM(/** @type {HTMLInputElement} */ (document.getElementById('planner-editor-start')).value);
                if (st === null) return;
                const end = Math.min(1440, st + parseInt(btn.dataset.min, 10));
                /** @type {HTMLInputElement} */ (document.getElementById('planner-editor-end')).value = plannerFmtHM(end);
                durWrap.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
            });
        }

        const saveBtn = document.getElementById('planner-editor-save');
        const delBtn = document.getElementById('planner-editor-delete');
        const titleInput = document.getElementById('planner-editor-title');
        const startInput = document.getElementById('planner-editor-start');
        const endInput = document.getElementById('planner-editor-end');
        if (saveBtn) saveBtn.addEventListener('click', savePlannerEditor);
        if (delBtn) delBtn.addEventListener('click', deletePlannerEditorBlock);
        [titleInput, startInput, endInput].forEach(inp => {
            if (!inp) return;
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); savePlannerEditor(); }
                if (e.key === 'Escape') { e.preventDefault(); closePlannerEditor(); }
            });
        });

        if (plannerNowTimer) clearInterval(plannerNowTimer);
        // Tab ẩn thì bỏ qua; hiện lại thì vẽ bù ngay (đường kẻ "bây giờ" chỉ là phần hiển thị).
        plannerNowTimer = setInterval(() => { if (!document.hidden) renderPlannerNowLine(); }, 60000);
        if (!plannerNowVisBound) {
            plannerNowVisBound = true;
            document.addEventListener('visibilitychange', () => { if (!document.hidden && plannerNowTimer) renderPlannerNowLine(); });
        }
    }

    plannerNeedScrollNow = true; // vừa mở tab -> lần vẽ lưới tới sẽ tự cuộn tới giờ hiện tại
    updatePlannerWeekHeader();
    updatePlannerWeekLabel();
    if (typeof initPlannerViewMode === 'function') initPlannerViewMode();
}

// ---- Tự cuộn lưới tới giờ hiện tại + thêm nhanh (đỡ phải cuộn/canh ngón tay trên điện thoại) ----
let plannerNeedScrollNow = false;

// Cuộn lưới sao cho mốc `min` (phút trong ngày) nằm cách mép trên vùng nhìn thấy ~1,5 giờ.
// opts.ifHidden: chỉ cuộn khi mốc đó đang nằm NGOÀI vùng nhìn thấy (dùng sau khi lưu việc mới).
function plannerScrollToMinute(min, opts) {
    opts = opts || {};
    const wrapper = document.getElementById('planner-wrapper');
    const body = wrapper ? wrapper.querySelector('.planner-grid-body') : null;
    if (!wrapper || !body || !wrapper.clientHeight) return;
    const head = wrapper.querySelector('.planner-sticky-head');
    const headH = head ? /** @type {HTMLElement} */ (head).offsetHeight : 0;
    const bodyTop = body.getBoundingClientRect().top - wrapper.getBoundingClientRect().top + wrapper.scrollTop;
    const y = bodyTop + (min / 60) * PLANNER_HOUR_PX;          // vị trí mốc trong nội dung cuộn
    const visTop = wrapper.scrollTop + headH;                    // mép trên vùng nhìn thấy (dưới header dính)
    const visBottom = wrapper.scrollTop + wrapper.clientHeight;
    if (opts.ifHidden && y >= visTop && y + PLANNER_HOUR_PX * 0.5 <= visBottom) return;
    wrapper.scrollTo({ top: Math.max(0, y - headH - PLANNER_HOUR_PX * 1.5), behavior: opts.smooth ? 'smooth' : 'auto' });
}

// Gọi sau khi lưới đã vẽ: tuần hiện tại -> cuộn tới "bây giờ"; tuần khác -> cuộn tới 07:00.
function plannerApplyInitialScroll(smooth) {
    if (!plannerNeedScrollNow) return;
    plannerNeedScrollNow = false;
    requestAnimationFrame(() => {
        const isThisWeek = plannerIsSameDate(plannerGetMonday(new Date()), plannerWeekStart);
        const now = new Date();
        plannerScrollToMinute(isThisWeek ? now.getHours() * 60 + now.getMinutes() : 7 * 60, { smooth });
    });
}

window.goToPlannerNow = function () {
    plannerNeedScrollNow = true;
    if (!plannerIsSameDate(plannerGetMonday(new Date()), plannerWeekStart)) {
        window.goToPlannerThisWeek(); // đang ở tuần khác -> về tuần này (tự cuộn sau khi tải xong)
        return;
    }
    plannerApplyInitialScroll(true);
};

// Nút "+ Thêm việc": mở popup giữa màn hình, sẵn HÔM NAY + giờ hiện tại (làm tròn lên 5 phút), dài 1 giờ.
window.openPlannerQuickAdd = function () {
    const now = new Date();
    let start = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 5) * 5;
    start = Math.min(start, 1440 - PLANNER_MIN_DURATION);
    const end = Math.min(1440, start + 60);
    const dateStr = fmtLocalDate(now);
    const existingCount = (plannerBlocksByDate[dateStr] || []).length;
    openPlannerEditor({
        id: null, dateStr, title: '', start_min: start, end_min: end,
        color: PLANNER_COLORS[existingCount % PLANNER_COLORS.length], centered: true
    });
};

// Chuyển lưới sang tuần chứa `dateStr` rồi tải lại (dùng khi việc vừa lưu/dời nằm ngoài tuần đang xem)
async function plannerShowWeekOf(dateStr) {
    plannerWeekStart = plannerGetMonday(parseLocalDateStr(dateStr) || new Date());
    updatePlannerWeekHeader();
    updatePlannerWeekLabel();
    await loadPlannerBlocks();
}

function buildPlannerColorSwatches() {
    const wrap = document.getElementById('planner-editor-colors');
    if (!wrap || wrap.dataset.built) return;
    wrap.dataset.built = '1';
    wrap.innerHTML = PLANNER_COLORS.map(c => `<button type="button" class="planner-color-swatch" data-color="${c}" style="--sw-color:${c}"></button>`).join('');
    wrap.querySelectorAll('.planner-color-swatch').forEach(btn => {
        btn.addEventListener('click', () => {
            wrap.querySelectorAll('.planner-color-swatch').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
        });
    });
}

function updatePlannerWeekHeader() {
    const dates = plannerWeekDates();
    const today = new Date();
    dates.forEach((d, i) => {
        const cell = document.getElementById(`planner-dh-${i}`);
        const col = document.getElementById(`planner-col-${i}`);
        if (!cell || !col) return;
        const isToday = plannerIsSameDate(d, today);
        /** @type {HTMLElement} */ (cell.querySelector('.dh-name')).innerText = plannerDayName(d);
        /** @type {HTMLElement} */ (cell.querySelector('.dh-date')).innerText = fmtDM(d);
        cell.classList.toggle('is-today', isToday);
        col.classList.toggle('is-today-col', isToday);
        col.dataset.date = fmtLocalDate(d);
        col.classList.toggle('is-past-col', plannerIsPastDate(col.dataset.date));
    });
}

function updatePlannerWeekLabel() {
    const label = document.getElementById('planner-week-text');
    if (!label) return;
    const dates = plannerWeekDates();
    const start = dates[0], end = dates[6];
    const today = new Date();
    const isThisWeek = plannerIsSameDate(plannerGetMonday(today), plannerWeekStart);
    const rangeText = `${fmtDM(start)} - ${fmtDM(end)}`;
    label.innerText = isThisWeek ? `Tuần này, ${rangeText}` : `Tuần ${rangeText}`;
}

window.changePlannerWeek = function(delta) {
    const d = new Date(plannerWeekStart);
    d.setDate(d.getDate() + delta * 7);
    plannerWeekStart = d;
    updatePlannerWeekHeader();
    updatePlannerWeekLabel();
    loadPlannerBlocks();
};

window.goToPlannerThisWeek = function() {
    plannerNeedScrollNow = true;
    plannerWeekStart = plannerGetMonday(new Date());
    updatePlannerWeekHeader();
    updatePlannerWeekLabel();
    loadPlannerBlocks();
};

let _plannerLoadSeq = 0;
async function loadPlannerBlocks() {
    if (!currentUser) return;
    const loadSeq = ++_plannerLoadSeq; // bấm đổi tuần liên tiếp: chỉ lần gọi MỚI NHẤT được vẽ
    const tracksWrap = document.getElementById('planner-week-tracks');
    if (!tracksWrap) return;
    closePlannerEditor();

    // TỰ ĐỘNG XOÁ HẲN các việc ĐÃ TICK XONG quá 7 NGÀY khỏi bảng daily_plans, giải phóng dữ
    // liệu Supabase — chạy NGẦM mỗi lần vào tab Kế Hoạch (không đợi, không chặn tải tuần hiện
    // tại), và lọc thẳng ở DB bằng is_done + plan_date thay vì tải hết dữ liệu về rồi lọc, nên
    // KHÔNG phụ thuộc đang xem đúng tuần nào — việc cũ ở tuần khác (không phải tuần đang mở)
    // vẫn bị dọn đúng hạn. Cùng kiểu với cách loadExams() tự xóa lịch thi cũ quá 14 ngày.
    // Chỉ dọn tối đa 1 lần/ngày/thiết bị (trước đây 1 lệnh DELETE mỗi lần chuyển tab/đổi tuần).
    const cleanupDayKey = fmtLocalDate(new Date());
    if (navigator.onLine !== false && lsGet(STORAGE_KEYS.plannerCleanupDay) !== cleanupDayKey) {
        lsSet(STORAGE_KEYS.plannerCleanupDay, cleanupDayKey);
        const cleanupCutoff = new Date(); cleanupCutoff.setHours(0, 0, 0, 0); cleanupCutoff.setDate(cleanupCutoff.getDate() - 7);
        sbClient.from('daily_plans').delete()
            .eq('user_id', currentUser.id).eq('is_done', true).lt('plan_date', fmtLocalDate(cleanupCutoff))
            .then(({ error: cleanupErr }) => {
                if (cleanupErr) console.warn('[Planner] Lỗi tự xóa việc đã xong quá hạn:', cleanupErr.message);
            });
    }

    // Chế độ "Tổng quan" (calendar-5b-planner-overview.js) tự tải lưới 5 tuần của nó.
    if (typeof plannerViewMode !== 'undefined' && plannerViewMode === 'overview') {
        loadPlannerOverview();
        return;
    }

    const dates = plannerWeekDates();
    const startStr = fmtLocalDate(dates[0]);
    const endStr = fmtLocalDate(dates[6]);

    // 2 truy vấn độc lập -> chạy song song (trước đây nối đuôi nhau)
    const [{ data, error }, { data: dueItems, error: dueErr }] = await Promise.all([
        offlineRead(`plans:${startStr}:${endStr}`, () => sbClient.from('daily_plans')
            .select('*')
            .eq('user_id', currentUser.id)
            .gte('plan_date', startStr)
            .lte('plan_date', endStr)
            .order('start_min', { ascending: true })),
        offlineRead(`due:${startStr}:${endStr}`, () => sbClient.from('subject_details')
            .select('id, content, type, due_date, priority')
            .eq('user_id', currentUser.id)
            .eq('status', 'upcoming')
            .gte('due_date', startStr)
            .lte('due_date', endStr))
    ]);
    if (loadSeq !== _plannerLoadSeq) return; // đã có lần tải mới hơn (đổi tuần tiếp) -> bỏ kết quả cũ

    plannerBlocksByDate = {};
    dates.forEach(d => { plannerBlocksByDate[fmtLocalDate(d)] = []; });

    if (error) {
        console.error('[Planner] Lỗi tải kế hoạch tuần:', error.message);
        if (typeof showAlert === 'function') showAlert('Không tải được Kế Hoạch Ngày. Vui lòng kiểm tra mạng rồi đổi tuần/tải lại.', 'Lỗi kết nối');
    } else {
        (data || []).forEach(r => {
            const key = r.plan_date;
            if (!plannerBlocksByDate[key]) plannerBlocksByDate[key] = [];
            plannerBlocksByDate[key].push({ id: r.id, title: r.title || '', start_min: r.start_min, end_min: r.end_min, color: r.color || PLANNER_COLORS[0], priority: r.priority || 'normal', is_done: !!r.is_done });
        });
    }
    renderPlannerBlocks();
    renderPlannerNowLine();
    plannerApplyInitialScroll(false);

    // DẢI "CẢ NGÀY": dữ liệu dueItems đã tải song song ở trên.
    plannerAllDayByDate = {};
    dates.forEach(d => { plannerAllDayByDate[fmtLocalDate(d)] = []; });
    if (dueErr) {
        console.error('[Planner] Lỗi tải Ghi chú/Công việc sắp tới Hạn:', dueErr.message);
    } else {
        (dueItems || []).forEach(item => {
            if (!plannerAllDayByDate[item.due_date]) plannerAllDayByDate[item.due_date] = [];
            plannerAllDayByDate[item.due_date].push(item);
        });
    }
    renderPlannerAllDay();
}

let plannerAllDayByDate = {}; // { 'YYYY-MM-DD': [ {id, content, type, due_date, priority} ] }

function renderPlannerAllDay() {
    const dates = plannerWeekDates();
    let hasAny = false;
    dates.forEach((d, i) => {
        const col = document.getElementById(`planner-allday-${i}`);
        if (!col) return;
        const items = plannerAllDayByDate[fmtLocalDate(d)] || [];
        if (items.length) hasAny = true;
        col.innerHTML = items.map(item => {
            const info = getPriorityInfo(item.priority);
            const label = item.type === 'task' ? 'Công việc' : 'Ghi chú';
            const safeContent = escapeHtml(item.content || '(không có nội dung)');
            return `<button type="button" class="planner-allday-chip" style="--chip-color:${info.color}" data-id="${item.id}" title="${label}: ${safeContent} — bấm để đánh dấu Hoàn thành">` +
                `<span class="allday-chip-dot"></span><span class="allday-chip-text">${safeContent}</span></button>`;
        }).join('');
    });
    const row = document.getElementById('planner-allday-row');
    if (row) row.classList.toggle('is-empty', !hasAny);
}

function renderPlannerNowLine() {
    document.querySelectorAll('.planner-now-line').forEach(el => el.remove());
    const dates = plannerWeekDates();
    const today = new Date();
    const idx = dates.findIndex(d => plannerIsSameDate(d, today));
    if (idx === -1) return;
    const col = document.getElementById(`planner-col-${idx}`);
    if (!col) return;
    const min = today.getHours() * 60 + today.getMinutes();
    const line = document.createElement('div');
    line.className = 'planner-now-line';
    line.style.top = ((min / 60) * PLANNER_HOUR_PX) + 'px';
    line.innerHTML = '<span></span>';
    col.appendChild(line);
}

// ---- Chia cột khi nhiều việc trùng giờ trong cùng 1 ngày (kiểu Google Calendar) ----
// Trước đây mọi .planner-block đều full chiều ngang cột (left:5px; right:5px) -> nếu 2 việc
// trùng giờ, việc render sau sẽ NẰM ĐÈ HOÀN TOÀN lên việc render trước, che mất tiêu đề/nút tick,
// không thao tác được. Thuật toán dưới đây gom các việc chồng giờ thành từng "cụm" (group), rồi
// gán mỗi việc 1 cột trong cụm đó (interval graph coloring tham lam) để chúng nằm CẠNH NHAU thay
// vì đè lên nhau, y như cách Google Calendar / Outlook vẫn làm.
const PLANNER_COL_GAP = 4;  // px hở giữa 2 cột việc trùng giờ
const PLANNER_COL_EDGE = 5; // px lề trái/phải mặc định của khối (giữ nguyên như bản cũ)

function computePlannerDayLayout(blocks) {
    const layout = new Map();
    if (!blocks || blocks.length === 0) return layout;

    // 1) Sắp theo giờ bắt đầu, rồi gom thành từng cụm việc chồng giờ liên tiếp nhau
    const sorted = blocks.slice().sort((a, b) => a.start_min - b.start_min || a.end_min - b.end_min);
    const groups = [];
    let group = [];
    let groupEnd = -Infinity;
    sorted.forEach(b => {
        if (group.length === 0 || b.start_min < groupEnd) {
            group.push(b);
            groupEnd = Math.max(groupEnd, b.end_min);
        } else {
            groups.push(group);
            group = [b];
            groupEnd = b.end_min;
        }
    });
    if (group.length) groups.push(group);

    // 2) Trong mỗi cụm, gán cột theo kiểu tham lam: việc nào bắt đầu sau khi 1 cột đã "trống"
    //    (việc trước đó trong cột kết thúc rồi) thì dùng lại cột đó; không thì mở cột mới.
    groups.forEach(g => {
        const colEnds = []; // giờ kết thúc của việc cuối cùng đang chiếm mỗi cột
        g.forEach(b => {
            let colIndex = colEnds.findIndex(endMin => endMin <= b.start_min);
            if (colIndex === -1) {
                colIndex = colEnds.length;
                colEnds.push(b.end_min);
            } else {
                colEnds[colIndex] = b.end_min;
            }
            layout.set(b.id, { col: colIndex, totalCols: 0 }); // totalCols điền nốt bên dưới
        });
        const totalCols = colEnds.length;
        g.forEach(b => { layout.get(b.id).totalCols = totalCols; });
    });
    return layout;
}

// Tính lại layout (không đổi dữ liệu) cho 1 ngày, có tính thêm 1 khối "đang kéo/đang vẽ nháp"
// (movingId có thể là id thật của khối đang kéo, hoặc id giả '__draft__' khi đang tạo khối mới).
// Áp dụng vị trí mới cho các khối CÒN LẠI (khác movingId) ngay trong hàm này; trả về {col,totalCols}
// dành riêng cho khối đang kéo/vẽ để nơi gọi tự đặt vị trí cho nó.
function plannerReflowDayWithDraft(dateStr, colEl, movingId, movingStart, movingEnd) {
    const others = (plannerBlocksByDate[dateStr] || []).filter(b => b.id !== movingId);
    const combined = others.map(b => ({ id: b.id, start_min: b.start_min, end_min: b.end_min }));
    combined.push({ id: movingId, start_min: movingStart, end_min: movingEnd });
    const layout = computePlannerDayLayout(combined);
    others.forEach(b => {
        const el = colEl.querySelector(`.planner-block[data-id="${b.id}"]`);
        if (!el) return;
        const L = layout.get(b.id) || { col: 0, totalCols: 1 };
        positionPlannerBlockEl(el, b.start_min, b.end_min, L.col, L.totalCols);
    });
    return layout.get(movingId) || { col: 0, totalCols: 1 };
}

// Vẽ lại layout (cột) cho toàn bộ khối của 1 ngày, dùng khi render tĩnh (không kéo-thả)
function applyPlannerDayReflow(dateStr, colEl) {
    const blocks = plannerBlocksByDate[dateStr] || [];
    const layout = computePlannerDayLayout(blocks);
    blocks.forEach(b => {
        const el = colEl.querySelector(`.planner-block[data-id="${b.id}"]`);
        if (!el) return;
        const L = layout.get(b.id) || { col: 0, totalCols: 1 };
        positionPlannerBlockEl(el, b.start_min, b.end_min, L.col, L.totalCols);
    });
}

function renderPlannerBlocks() {
    let totalBlocks = 0;
    for (let i = 0; i < 7; i++) {
        const col = document.getElementById(`planner-col-${i}`);
        if (!col) continue;
        col.querySelectorAll('.planner-block').forEach(el => el.remove());
        const dateStr = col.dataset.date;
        const blocks = plannerBlocksByDate[dateStr] || [];
        totalBlocks += blocks.length;
        blocks.forEach(b => col.appendChild(buildPlannerBlockEl(b, dateStr)));
        applyPlannerDayReflow(dateStr, col);
    }
    const emptyHint = document.getElementById('planner-empty-hint');
    if (emptyHint) emptyHint.classList.toggle('is-hidden', totalBlocks > 0);
    renderPlannerNowLine();
}

function buildPlannerBlockEl(b, dateStr) {
    const el = document.createElement('div');
    const durationMin = b.end_min - b.start_min;
    el.className = 'planner-block' + (durationMin <= 40 ? ' is-compact' : '') + (b.is_done ? ' is-done' : '');
    el.dataset.id = b.id;
    el.dataset.date = dateStr;
    positionPlannerBlockEl(el, b.start_min, b.end_min);
    el.style.setProperty('--block-color', b.color);
    el.innerHTML = `
        <div class="planner-block-handle top" data-handle="top"></div>
        <button type="button" class="planner-block-check${b.is_done ? ' checked' : ''}" title="${b.is_done ? 'Đánh dấu chưa xong' : 'Đánh dấu đã xong'}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
        </button>
        <div class="planner-block-body">
            <span class="planner-block-time">${plannerFmtHM(b.start_min)} - ${plannerFmtHM(b.end_min)}</span>
            <span class="planner-block-title"><span class="priority-dot" style="background:${getPriorityInfo(b.priority).color}" title="${getPriorityInfo(b.priority).label}"></span>${escapeHtml(b.title) || 'Việc chưa đặt tên'}</span>
        </div>
        <div class="planner-block-handle bottom" data-handle="bottom"></div>
    `;
    el.querySelector('.planner-block-body').addEventListener('pointerdown', (e) => onPlannerBlockPointerDown(e, b.id, dateStr, 'move'));
    el.querySelectorAll('.planner-block-handle').forEach(h => {
        h.addEventListener('pointerdown', (e) => onPlannerBlockPointerDown(e, b.id, dateStr, /** @type {HTMLElement} */ (h).dataset.handle === 'top' ? 'resize-top' : 'resize-bottom'));
    });
    // Nút tick "đã xong": chặn pointerdown nổi bọt lên .planner-block-body (nếu không chặn, bấm vào
    // nút sẽ bị hiểu nhầm thành bắt đầu KÉO/DI CHUYỂN khối, vì body có listener pointerdown riêng).
    const checkBtn = el.querySelector('.planner-block-check');
    checkBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    checkBtn.addEventListener('click', (e) => { e.stopPropagation(); togglePlannerBlockDone(b.id, dateStr, checkBtn); });
    return el;
}

// Bật/tắt trạng thái "đã xong" cho 1 việc trong Kế Hoạch Ngày — cập nhật UI ngay (lạc quan),
// lưu lên Supabase cột "is_done" của bảng daily_plans; nếu lưu lỗi thì tự khôi phục lại UI cũ.
// LƯU Ý: bảng "daily_plans" cần có sẵn cột "is_done" (boolean, mặc định false) — nếu bảng gốc
// chưa có cột này, cần thêm trong Supabase (SQL: alter table daily_plans add column is_done
// boolean not null default false;) trước khi tính năng này hoạt động được.
async function togglePlannerBlockDone(blockId, dateStr, checkBtn) {
    const block = (plannerBlocksByDate[dateStr] || []).find(b => b.id === blockId);
    if (!block) return;
    const nextDone = !block.is_done;
    block.is_done = nextDone;
    const blockEl = checkBtn.closest('.planner-block');
    blockEl.classList.toggle('is-done', nextDone);
    checkBtn.classList.toggle('checked', nextDone);
    checkBtn.title = nextDone ? 'Đánh dấu chưa xong' : 'Đánh dấu đã xong';

    const { error } = await sbClient.from('daily_plans').update({ is_done: nextDone }).eq('id', blockId).eq('user_id', currentUser.id);
    if (error) {
        console.error('[Planner] Lỗi lưu trạng thái đã xong:', error.message);
        block.is_done = !nextDone;
        blockEl.classList.toggle('is-done', block.is_done);
        checkBtn.classList.toggle('checked', block.is_done);
        checkBtn.title = block.is_done ? 'Đánh dấu chưa xong' : 'Đánh dấu đã xong';
    }
}

function positionPlannerBlockEl(el, startMin, endMin, col = 0, totalCols = 1) {
    el.style.top = ((startMin / 60) * PLANNER_HOUR_PX) + 'px';
    el.style.height = Math.max(20, ((endMin - startMin) / 60) * PLANNER_HOUR_PX) + 'px';
    const durationMin = endMin - startMin;
    el.classList.toggle('is-compact', durationMin <= 40);
    applyPlannerBlockColumn(el, col, totalCols);
}

// Đặt left/width theo cột: totalCols===1 (không trùng giờ với ai) -> giữ y hệt bản cũ (full ngang,
// chừa lề 5px 2 bên). totalCols>1 (đang trùng giờ với ít nhất 1 việc khác) -> chia đều chiều ngang
// thành totalCols phần, mỗi khối chỉ chiếm đúng phần cột của nó + hở PLANNER_COL_GAP với cột kế bên.
function applyPlannerBlockColumn(el, col, totalCols) {
    if (!totalCols || totalCols <= 1) {
        el.style.left = PLANNER_COL_EDGE + 'px';
        el.style.right = PLANNER_COL_EDGE + 'px';
        el.style.width = '';
        return;
    }
    const edge2 = PLANNER_COL_EDGE * 2;
    const frac = col / totalCols;
    el.style.right = 'auto';
    el.style.left = `calc(${PLANNER_COL_EDGE}px + (100% - ${edge2}px) * ${frac} + ${PLANNER_COL_GAP / 2}px)`;
    el.style.width = `calc((100% - ${edge2}px) / ${totalCols} - ${PLANNER_COL_GAP}px)`;
}

// ---- Tự cuộn khung khi kéo gần sát mép (trên/dưới/trái/phải) ----
const PLANNER_EDGE_ZONE = 46;      // px tính từ mép khung, vào vùng này là bắt đầu tự cuộn
const PLANNER_MAX_SCROLL_SPD = 16; // tốc độ cuộn tối đa (px/khung hình)
let plannerAutoScrollVX = 0, plannerAutoScrollVY = 0, plannerAutoScrollRAF = null;

function plannerUpdateAutoScroll(clientX, clientY) {
    const wrapper = document.getElementById('planner-wrapper');
    if (!wrapper) return;
    const rect = wrapper.getBoundingClientRect();

    let vy = 0;
    if (clientY < rect.top + PLANNER_EDGE_ZONE) {
        vy = -PLANNER_MAX_SCROLL_SPD * (1 - Math.max(0, clientY - rect.top) / PLANNER_EDGE_ZONE);
    } else if (clientY > rect.bottom - PLANNER_EDGE_ZONE) {
        vy = PLANNER_MAX_SCROLL_SPD * (1 - Math.max(0, rect.bottom - clientY) / PLANNER_EDGE_ZONE);
    }
    let vx = 0;
    if (clientX < rect.left + PLANNER_EDGE_ZONE) {
        vx = -PLANNER_MAX_SCROLL_SPD * (1 - Math.max(0, clientX - rect.left) / PLANNER_EDGE_ZONE);
    } else if (clientX > rect.right - PLANNER_EDGE_ZONE) {
        vx = PLANNER_MAX_SCROLL_SPD * (1 - Math.max(0, rect.right - clientX) / PLANNER_EDGE_ZONE);
    }

    plannerAutoScrollVX = vx;
    plannerAutoScrollVY = vy;
    if ((vx !== 0 || vy !== 0) && !plannerAutoScrollRAF) {
        plannerAutoScrollRAF = requestAnimationFrame(plannerAutoScrollStep);
    }
}

function plannerAutoScrollStep() {
    plannerAutoScrollRAF = null;
    if (!plannerDrag) return; // đã thả tay ra rồi thì dừng
    const wrapper = document.getElementById('planner-wrapper');
    if (!wrapper) return;
    if (plannerAutoScrollVY !== 0) wrapper.scrollTop += plannerAutoScrollVY;
    if (plannerAutoScrollVX !== 0) wrapper.scrollLeft += plannerAutoScrollVX;
    if (plannerAutoScrollVY !== 0 || plannerAutoScrollVX !== 0) {
        if (plannerDrag.mode === 'create') plannerRecalcCreateDrag(plannerDrag.lastClientY);
        else plannerRecalcBlockDrag(plannerDrag.lastClientX, plannerDrag.lastClientY);
        plannerAutoScrollRAF = requestAnimationFrame(plannerAutoScrollStep);
    }
}

function plannerStopAutoScroll() {
    plannerAutoScrollVX = 0; plannerAutoScrollVY = 0;
    if (plannerAutoScrollRAF) { cancelAnimationFrame(plannerAutoScrollRAF); plannerAutoScrollRAF = null; }
}

// ---- Tạo khối mới: kéo (hoặc chạm giữ + vuốt) trên 1 cột ngày trống ----
function onPlannerTracksPointerDown(e) {
    if (e.target.closest('.planner-block')) return; // đã có handler riêng cho khối đang tồn tại
    if (e.button !== undefined && e.button !== 0) return;
    const col = e.target.closest('.planner-day-col');
    if (!col) return;
    if (plannerIsPastDate(col.dataset.date)) return; // ngày đã qua: không tạo việc mới
    e.preventDefault();

    const rect = col.getBoundingClientRect();
    const dateStr = col.dataset.date;
    const startMin = plannerSnap(plannerPxToMin(e.clientY - rect.top));

    const existingCount = (plannerBlocksByDate[dateStr] || []).length;
    const tempEl = document.createElement('div');
    tempEl.className = 'planner-block planner-block-drafting';
    tempEl.style.setProperty('--block-color', PLANNER_COLORS[existingCount % PLANNER_COLORS.length]);
    col.appendChild(tempEl);
    const initEnd = startMin + PLANNER_SNAP_MIN;
    const layoutSelf = plannerReflowDayWithDraft(dateStr, col, '__draft__', startMin, initEnd);
    positionPlannerBlockEl(tempEl, startMin, initEnd, layoutSelf.col, layoutSelf.totalCols);

    plannerDrag = { mode: 'create', col, dateStr, originStart: startMin, el: tempEl, moved: false, lastClientX: e.clientX, lastClientY: e.clientY };

    window.addEventListener('pointermove', onPlannerTracksPointerMove);
    window.addEventListener('pointerup', onPlannerTracksPointerUp, { once: true });
    window.addEventListener('pointercancel', plannerCancelDrag, { once: true });
}

// Huỷ kéo giữa chừng (pointercancel): dọn khối nháp/listener, vẽ lại từ dữ liệu gốc, KHÔNG lưu gì.
function plannerCancelDrag() {
    window.removeEventListener('pointermove', onPlannerTracksPointerMove);
    window.removeEventListener('pointermove', onPlannerBlockPointerMove);
    window.removeEventListener('pointerup', onPlannerTracksPointerUp);
    window.removeEventListener('pointerup', onPlannerBlockPointerUp);
    plannerStopAutoScroll();
    if (plannerDrag) {
        if (plannerDrag.mode === 'create' && plannerDrag.el) plannerDrag.el.remove();
        plannerDrag = null;
        renderPlannerBlocks();
    }
}

function plannerRecalcCreateDrag(clientY) {
    const rect = plannerDrag.col.getBoundingClientRect(); // lấy live để không lệch nếu khung vừa tự cuộn
    const currentMin = plannerSnap(plannerPxToMin(clientY - rect.top));
    let start = Math.min(plannerDrag.originStart, currentMin);
    let end = Math.max(plannerDrag.originStart, currentMin);
    if (end - start < PLANNER_SNAP_MIN) end = start + PLANNER_SNAP_MIN;
    if (Math.abs(currentMin - plannerDrag.originStart) >= PLANNER_SNAP_MIN) plannerDrag.moved = true;
    plannerDrag.finalStart = start;
    plannerDrag.finalEnd = end;
    const layoutSelf = plannerReflowDayWithDraft(plannerDrag.dateStr, plannerDrag.col, '__draft__', start, end);
    positionPlannerBlockEl(plannerDrag.el, start, end, layoutSelf.col, layoutSelf.totalCols);
}

function onPlannerTracksPointerMove(e) {
    if (!plannerDrag || plannerDrag.mode !== 'create') return;
    plannerDrag.lastClientX = e.clientX; plannerDrag.lastClientY = e.clientY;
    plannerUpdateAutoScroll(e.clientX, e.clientY);
    plannerRecalcCreateDrag(e.clientY);
}

function onPlannerTracksPointerUp(e) {
    window.removeEventListener('pointercancel', plannerCancelDrag);
    window.removeEventListener('pointermove', onPlannerTracksPointerMove);
    plannerStopAutoScroll();
    if (!plannerDrag || plannerDrag.mode !== 'create') return;
    const { el, dateStr } = plannerDrag;

    let start = plannerDrag.finalStart !== undefined ? plannerDrag.finalStart : plannerDrag.originStart;
    let end = plannerDrag.finalEnd !== undefined ? plannerDrag.finalEnd : plannerDrag.originStart + 60;
    if (!plannerDrag.moved) end = Math.min(1440, start + 60); // chỉ bấm (không kéo) -> mặc định khối 1 tiếng

    el.remove();
    plannerDrag = null;

    const existingCount = (plannerBlocksByDate[dateStr] || []).length;
    openPlannerEditor({ id: null, dateStr, title: '', start_min: start, end_min: end, color: PLANNER_COLORS[existingCount % PLANNER_COLORS.length] }, e);
}

// ---- Kéo dời / co giãn khối đã có (kéo dọc = đổi giờ, kéo ngang khi "move" = đổi sang ngày khác) ----
function onPlannerBlockPointerDown(e, blockId, dateStr, mode) {
    e.stopPropagation();
    e.preventDefault();
    const block = (plannerBlocksByDate[dateStr] || []).find(b => b.id === blockId);
    if (!block) return;
    const col = document.getElementById(`planner-col-${plannerWeekDates().findIndex(d => fmtLocalDate(d) === dateStr)}`);
    if (!col) return;
    const rect = col.getBoundingClientRect();
    const el = col.querySelector(`.planner-block[data-id="${blockId}"]`);
    if (!el) return;

    plannerDrag = {
        mode, col, currentCol: col, el, blockId, dateStr, currentDateStr: dateStr,
        originStart: block.start_min, originEnd: block.end_min,
        pointerStartMin: plannerPxToMin(e.clientY - rect.top),
        moved: false, lastClientX: e.clientX, lastClientY: e.clientY
    };
    if (mode === 'move') el.classList.add('is-dragging');

    window.addEventListener('pointermove', onPlannerBlockPointerMove);
    window.addEventListener('pointerup', onPlannerBlockPointerUp, { once: true });
    window.addEventListener('pointercancel', plannerCancelDrag, { once: true });
}

function plannerRecalcBlockDrag(clientX, clientY) {
    // Đang dời khối ngang qua cột ngày khác -> chuyển khối sang cột đó ngay khi đang kéo (chỉ áp dụng cho "move")
    if (plannerDrag.mode === 'move') {
        for (let i = 0; i < 7; i++) {
            const c = document.getElementById(`planner-col-${i}`);
            if (!c) continue;
            const r = c.getBoundingClientRect();
            if (clientX >= r.left && clientX < r.right) {
                const blockedPast = plannerIsPastDate(c.dataset.date) && c.dataset.date !== plannerDrag.dateStr;
                if (!blockedPast && c.dataset.date !== plannerDrag.currentDateStr) {
                    const prevCol = plannerDrag.currentCol;
                    const prevDateStr = plannerDrag.currentDateStr;
                    c.appendChild(plannerDrag.el);
                    plannerDrag.currentCol = c;
                    plannerDrag.currentDateStr = c.dataset.date;
                    plannerDrag.moved = true;
                    // Ngày cũ vừa mất khối đang kéo -> dồn lại cột cho các việc còn lại ở ngày đó,
                    // y như khi khối này chưa từng tồn tại ở đó nữa.
                    if (prevCol && prevDateStr) plannerReflowDayWithDraft(prevDateStr, prevCol, plannerDrag.blockId, -1, -1);
                }
                break;
            }
        }
    }

    const liveRect = plannerDrag.currentCol.getBoundingClientRect(); // lấy live để không lệch nếu khung vừa tự cuộn
    const currentMin = plannerPxToMin(clientY - liveRect.top);
    const delta = plannerSnap(currentMin - plannerDrag.pointerStartMin);
    if (delta !== 0) plannerDrag.moved = true;

    let start = plannerDrag.originStart, end = plannerDrag.originEnd;
    if (plannerDrag.mode === 'move') {
        const duration = plannerDrag.originEnd - plannerDrag.originStart;
        start = Math.max(0, Math.min(1440 - duration, plannerDrag.originStart + delta));
        end = start + duration;
    } else if (plannerDrag.mode === 'resize-top') {
        start = Math.max(0, Math.min(plannerDrag.originEnd - PLANNER_MIN_DURATION, plannerDrag.originStart + delta));
        end = plannerDrag.originEnd;
    } else if (plannerDrag.mode === 'resize-bottom') {
        end = Math.min(1440, Math.max(plannerDrag.originStart + PLANNER_MIN_DURATION, plannerDrag.originEnd + delta));
        start = plannerDrag.originStart;
    }
    plannerDrag.finalStart = start;
    plannerDrag.finalEnd = end;
    const layoutSelf = plannerReflowDayWithDraft(plannerDrag.currentDateStr, plannerDrag.currentCol, plannerDrag.blockId, start, end);
    positionPlannerBlockEl(plannerDrag.el, start, end, layoutSelf.col, layoutSelf.totalCols);
    const timeSpan = plannerDrag.el.querySelector('.planner-block-time');
    if (timeSpan) timeSpan.innerText = `${plannerFmtHM(start)} - ${plannerFmtHM(end)}`;
}

function onPlannerBlockPointerMove(e) {
    if (!plannerDrag || plannerDrag.mode === 'create') return;
    plannerDrag.lastClientX = e.clientX; plannerDrag.lastClientY = e.clientY;
    plannerUpdateAutoScroll(e.clientX, e.clientY);
    plannerRecalcBlockDrag(e.clientX, e.clientY);
}

async function onPlannerBlockPointerUp(e) {
    window.removeEventListener('pointercancel', plannerCancelDrag);
    window.removeEventListener('pointermove', onPlannerBlockPointerMove);
    plannerStopAutoScroll();
    if (!plannerDrag || plannerDrag.mode === 'create') { plannerDrag = null; return; }
    if (plannerDrag.el) plannerDrag.el.classList.remove('is-dragging');

    const { blockId, dateStr, moved, currentDateStr } = plannerDrag;
    const finalDateStr = currentDateStr || dateStr;
    const block = (plannerBlocksByDate[dateStr] || []).find(b => b.id === blockId);

    if (!moved) {
        // Không kéo -> xem như bấm vào khối để mở popover chỉnh sửa
        plannerDrag = null;
        if (block) openPlannerEditor({ ...block, dateStr }, e);
        return;
    }

    const start = plannerDrag.finalStart, end = plannerDrag.finalEnd;
    plannerDrag = null;
    if (!block) return;

    block.start_min = start;
    block.end_min = end;

    const dateChanged = finalDateStr !== dateStr;
    if (dateChanged) {
        // Chuyển khối sang mảng dữ liệu của ngày mới + vẽ lại toàn bộ để gắn đúng sự kiện theo ngày mới
        plannerBlocksByDate[dateStr] = (plannerBlocksByDate[dateStr] || []).filter(b => b.id !== blockId);
        if (!plannerBlocksByDate[finalDateStr]) plannerBlocksByDate[finalDateStr] = [];
        plannerBlocksByDate[finalDateStr].push(block);
    }
    // Luôn vẽ lại toàn bộ khối sau khi dời/co giãn xong (kể cả khi không đổi ngày), để đảm bảo
    // layout cột (khi trùng giờ với việc khác) khớp chính xác với dữ liệu vừa cập nhật.
    renderPlannerBlocks();

    // push_notified:false — dời giờ/ngày mà không reset cờ thì server KHÔNG BAO GIỜ đẩy thông báo ở giờ mới
    // (khác với popup sửa, vốn đã reset). Xoá luôn mốc "đã báo/đã reo" cục bộ cho việc này.
    const updatePayload = { start_min: start, end_min: end, push_notified: false };
    if (dateChanged) updatePayload.plan_date = finalDateStr;
    plannerClearNotifiedFor(dateStr, blockId);

    const { error } = await sbClient.from('daily_plans')
        .update(updatePayload)
        .eq('id', blockId)
        .eq('user_id', currentUser.id);
    if (error) {
        console.error('[Planner] Lỗi cập nhật việc:', error.message);
        if (typeof showAlert === 'function') showAlert('Không lưu được thay đổi giờ/ngày của việc này. Đang tải lại dữ liệu.', 'Lỗi kết nối');
        loadPlannerBlocks(); // đồng bộ lại với dữ liệu thật thay vì để giao diện lệch DB
    }
}

// ---- Popover đặt tên / chỉnh sửa / xóa ----
function openPlannerEditor(block, e) {
    plannerEditingDraft = block;

    const editor = document.getElementById('planner-editor');
    const inner = editor.querySelector('.planner-editor-inner');
    const titleInput = document.getElementById('planner-editor-title');
    const dateInput = document.getElementById('planner-editor-date');
    const startInput = document.getElementById('planner-editor-start');
    const endInput = document.getElementById('planner-editor-end');
    const deleteBtn = document.getElementById('planner-editor-delete');
    const colorsWrap = document.getElementById('planner-editor-colors');

    if (dateInput) {
        /** @type {HTMLInputElement} */ (dateInput).value = block.dateStr;
        // Việc đã có nằm ở ngày cũ: bỏ min để còn hiển thị được ngày gốc (kiểm tra lại lúc Lưu)
        if (block.id && plannerIsPastDate(block.dateStr)) dateInput.removeAttribute('min');
        else /** @type {HTMLInputElement} */ (dateInput).min = fmtLocalDate(new Date());
    }
    document.querySelectorAll('#planner-editor-dur button').forEach(b => b.classList.remove('active'));
    /** @type {HTMLInputElement} */ (startInput).value = plannerFmtHM(block.start_min);
    /** @type {HTMLInputElement} */ (endInput).value = plannerFmtHM(block.end_min);
    /** @type {HTMLInputElement} */ (titleInput).value = block.title || '';
    deleteBtn.style.display = block.id ? 'flex' : 'none';

    colorsWrap.querySelectorAll('.planner-color-swatch').forEach(sw => {
        sw.classList.toggle('active', /** @type {HTMLElement} */ (sw).dataset.color.toLowerCase() === (block.color || '').toLowerCase());
    });

    // MỤC 3: hiện đúng mức ưu tiên đã lưu (mặc định "Bình thường" nếu là việc mới/chưa từng set)
    const priorityWrap = document.getElementById('planner-editor-priority');
    if (priorityWrap) {
        const targetPriority = block.priority || 'normal';
        priorityWrap.querySelectorAll('.priority-btn').forEach(btn => {
            btn.classList.toggle('active', /** @type {HTMLElement} */ (btn).dataset.priority === targetPriority);
        });
    }

    editor.classList.remove('hidden');

    // Đo kích thước THẬT của popup sau khi hiện ra (khác nhau giữa desktop 250px và mobile tới 280px),
    // thay vì đoán cứng 250x300 -> tránh popup (và hàng chọn màu bên trong) bị tràn ra ngoài màn hình.
    // FIX BUG "KHÔNG THẤY ĐƯỢC NÚT Ở DƯỚI (Không quan trọng lắm / Lưu)": trước đây dùng
    // getBoundingClientRect() để đo — nhưng popup có animation "plannerPopIn" bắt đầu bằng
    // transform: scale(0.94), và getBoundingClientRect() BỊ ẢNH HƯỞNG bởi transform (trả về kích
    // thước đã bị co lại theo scale tại đúng thời điểm animation vừa chạy được 1 khung hình) ->
    // popH đo được NHỎ HƠN THẬT ~6%, khiến phép tính vị trí lầm tưởng popup lùn hơn thực tế, không
    // chừa đủ chỗ -> phần dưới cùng (mới thêm hàng chọn ưu tiên nên popup cao hơn trước) bị tràn ra
    // ngoài màn hình, không cuộn/thấy được. offsetWidth/offsetHeight đo đúng kích thước LAYOUT
    // THẬT của phần tử, KHÔNG bị ảnh hưởng bởi transform, nên luôn chính xác bất kể animation.
    // FIX BUG "TRÀN RA NGOÀI, KHÔNG THẤY/CUỘN ĐƯỢC NÚT LƯU": trước đây kẹp toạ độ theo
    // window.innerWidth/innerHeight — SAI hệ quy chiếu. .planner-editor-inner là position:fixed,
    // nhưng .main-glass-dashboard (cha bọc ngoài) có backdrop-filter, mà theo spec CSS,
    // backdrop-filter (giống transform/filter) biến chính ancestor đó thành containing block MỚI
    // cho mọi con cháu position:fixed bên trong nó — tức toạ độ left/top thực chất được tính theo
    // khung .main-glass-dashboard (nhỏ hơn, lệch vị trí so với viewport thật), KHÔNG còn theo cả
    // trình duyệt như suy nghĩ thông thường về position:fixed nữa. Đã vậy .main-glass-dashboard
    // còn có overflow:hidden nên phần "tràn" bị cắt cụt hẳn (không cuộn được) chứ không phải chỉ
    // lấn ra ngoài rìa — khớp đúng lỗi trong ảnh chụp.
    // -> Đo đúng khung chứa thật (getBoundingClientRect của .main-glass-dashboard) và quy đổi toạ
    // độ con trỏ (vốn tính theo viewport) sang toạ độ TƯƠNG ĐỐI trong khung đó trước khi kẹp, để
    // nếu không đủ chỗ phía dưới thì popup tự "chạy lên" bên trong đúng khung nhìn thấy được.
    const containingEl = document.querySelector('.main-glass-dashboard') || document.body;
    const cRect = containingEl.getBoundingClientRect();

    const pad = 12;
    const popW = /** @type {HTMLElement} */ (inner).offsetWidth || 250;
    const popH = /** @type {HTMLElement} */ (inner).offsetHeight || 300;
    const clientX = (e && e.clientX) || (cRect.left + cRect.width / 2);
    const clientY = (e && e.clientY) || (cRect.top + cRect.height / 2);

    // FIX BUG "POPUP CHE MẤT THANH HEADER KHI BẤM GẦN GÓC MÀN HÌNH": trước đây popup luôn
    // được CĂN GIỮA theo điểm bấm (x = relX - popW/2, y = relY - 20) rồi mới KẸP (clamp) cho
    // không tràn ra ngoài khung chứa. Cách này ổn khi bấm ở giữa màn hình, nhưng hễ bấm gần
    // SÁT một góc/cạnh nào đó (vd góc trên-phải như trong ảnh chụp) thì phép kẹp buộc popup
    // phải "dí" cứng vào đúng cái góc chật đó -> đè lên header hoặc các phần tử khác ở góc đó,
    // thay vì tự tránh sang chỗ rộng hơn.
    // Giờ ĐỔI CÁCH: xác định điểm bấm đang thuộc NỬA nào của khung chứa (trái/phải, trên/dưới)
    // -> suy ra popup đang GẦN/SÁT góc nào -> cho popup "mọc" ngược về phía CÒN LẠI (phía đối
    // diện, rộng rãi hơn) thay vì đè lên đúng góc chật đó. Áp dụng chung cho cả 2 trường hợp gọi
    // hàm này (kéo-thả tạo việc mới & bấm sửa việc đã có), vì cả 2 đều dùng chung khối code này.
    const relX = clientX - cRect.left;
    const relY = clientY - cRect.top;
    const nearRightEdge = relX > cRect.width / 2;   // bấm ở nửa phải -> đang sát góc/cạnh phải -> mọc sang trái
    const nearBottomEdge = relY > cRect.height / 2;  // bấm ở nửa dưới -> đang sát góc/cạnh dưới -> mọc lên trên

    const gap = 10; // khoảng hở nhỏ giữa điểm bấm và popup, để không đè thẳng lên ngón tay/con trỏ
    let x = nearRightEdge ? (relX - popW - gap) : (relX + gap);
    let y = nearBottomEdge ? (relY - popH - gap) : (relY + gap);

    // Vẫn giữ kẹp làm lưới an toàn cuối cùng, phòng khi khung chứa quá nhỏ (mobile hẹp) khiến
    // popup không đủ chỗ ở cả 2 phía.
    if (block.centered) { // mở từ nút "+ Thêm việc": không có điểm bấm -> căn giữa khung nhìn
        x = (cRect.width - popW) / 2;
        y = (cRect.height - popH) / 2;
    }
    x = Math.max(pad, Math.min(cRect.width - popW - pad, x));
    y = Math.max(pad, Math.min(cRect.height - popH - pad, y));
    /** @type {HTMLElement} */ (inner).style.left = x + 'px';
    /** @type {HTMLElement} */ (inner).style.top = y + 'px';

    setTimeout(() => titleInput.focus(), 60);
    setTimeout(() => document.addEventListener('pointerdown', onOutsidePlannerEditorClick), 0);
}

function plannerParseHM(value) {
    if (!value) return null;
    const [h, m] = value.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
}

function onOutsidePlannerEditorClick(e) {
    const editor = document.getElementById('planner-editor');
    if (!editor || editor.classList.contains('hidden')) return;
    if (editor.contains(e.target)) return;
    savePlannerEditor();
}

function closePlannerEditor() {
    const editor = document.getElementById('planner-editor');
    if (!editor) return;
    editor.classList.add('hidden');
    document.removeEventListener('pointerdown', onOutsidePlannerEditorClick);
    plannerEditingDraft = null;
}

async function savePlannerEditor() {
    if (!plannerEditingDraft) return;
    const titleInput = document.getElementById('planner-editor-title');
    const startInput = document.getElementById('planner-editor-start');
    const endInput = document.getElementById('planner-editor-end');
    const colorsWrap = document.getElementById('planner-editor-colors');
    const priorityWrap = document.getElementById('planner-editor-priority');
    const activeSwatch = colorsWrap.querySelector('.planner-color-swatch.active');
    const activePriorityBtn = priorityWrap ? priorityWrap.querySelector('.priority-btn.active') : null;
    const title = /** @type {HTMLInputElement} */ (titleInput).value.trim();
    const color = activeSwatch ? /** @type {HTMLElement} */ (activeSwatch).dataset.color : plannerEditingDraft.color;
    const priority = activePriorityBtn ? /** @type {HTMLElement} */ (activePriorityBtn).dataset.priority : (plannerEditingDraft.priority || 'normal');
    const draft = plannerEditingDraft;
    const dateInput = document.getElementById('planner-editor-date');
    const newDate = (dateInput && /^\d{4}-\d{2}-\d{2}$/.test(/** @type {HTMLInputElement} */ (dateInput).value)) ? /** @type {HTMLInputElement} */ (dateInput).value : draft.dateStr;
    const dateChanged = newDate !== draft.dateStr;

    if (dateChanged && plannerIsPastDate(newDate)) {
        // Ngày cũ -> trả ô ngày về giá trị hợp lệ, nháy đỏ, GIỮ popup mở để người dùng chọn lại
        const safeDate = draft.id ? draft.dateStr : fmtLocalDate(new Date());
        if (dateInput) {
            /** @type {HTMLInputElement} */ (dateInput).value = safeDate;
            dateInput.classList.add('is-invalid');
            setTimeout(() => dateInput.classList.remove('is-invalid'), 900);
            dateInput.title = 'Không thể chuyển việc về ngày đã qua';
        }
        return;
    }

    // Đọc giờ người dùng tự gõ — nếu bỏ trống hoặc sai thì giữ nguyên giờ cũ của khối
    let start = plannerParseHM(/** @type {HTMLInputElement} */ (startInput).value);
    let end = plannerParseHM(/** @type {HTMLInputElement} */ (endInput).value);
    if (start === null) start = draft.start_min;
    if (end === null) end = draft.end_min;
    start = Math.max(0, Math.min(1439, start));
    end = Math.max(0, Math.min(1440, end));
    if (end - start < PLANNER_MIN_DURATION) end = Math.min(1440, start + PLANNER_MIN_DURATION);

    closePlannerEditor();

    if (!title && !draft.id) return; // tạo mới nhưng không đặt tên -> bỏ qua, không lưu khối rỗng

    if (draft.id) {
        const local = (plannerBlocksByDate[draft.dateStr] || []).find(b => b.id === draft.id);
        if (local) { local.title = title; local.color = color; local.start_min = start; local.end_min = end; local.priority = priority; }
        if (dateChanged && local) { // đổi sang ngày khác -> dời khối sang mảng của ngày mới (nếu ngày đó đang hiện)
            plannerBlocksByDate[draft.dateStr] = (plannerBlocksByDate[draft.dateStr] || []).filter(b => b.id !== draft.id);
            if (plannerBlocksByDate[newDate]) plannerBlocksByDate[newDate].push(local);
        }
        renderPlannerBlocks();
        const updatePayload = { title, color, start_min: start, end_min: end, priority, push_notified: false };
        if (dateChanged) updatePayload.plan_date = newDate;
        const { error } = await sbClient.from('daily_plans').update(updatePayload).eq('id', draft.id).eq('user_id', currentUser.id);
        if (error) {
            console.error('[Planner] Lỗi lưu việc:', error.message);
            if (typeof showAlert === 'function') showAlert('Không lưu được việc này. Đang tải lại dữ liệu.', 'Lỗi kết nối');
            loadPlannerBlocks();
            return;
        }
        plannerClearNotifiedFor(draft.dateStr, draft.id); // giờ vừa đổi -> cho phép báo lại nếu lọt khung 5 phút
        if (dateChanged && !plannerBlocksByDate[newDate]) await plannerShowWeekOf(newDate); // ngày mới ngoài tuần đang xem -> nhảy tới đó
    } else {
        const { data, error } = await sbClient.from('daily_plans').insert([{
            user_id: currentUser.id, plan_date: newDate, title,
            start_min: start, end_min: end, color, priority
        }]).select().single();
        if (error) {
            console.error('[Planner] Lỗi tạo việc mới:', error.message);
            if (typeof showAlert === 'function') showAlert('Không tạo được việc mới. Vui lòng thử lại.', 'Lỗi kết nối');
            return;
        }
        if (!plannerBlocksByDate[newDate]) {
            // Ngày được chọn nằm ngoài tuần đang xem -> chuyển tới đúng tuần đó để thấy việc vừa tạo
            plannerNeedScrollNow = false;
            await plannerShowWeekOf(newDate);
            plannerScrollToMinute(start, { smooth: false });
        } else {
            plannerBlocksByDate[newDate].push({ id: data.id, title: data.title, start_min: data.start_min, end_min: data.end_min, color: data.color, priority: data.priority || 'normal', is_done: !!data.is_done });
            renderPlannerBlocks();
            plannerScrollToMinute(start, { ifHidden: true, smooth: true });
        }
    }
    checkUpcomingPlannerNotifications(); // báo ngay nếu việc vừa lưu đã lọt sẵn khung nhắc 5 phút
}


async function deletePlannerEditorBlock() {
    if (!plannerEditingDraft || !plannerEditingDraft.id) { closePlannerEditor(); return; }
    const id = plannerEditingDraft.id;
    const dateStr = plannerEditingDraft.dateStr;
    closePlannerEditor();

    if (plannerBlocksByDate[dateStr]) {
        plannerBlocksByDate[dateStr] = plannerBlocksByDate[dateStr].filter(b => b.id !== id);
    }
    renderPlannerBlocks();
    const { error } = await sbClient.from('daily_plans').delete().eq('id', id).eq('user_id', currentUser.id);
    if (error) {
        console.error('[Planner] Lỗi xóa việc:', error.message);
        if (typeof showAlert === 'function') showAlert('Không xóa được việc này. Đang tải lại dữ liệu.', 'Lỗi kết nối');
        loadPlannerBlocks();
    }
}