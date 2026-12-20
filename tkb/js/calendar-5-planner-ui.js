// @ts-check
// ===== calendar-5-planner-ui.js =====
// Phần 5 của calendar.js. Nạp SAU calendar-4-planner-notify.js (dùng chung các hằng số/hàm
// khai báo ở đó, ví dụ PLANNER_HOUR_PX, fmtLocalDate...).
// Nội dung: dựng lưới tuần Kế Hoạch Ngày, tải và vẽ các khối việc.
// Kéo-thả tạo/sửa khối và popup sửa việc nằm ở calendar-5a-planner-drag-editor.js.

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

        // Lặp lại: chọn chế độ (không/hằng ngày/theo thứ) + các thứ trong tuần
        const repeatWrap = document.getElementById('planner-editor-repeat');
        if (repeatWrap) {
            repeatWrap.addEventListener('click', (e) => {
                const btn = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('button'));
                if (!btn) return;
                if (btn.dataset.mode) {
                    repeatWrap.querySelectorAll('#planner-repeat-mode button').forEach(b => b.classList.toggle('active', b === btn));
                    plannerSyncRepeatUi(btn.dataset.mode);
                } else if (btn.dataset.dow) {
                    btn.classList.toggle('active');
                }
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
    // Mốc 0 giờ nằm ở ĐẦU CỘT NGÀY (.planner-day-col), không phải đầu .planner-grid-body (body còn padding-top 14px
    // phía trên) -> đo theo cột thì "bây giờ" mới trúng đúng giờ thay vì lệch ~14px.
    const track = wrapper.querySelector('.planner-day-col') || body;
    const bodyTop = track.getBoundingClientRect().top - wrapper.getBoundingClientRect().top + wrapper.scrollTop;
    const y = bodyTop + (min / 60) * PLANNER_HOUR_PX;          // vị trí mốc trong nội dung cuộn
    const visTop = wrapper.scrollTop + headH;                    // mép trên vùng nhìn thấy (dưới header dính)
    const visBottom = wrapper.scrollTop + wrapper.clientHeight;
    if (opts.ifHidden && y >= visTop && y + PLANNER_HOUR_PX * 0.5 <= visBottom) return;
    /** @type {ScrollToOptions} */
    const target = { top: Math.max(0, y - headH - PLANNER_HOUR_PX * 1.5), behavior: opts.smooth ? 'smooth' : 'auto' };
    // Cuộn NGANG phải đi CHUNG 1 lệnh scrollTo với cuộn dọc: 2 lệnh scrollTo smooth liên tiếp trên cùng 1 khung thì lệnh sau
    // HUỶ hoạt ảnh của lệnh trước -> trước đây cuộn dọc tới "bây giờ" bị dừng giữa chừng, không tới đúng giờ.
    if (opts.dateStr !== undefined) target.left = plannerDayColumnLeft(opts.dateStr);
    wrapper.scrollTo(target);
}

// Gọi sau khi lưới đã vẽ: tuần hiện tại -> cuộn tới "bây giờ"; tuần khác -> cuộn tới 07:00.
function plannerApplyInitialScroll(smooth) {
    if (!plannerNeedScrollNow) return;
    plannerNeedScrollNow = false;
    requestAnimationFrame(() => {
        const isThisWeek = plannerIsSameDate(plannerGetMonday(new Date()), plannerWeekStart);
        const now = new Date();
        plannerScrollToMinute(isThisWeek ? now.getHours() * 60 + now.getMinutes() : 7 * 60, { smooth, dateStr: isThisWeek ? fmtLocalDate(now) : null });
    });
}

// Cuộn NGANG để cột của ngày `dateStr` hiện đủ trong khung (điện thoại chỉ thấy ~3 cột/lần).
// dateStr = null -> về đầu tuần (Thứ 2).
function plannerDayColumnLeft(dateStr) {
    const wrapper = document.getElementById('planner-wrapper');
    if (!wrapper || !wrapper.clientWidth) return 0;
    let left = 0;
    if (dateStr) {
        const col = /** @type {HTMLElement|null} */ (wrapper.querySelector(`.planner-day-col[data-date="${dateStr}"]`));
        if (col) {
            const hours = document.getElementById('planner-hours-col');
            const hoursW = hours ? hours.offsetWidth : 0;
            const colLeft = col.getBoundingClientRect().left - wrapper.getBoundingClientRect().left + wrapper.scrollLeft;
            // đặt cột hôm nay vào giữa vùng nhìn thấy (bên phải cột giờ)
            left = colLeft - hoursW - Math.max(0, (wrapper.clientWidth - hoursW - col.offsetWidth) / 2);
        }
    }
    return Math.max(0, left);
}
function plannerScrollToDayColumn(dateStr, smooth) {
    const wrapper = document.getElementById('planner-wrapper');
    if (!wrapper || !wrapper.clientWidth) return;
    wrapper.scrollTo({ left: plannerDayColumnLeft(dateStr), behavior: smooth ? 'smooth' : 'auto' });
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
// Chuỗi lặp "Đến khi tôi đổi" (repeat_rule khác NULL): giữ luôn có sẵn việc cho PLANNER_OPEN_AHEAD_DAYS ngày tới.
// Lấy dòng MỚI NHẤT của mỗi chuỗi làm mẫu (nên sửa "các lần lặp sau" cũng đổi luôn mẫu), tạo tiếp các ngày còn thiếu.
// Tối đa 1 lần / 30 phút; lỗi (vd chưa chạy supabase/planner_repeat_forever.sql nên chưa có cột repeat_rule) thì bỏ qua êm.
let _plannerExtendAt = 0;
async function plannerExtendOpenSeries() {
    if (!currentUser || Date.now() - _plannerExtendAt < 30 * 60 * 1000) return;
    _plannerExtendAt = Date.now();
    try {
        const { data, error } = await sbClient.from('daily_plans')
            .select('series_id, plan_date, title, color, start_min, end_min, priority, repeat_rule')
            .eq('user_id', currentUser.id)
            .not('repeat_rule', 'is', null)
            .order('plan_date', { ascending: false })
            .limit(1000);
        if (error || !data || !data.length) return;

        const today = new Date();
        const todayStr = fmtLocalDate(today);
        const horizon = fmtLocalDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + PLANNER_OPEN_AHEAD_DAYS));
        const refill = fmtLocalDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + Math.floor(PLANNER_OPEN_AHEAD_DAYS * 2 / 3)));
        const seen = new Set();
        const rows = [];
        for (const r of data) { // đã sắp giảm dần theo ngày -> dòng đầu tiên gặp của mỗi chuỗi là dòng mới nhất
            if (!r.series_id || seen.has(r.series_id)) continue;
            seen.add(r.series_id);
            const rule = parseRepeatRule(r.repeat_rule);
            if (!rule || r.plan_date >= refill) continue; // chuỗi lạ, hoặc còn đủ việc phía trước
            const next = parseLocalDateStr(r.plan_date);
            if (!next) continue;
            const from = fmtLocalDate(new Date(next.getFullYear(), next.getMonth(), next.getDate() + 1));
            const dates = repeatDatesBetween(from > todayStr ? from : todayStr, horizon, rule.mode, rule.weekdays);
            dates.forEach(d => rows.push({ user_id: currentUser.id, plan_date: d, title: r.title, start_min: r.start_min, end_min: r.end_min, color: r.color, priority: r.priority || 'normal', series_id: r.series_id, repeat_rule: r.repeat_rule }));
        }
        if (!rows.length) return;
        const { error: insErr } = await sbClient.from('daily_plans').insert(rows);
        if (insErr) console.error('[Planner] Lỗi nối thêm việc lặp:', insErr.message);
    } catch (e) {
        console.error('[Planner] Lỗi nối thêm việc lặp:', e);
    }
}

async function loadPlannerBlocks() {
    if (!currentUser) return;
    const loadSeq = ++_plannerLoadSeq; // bấm đổi tuần liên tiếp: chỉ lần gọi MỚI NHẤT được vẽ
    const tracksWrap = document.getElementById('planner-week-tracks');
    if (!tracksWrap) return;
    closePlannerEditor();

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
            plannerBlocksByDate[key].push({ id: r.id, title: r.title || '', start_min: r.start_min, end_min: r.end_min, color: r.color || PLANNER_COLORS[0], priority: r.priority || 'normal', is_done: !!r.is_done, series_id: r.series_id || null });
        });
    }
    renderPlannerBlocks();
    renderPlannerNowLine();
    plannerApplyInitialScroll(false);
    if (!error) plannerExtendOpenSeries(); // chuỗi "Đến khi tôi đổi": tự nối thêm ngày (chạy nền, không chặn giao diện)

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
            <span class="planner-block-title"><span class="priority-dot" style="background:${getPriorityInfo(b.priority).color}" title="${getPriorityInfo(b.priority).label}"></span>${escapeHtml(b.title) || 'Việc chưa đặt tên'}${b.series_id ? '<span class="planner-block-repeat" title="Việc lặp lại">↻</span>' : ''}</span>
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
