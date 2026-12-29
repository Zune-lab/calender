// @ts-check
// ===== calendar-5-planner-ui.js =====
// Phần 5 của calendar.js. Nạp SAU calendar-4-planner-notify.js (dùng chung các hằng số/hàm
// khai báo ở đó, ví dụ PLANNER_HOUR_PX, fmtLocalDate...).
// Nội dung: dựng lưới tuần Kế Hoạch Ngày, tải và vẽ các khối việc.
// Kéo-thả tạo/sửa khối và popup sửa việc nằm ở calendar-5a2-planner-editor.js.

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
                const end = Math.min(1440, st + parseInt(btn.dataset.min ?? '', 10));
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
                if (btn.id === 'planner-repeat-summary') { // việc thuộc chuỗi: bấm "Đổi" để bung các nút chọn kiểu lặp
                    repeatWrap.classList.remove('is-collapsed');
                    plannerFitEditor();
                    return;
                }
                if (btn.dataset.mode) {
                    repeatWrap.querySelectorAll('#planner-repeat-mode button').forEach(b => b.classList.toggle('active', b === btn));
                    plannerSyncRepeatUi(btn.dataset.mode);
                } else if (btn.dataset.dow) {
                    btn.classList.toggle('active');
                }
                plannerSyncSeriesApply();
                plannerFitEditor();
            });
            const weeksSelect = document.getElementById('planner-repeat-weeks');
            if (weeksSelect) weeksSelect.addEventListener('change', plannerSyncSeriesApply);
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
    plannerStashCurrentWeek();
    const prev = plannerWeekStart;
    plannerWeekStart = plannerGetMonday(parseLocalDateStr(dateStr) || new Date());
    const dir = plannerWeekStart > prev ? 1 : (plannerWeekStart < prev ? -1 : 0);
    updatePlannerWeekHeader();
    updatePlannerWeekLabel();
    plannerNavigated(dir);
    // Tuần đích có thể đã nhớ dữ liệu cũ -> bỏ để lần tải này lấy bản MỚI (có việc vừa lưu/dời sang đó).
    _plannerWeekCache.delete(plannerWeekKey(plannerWeekStart));
    if (!(typeof plannerViewMode !== 'undefined' && plannerViewMode === 'overview') && dir) {
        plannerSwapToCurrentWeek(dir);
    }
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

// ---- Đổi tuần: phản hồi NGAY (không chờ mạng) + trượt nhẹ theo hướng bấm ----
// Trước đây đổi tuần chỉ cập nhật tiêu đề rồi để NGUYÊN khối việc của tuần cũ cho tới khi truy vấn Supabase xong
// mới "nhảy" sang tuần mới (cảm giác chậm + giật). Giờ: (1) nhớ dữ liệu từng tuần đã xem, (2) tải sẵn tuần kề bên
// lúc rảnh, (3) khi đổi tuần vẽ ngay dữ liệu đã nhớ (hoặc lưới trống nếu chưa có) rồi mới đồng bộ lại bằng mạng.
const PLANNER_WEEK_CACHE_MAX = 16;
/** @type {Map<string, {blocks: any, allDay: any}>} */
const _plannerWeekCache = new Map();
let _plannerRenderedKey = '';   // tuần (thứ 2) đang được vẽ trên lưới

function plannerWeekKey(weekStart) { return fmtLocalDate(weekStart); }
function plannerDatesOf(weekStart) {
    return Array.from({ length: 7 }, (_, i) => new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i));
}
function plannerEmptyWeekMaps(dates) {
    /** @type {Record<string, any[]>} */ const m = {};
    dates.forEach(d => { m[fmtLocalDate(d)] = []; });
    return m;
}
function plannerRememberWeek(key, blocks, allDay) {
    _plannerWeekCache.delete(key); // đưa lên cuối = mới dùng gần nhất
    _plannerWeekCache.set(key, { blocks, allDay });
    while (_plannerWeekCache.size > PLANNER_WEEK_CACHE_MAX) _plannerWeekCache.delete(_plannerWeekCache.keys().next().value);
}
// Lưu tuần đang xem TRƯỚC khi rời đi (gồm cả các sửa tại chỗ chưa kịp tải lại).
function plannerStashCurrentWeek() {
    if (_plannerRenderedKey === plannerWeekKey(plannerWeekStart)) {
        plannerRememberWeek(_plannerRenderedKey, plannerBlocksByDate, plannerAllDayByDate);
    }
}
function plannerWeekSignature(blocks, allDay) { return JSON.stringify([blocks, allDay]); }

// Tải sẵn TUẦN HIỆN TẠI vào bộ nhớ ngay sau đăng nhập -> mở tab Kế Hoạch là vẽ được luôn, không hiện lưới trống rồi mới "nhảy" việc vào.
async function plannerPrefetchCurrentWeek() {
    const weekStart = plannerGetMonday(new Date());
    const key = plannerWeekKey(weekStart);
    if (_plannerWeekCache.has(key)) return;
    try {
        const res = await plannerFetchWeek(weekStart);
        if (!res.error && !res.dueErr && !_plannerWeekCache.has(key)) plannerRememberWeek(key, res.blocks, res.allDay);
    } catch (e) { /* lỗi thì thôi: mở tab vẫn tải như bình thường */ }
}

// Tải 1 tuần (2 truy vấn chạy song song) -> { blocks, allDay, error }
async function plannerFetchWeek(weekStart) {
    const dates = plannerDatesOf(weekStart);
    const startStr = fmtLocalDate(dates[0]);
    const endStr = fmtLocalDate(dates[6]);
    const [{ data, error }, { data: dueItems, error: dueErr }] = await Promise.all([
        offlineRead(`plans:${startStr}:${endStr}`, () => plannerPlansRead(startStr, endStr)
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
    const blocks = plannerEmptyWeekMaps(dates);
    (data || []).forEach(r => {
        if (!blocks[r.plan_date]) blocks[r.plan_date] = [];
        blocks[r.plan_date].push({ id: r.id, title: r.title || '', start_min: r.start_min, end_min: r.end_min, color: r.color || PLANNER_COLORS[0], priority: r.priority || 'normal', notify_lead_min: r.notify_lead_min ?? null, is_done: !!r.is_done, series_id: r.series_id || null });
    });
    const allDay = plannerEmptyWeekMaps(dates);
    (dueItems || []).forEach(item => {
        if (!allDay[item.due_date]) allDay[item.due_date] = [];
        allDay[item.due_date].push(item);
    });
    return { blocks, allDay, error, dueErr };
}

// Tải sẵn tuần trước/sau lúc trình duyệt rảnh để bấm đổi tuần là có ngay.
let _plannerPrefetchTimer = 0;
function plannerPrefetchNeighbors() {
    if (!currentUser) return;
    clearTimeout(_plannerPrefetchTimer);
    _plannerPrefetchTimer = window.setTimeout(async () => {
        const base = plannerWeekStart;
        for (const delta of [1, -1]) {
            const ws = new Date(base.getFullYear(), base.getMonth(), base.getDate() + delta * 7);
            const key = plannerWeekKey(ws);
            if (_plannerWeekCache.has(key)) continue;
            try {
                const res = await plannerFetchWeek(ws);
                if (!res.error && !res.dueErr && !_plannerWeekCache.has(key)) plannerRememberWeek(key, res.blocks, res.allDay);
            } catch (e) { /* tải sẵn là phần thưởng thêm, lỗi thì bỏ qua */ }
        }
    }, 600);
}

// Tuần mới hiện dần + dịch nhẹ theo hướng bấm: khối việc + thẻ "cả ngày". Lưới, đường kẻ
// giờ vẫn đứng yên. Dùng chung weekSlideIn() (core/shared.js) -> cùng cảm giác với TKB và chế độ Tổng quan.
function plannerAnimateBlocksIn(dir) {
    if (!dir) return;
    // Nhẹ và đồng loạt (không trễ theo cột): chỉ khối việc/thẻ "cả ngày" dịch ~14px + hiện dần, để tuần mới "hiện ra" chứ không "bay qua".
    weekSlideIn(document.querySelectorAll('#planner-week-tracks .planner-block'), dir, { dist: 10, stagger: 0, duration: 240, scale: 1 });
    // Thẻ "cả ngày" và gợi ý tuần trống chỉ hiện dần (không dịch) để không lệch so với dải/khung đứng yên quanh nó.
    weekSlideIn(document.querySelectorAll('#planner-allday-row .planner-allday-chip'), dir, { dist: 0, duration: 220 });
    const hint = document.getElementById('planner-empty-hint');
    if (hint && !hint.classList.contains('is-hidden')) weekSlideIn([hint], dir, { dist: 0, duration: 240 });
}
// Gọi NGAY sau khi plannerWeekStart đổi (dir: +1 tuần sau / -1 tuần trước): nhãn tuần mờ dần (header Thứ/ngày đứng yên),
// còn chế độ Tổng quan thì ghi nhớ hướng để loadPlannerOverview() trượt các hàng tuần khi dữ liệu về.
let _plannerNavDir = 0;
function plannerNavigated(dir) {
    if (!dir) return;
    weekSlideIn([document.getElementById('planner-week-text')], dir, { dist: 0, duration: 240 });
    if (typeof plannerViewMode !== 'undefined' && plannerViewMode === 'overview') {
        _plannerNavDir = dir;
        return;
    }
}
function plannerSetWeekLoading(on) {
    const wrap = document.getElementById('planner-week-tracks');
    if (wrap) wrap.classList.toggle('is-week-loading', !!on);
    const allDay = document.getElementById('planner-allday-row'); // dải "cả ngày" cũng phải ẩn dữ liệu tuần cũ trong lúc chờ
    if (allDay) allDay.classList.toggle('is-week-loading', !!on);
}

// Vẽ NGAY tuần `plannerWeekStart`: dùng dữ liệu đã nhớ nếu có, chưa có thì lưới trống (không hiện gợi ý "chưa có việc"
// vì đang tải). Sau đó loadPlannerBlocks() đồng bộ lại với server.
function plannerSwapToCurrentWeek(dir) {
    closePlannerEditor();
    const key = plannerWeekKey(plannerWeekStart);
    const cached = _plannerWeekCache.get(key);
    if (!cached) {
        // Chưa có dữ liệu tuần này: KHÔNG vẽ lưới trống (nháy). Giữ khối cũ, làm mờ + khoá thao tác tới khi tải xong.
        _plannerPendingDir = dir;
        plannerSetWeekLoading(true);
        return;
    }
    plannerSetWeekLoading(false);
    plannerBlocksByDate = cached.blocks;
    plannerAllDayByDate = cached.allDay;
    _plannerRenderedKey = key;
    renderPlannerBlocks(false);
    renderPlannerNowLine();
    renderPlannerAllDay();
    plannerAnimateBlocksIn(dir);
}
let _plannerPendingDir = 0; // hướng trượt chờ áp dụng khi dữ liệu tuần mới tải xong

window.changePlannerWeek = function(delta) {
    plannerStashCurrentWeek();
    const d = new Date(plannerWeekStart);
    d.setDate(d.getDate() + delta * 7);
    plannerWeekStart = d;
    const dir = delta > 0 ? 1 : -1;
    updatePlannerWeekHeader();
    updatePlannerWeekLabel();
    plannerNavigated(dir);
    if (!(typeof plannerViewMode !== 'undefined' && plannerViewMode === 'overview')) plannerSwapToCurrentWeek(dir);
    loadPlannerBlocks();
};

window.goToPlannerThisWeek = function() {
    plannerNeedScrollNow = true;
    plannerStashCurrentWeek();
    const next = plannerGetMonday(new Date());
    const dir = next > plannerWeekStart ? 1 : (next < plannerWeekStart ? -1 : 0);
    plannerWeekStart = next;
    updatePlannerWeekHeader();
    updatePlannerWeekLabel();
    plannerNavigated(dir);
    if (!(typeof plannerViewMode !== 'undefined' && plannerViewMode === 'overview') && dir) plannerSwapToCurrentWeek(dir);
    loadPlannerBlocks();
};

let _plannerLoadSeq = 0;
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

    const weekStart = plannerWeekStart;
    const key = plannerWeekKey(weekStart);

    // Có dữ liệu đã nhớ mà lưới chưa vẽ tuần này (vd mở tab lần đầu) -> vẽ ngay, khỏi chờ mạng.
    // Đang chờ tuần mới sau khi bấm đổi tuần (khối cũ còn hiện, đã làm mờ) thì KHÔNG vẽ lưới trống.
    const cached = _plannerWeekCache.get(key);
    const waitingSwap = tracksWrap.classList.contains('is-week-loading');
    if (_plannerRenderedKey !== key && !waitingSwap) {
        if (cached) {
            plannerBlocksByDate = cached.blocks;
            plannerAllDayByDate = cached.allDay;
        } else {
            plannerBlocksByDate = plannerEmptyWeekMaps(plannerDatesOf(weekStart));
            plannerAllDayByDate = plannerEmptyWeekMaps(plannerDatesOf(weekStart));
        }
        _plannerRenderedKey = key;
        renderPlannerBlocks(!cached);
        renderPlannerNowLine();
        renderPlannerAllDay();
        plannerApplyInitialScroll(false);
    }
    const hadData = !!cached || (_plannerRenderedKey === key && Object.values(plannerBlocksByDate).some(a => a.length));

    // Trong lúc chờ tuần mới, khối việc đang trong suốt (.is-week-loading) -> mạng treo thì phải bỏ chờ, không để "tàng hình" mãi
    let timer = 0;
    const res = await Promise.race([
        plannerFetchWeek(weekStart),
        new Promise((resolve) => { timer = window.setTimeout(() => resolve({ error: { message: 'Quá thời gian chờ máy chủ' } }), 10000); }),
    ]);
    clearTimeout(timer);
    if (loadSeq !== _plannerLoadSeq) return; // đã có lần tải mới hơn (đổi tuần tiếp) -> bỏ kết quả cũ

    if (res.error) {
        console.error('[Planner] Lỗi tải kế hoạch tuần:', res.error.message);
        if (waitingSwap) { // khối cũ đang hiện là của tuần KHÁC -> thay bằng lưới trống của tuần này
            plannerBlocksByDate = plannerEmptyWeekMaps(plannerDatesOf(weekStart));
            plannerAllDayByDate = plannerEmptyWeekMaps(plannerDatesOf(weekStart));
            _plannerRenderedKey = key;
            renderPlannerAllDay();
        }
        plannerSetWeekLoading(false);
        renderPlannerBlocks(false); // bỏ trạng thái "đang tải" (hiện gợi ý trống nếu thật sự không có gì)
        if (!hadData && typeof showAlert === 'function') showAlert('Không tải được Kế Hoạch Ngày. Vui lòng kiểm tra mạng rồi đổi tuần/tải lại.', 'Lỗi kết nối');
        return;
    }
    if (res.dueErr) console.error('[Planner] Lỗi tải Ghi chú/Công việc sắp tới Hạn:', res.dueErr.message);

    // Chỉ vẽ lại khi dữ liệu server KHÁC cái đang hiện (tránh nháy khi đổi tuần đã có sẵn trong bộ nhớ).
    const sameAsShown = !waitingSwap && plannerWeekSignature(res.blocks, res.allDay) === plannerWeekSignature(plannerBlocksByDate, plannerAllDayByDate);
    plannerBlocksByDate = res.blocks;
    plannerAllDayByDate = res.dueErr ? plannerAllDayByDate : res.allDay;
    plannerRememberWeek(key, plannerBlocksByDate, plannerAllDayByDate);
    _plannerRenderedKey = key;
    if (waitingSwap || !sameAsShown || !hadData) {
        plannerSetWeekLoading(false);
        renderPlannerBlocks(false);
        renderPlannerNowLine();
        renderPlannerAllDay();
        if (waitingSwap) { plannerAnimateBlocksIn(_plannerPendingDir); _plannerPendingDir = 0; }
    } else {
        const hint = document.getElementById('planner-empty-hint'); // dữ liệu y hệt: giữ nguyên khối, chỉ chốt gợi ý trống
        if (hint) hint.classList.toggle('is-hidden', Object.values(plannerBlocksByDate).some(a => a.length));
    }
    plannerApplyInitialScroll(false);
    plannerPrefetchNeighbors();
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
            layout.set(b.id, { col: colIndex, totalCols: 0, span: 1 }); // totalCols + span điền nốt bên dưới
        });
        const totalCols = colEnds.length;
        g.forEach(b => { layout.get(b.id).totalCols = totalCols; });
        // 3) Giãn khối sang các cột TRỐNG bên phải (không có việc nào chồng giờ ở đó) -> khối đỡ hẹp hơn mức cần thiết,
        //    giống Google Calendar: 1 việc dài nằm cạnh 2 việc ngắn sẽ chiếm phần cột còn thừa khi 2 việc kia đã hết.
        g.forEach(b => {
            const L = layout.get(b.id);
            let span = 1;
            for (let c = L.col + 1; c < totalCols; c++) {
                const blocked = g.some(o => o !== b && layout.get(o.id).col === c && o.start_min < b.end_min && o.end_min > b.start_min);
                if (blocked) break;
                span++;
            }
            L.span = span;
        });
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
        const L = layout.get(b.id) || { col: 0, totalCols: 1, span: 1 };
        positionPlannerBlockEl(el, b.start_min, b.end_min, L.col, L.totalCols, L.span);
    });
    return layout.get(movingId) || { col: 0, totalCols: 1, span: 1 };
}

// Vẽ lại layout (cột) cho toàn bộ khối của 1 ngày, dùng khi render tĩnh (không kéo-thả)
function applyPlannerDayReflow(dateStr, colEl) {
    const blocks = plannerBlocksByDate[dateStr] || [];
    const layout = computePlannerDayLayout(blocks);
    blocks.forEach(b => {
        const el = colEl.querySelector(`.planner-block[data-id="${b.id}"]`);
        if (!el) return;
        const L = layout.get(b.id) || { col: 0, totalCols: 1, span: 1 };
        positionPlannerBlockEl(el, b.start_min, b.end_min, L.col, L.totalCols, L.span);
    });
}

// loading = true: đang chờ dữ liệu tuần mới -> chưa hiện gợi ý "chưa có việc" (tránh nháy sai).
function renderPlannerBlocks(loading) {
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
    if (emptyHint) emptyHint.classList.toggle('is-hidden', !!loading || totalBlocks > 0);
    renderPlannerNowLine();
}

function buildPlannerBlockEl(b, dateStr) {
    const el = document.createElement('div');
    const durationMin = b.end_min - b.start_min;
    el.className = 'planner-block' + (durationMin <= 40 ? ' is-compact' : '') + (b.is_done ? ' is-done' : '') + (b.id === plannerArmedId ? ' is-armed' : '');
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
    /** @type {Element} */ (el.querySelector('.planner-block-body')).addEventListener('pointerdown', (e) => onPlannerBlockPointerDown(e, b.id, dateStr, 'move'));
    el.querySelectorAll('.planner-block-handle').forEach(h => {
        h.addEventListener('pointerdown', (e) => onPlannerBlockPointerDown(e, b.id, dateStr, /** @type {HTMLElement} */ (h).dataset.handle === 'top' ? 'resize-top' : 'resize-bottom'));
    });
    // Nút tick "đã xong": chặn pointerdown nổi bọt lên .planner-block-body (nếu không chặn, bấm vào
    // nút sẽ bị hiểu nhầm thành bắt đầu KÉO/DI CHUYỂN khối, vì body có listener pointerdown riêng).
    const checkBtn = /** @type {Element} */ (el.querySelector('.planner-block-check'));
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

    const { error } = await plannerPlanUpdate(blockId, { is_done: nextDone });
    if (error) {
        console.error('[Planner] Lỗi lưu trạng thái đã xong:', error.message);
        block.is_done = !nextDone;
        blockEl.classList.toggle('is-done', block.is_done);
        checkBtn.classList.toggle('checked', block.is_done);
        checkBtn.title = block.is_done ? 'Đánh dấu chưa xong' : 'Đánh dấu đã xong';
    }
}

function positionPlannerBlockEl(el, startMin, endMin, col = 0, totalCols = 1, span = 1) {
    el.style.top = ((startMin / 60) * PLANNER_HOUR_PX) + 'px';
    el.style.height = Math.max(20, ((endMin - startMin) / 60) * PLANNER_HOUR_PX) + 'px';
    const durationMin = endMin - startMin;
    el.classList.toggle('is-compact', durationMin <= 40);
    applyPlannerBlockColumn(el, col, totalCols, span);
}

// Đặt left/width theo cột:
// - totalCols === 1 (không trùng giờ với ai): full ngang, chừa lề PLANNER_COL_EDGE 2 bên (như bản cũ).
// - totalCols === 2: chia đôi cạnh nhau (mỗi khối >= ~nửa cột nên vẫn đọc được tên), khối được giãn sang cột trống bên phải (span).
// - totalCols >= 3: cột ngày trên điện thoại chỉ rộng ~120px, chia 3-4 phần thì mỗi khối chỉ còn ~25px, không đọc nổi.
//   Chuyển sang kiểu XẾP CHỒNG LỆCH: khối nào cũng rộng ~60-70%, khối sau lệch sang phải một chút và nằm đè lên khối trước
//   (lề trái của khối trước vẫn lộ ra để thấy/chạm được). Chạm/rê vào khối nào thì nó nổi lên trên cùng (CSS .is-stacked).
const PLANNER_STACK_MIN_COLS = 3;
const PLANNER_STACK_MIN_WIDTH_PCT = 58; // % bề rộng tối thiểu của 1 khối trong kiểu xếp chồng
function applyPlannerBlockColumn(el, col, totalCols, span = 1) {
    const stacked = totalCols >= PLANNER_STACK_MIN_COLS;
    el.classList.toggle('is-stacked', stacked);
    if (!totalCols || totalCols <= 1) {
        el.style.left = PLANNER_COL_EDGE + 'px';
        el.style.right = PLANNER_COL_EDGE + 'px';
        el.style.width = '';
        el.style.removeProperty('--stack-i');
        return;
    }
    const edge2 = PLANNER_COL_EDGE * 2;
    el.style.right = 'auto';
    if (stacked) {
        const stepPct = Math.min(16, (100 - PLANNER_STACK_MIN_WIDTH_PCT) / (totalCols - 1));
        const widthPct = 100 - stepPct * (totalCols - 1);
        el.style.left = `calc(${PLANNER_COL_EDGE}px + (100% - ${edge2}px) * ${(col * stepPct / 100).toFixed(4)})`;
        el.style.width = `calc((100% - ${edge2}px) * ${(widthPct / 100).toFixed(4)})`;
        el.style.setProperty('--stack-i', String(col));
        return;
    }
    el.style.removeProperty('--stack-i');
    const frac = col / totalCols;
    el.style.left = `calc(${PLANNER_COL_EDGE}px + (100% - ${edge2}px) * ${frac} + ${PLANNER_COL_GAP / 2}px)`;
    el.style.width = `calc((100% - ${edge2}px) * ${span / totalCols} - ${PLANNER_COL_GAP}px)`;
}

// Desktop: hàng Thứ và cột giờ trong suốt nên CSS cần biết đã cuộn bao nhiêu để cắt phần khuất phía sau.
document.getElementById('planner-wrapper')?.addEventListener('scroll', function () {
    this.style.setProperty('--planner-scroll', `${this.scrollTop}px`);
    this.style.setProperty('--planner-scroll-x', `${this.scrollLeft}px`);
}, { passive: true });
