// @ts-check
import { fmtLocalDate, parseLocalDateStr, fmtDM, offlineRead, weekSlideIn } from '../../core/shared';
import { tkbState } from './calendar-0-state';
import { PLANNER_HOUR_PX, plannerFmtHM, plannerIsSameDate, plannerGetMonday, PLANNER_MIN_DURATION, PLANNER_COLORS, plannerWeekDates, plannerDayName, plannerPlansRead } from './calendar-4-planner-notify';
import { loadPlannerBlocks, renderPlannerNowLine, renderPlannerBlocks, renderPlannerAllDay } from './calendar-5-planner-blocks';
import { onPlannerTracksPointerDown } from './calendar-5a-planner-drag-editor';
import { plannerParseHM, plannerFitEditor, plannerSyncRepeatUi, plannerSyncSeriesApply, savePlannerEditor, deletePlannerEditorBlock, duplicatePlannerEditorBlock, closePlannerEditor, openPlannerEditor } from './calendar-5a2-planner-editor';
import { initPlannerViewMode, plannerViewMode } from './calendar-5b-planner-overview';
import { currentUser, sbClient } from './calendar-1-core';
// ===== calendar-5-planner-ui.ts =====
// Phần 5 của calendar.js. (dùng chung các hằng số/hàm
// khai báo ở đó, ví dụ PLANNER_HOUR_PX, fmtLocalDate...).
// Nội dung: dựng lưới tuần Kế Hoạch Ngày, tải và vẽ các khối việc.
// Kéo-thả tạo/sửa khối và popup sửa việc nằm ở calendar-5a2-planner-editor.ts.

// ---- Không cho thêm/dời việc về NGÀY ĐÃ QUA (so chuỗi YYYY-MM-DD là đủ, vì cùng định dạng) ----
// Việc đã có ở ngày cũ vẫn sửa/tick/xóa bình thường; chỉ chặn TẠO MỚI và DỜI SANG ngày cũ khác.
export function plannerIsPastDate(dateStr: string) {
    return !!dateStr && dateStr < fmtLocalDate(new Date());
}

export function initDayPlanner() {
    const header = document.getElementById('planner-week-header');
    const hoursCol = document.getElementById('planner-hours-col');
    const tracksWrap = document.getElementById('planner-week-tracks');
    if (!header || !hoursCol || !tracksWrap) return;

    if (!tkbState.plannerBuilt) {
        tkbState.plannerBuilt = true;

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
            // đã có ở calendar-2-timetable-modal.ts), rồi tải lại dải này để thẻ biến mất ngay.
            alldayRow.addEventListener('click', async (e) => {
                const chip = ((e.target as Element).closest('.planner-allday-chip') as HTMLButtonElement);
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
                const btn = ((e.target as Element).closest('button[data-min]') as HTMLButtonElement);
                if (!btn) return;
                const st = plannerParseHM((document.getElementById('planner-editor-start') as HTMLInputElement).value);
                if (st === null) return;
                const end = Math.min(1440, st + parseInt(btn.dataset.min ?? '', 10));
                (document.getElementById('planner-editor-end') as HTMLInputElement).value = plannerFmtHM(end);
                durWrap.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
            });
        }

        // Lặp lại: chọn chế độ (không/hằng ngày/theo thứ) + các thứ trong tuần
        const repeatWrap = document.getElementById('planner-editor-repeat');
        if (repeatWrap) {
            repeatWrap.addEventListener('click', (e) => {
                const btn = ((e.target as Element).closest('button') as HTMLElement | null);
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
        document.getElementById('planner-editor-duplicate')?.addEventListener('click', duplicatePlannerEditorBlock);
        [titleInput, startInput, endInput].forEach(inp => {
            if (!inp) return;
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); savePlannerEditor(); }
                if (e.key === 'Escape') { e.preventDefault(); closePlannerEditor(); }
            });
        });

        if (tkbState.plannerNowTimer) clearInterval(tkbState.plannerNowTimer);
        // Tab ẩn thì bỏ qua; hiện lại thì vẽ bù ngay (đường kẻ "bây giờ" chỉ là phần hiển thị).
        tkbState.plannerNowTimer = setInterval(() => { if (!document.hidden) renderPlannerNowLine(); }, 60000);
        if (!tkbState.plannerNowVisBound) {
            tkbState.plannerNowVisBound = true;
            document.addEventListener('visibilitychange', () => { if (!document.hidden && tkbState.plannerNowTimer) renderPlannerNowLine(); });
        }
    }

    tkbState.plannerNeedScrollNow = true; // vừa mở tab -> lần vẽ lưới tới sẽ tự cuộn tới giờ hiện tại
    updatePlannerWeekHeader();
    updatePlannerWeekLabel();
    if (typeof initPlannerViewMode === 'function') initPlannerViewMode();
}

// ---- Tự cuộn lưới tới giờ hiện tại + thêm nhanh (đỡ phải cuộn/canh ngón tay trên điện thoại) ----


// Cuộn lưới sao cho mốc `min` (phút trong ngày) nằm cách mép trên vùng nhìn thấy ~1,5 giờ.
// opts.ifHidden: chỉ cuộn khi mốc đó đang nằm NGOÀI vùng nhìn thấy (dùng sau khi lưu việc mới).
export function plannerScrollToMinute(min: number, opts: any) {
    opts = opts || {};
    const wrapper = document.getElementById('planner-wrapper');
    const body = wrapper ? wrapper.querySelector('.planner-grid-body') : null;
    if (!wrapper || !body || !wrapper.clientHeight) return;
    const head = wrapper.querySelector('.planner-sticky-head');
    const headH = head ? (head as HTMLElement).offsetHeight : 0;
    // Mốc 0 giờ nằm ở ĐẦU CỘT NGÀY (.planner-day-col), không phải đầu .planner-grid-body (body còn padding-top 14px
    // phía trên) -> đo theo cột thì "bây giờ" mới trúng đúng giờ thay vì lệch ~14px.
    const track = wrapper.querySelector('.planner-day-col') || body;
    const bodyTop = track.getBoundingClientRect().top - wrapper.getBoundingClientRect().top + wrapper.scrollTop;
    const y = bodyTop + (min / 60) * PLANNER_HOUR_PX;          // vị trí mốc trong nội dung cuộn
    const visTop = wrapper.scrollTop + headH;                    // mép trên vùng nhìn thấy (dưới header dính)
    const visBottom = wrapper.scrollTop + wrapper.clientHeight;
    if (opts.ifHidden && y >= visTop && y + PLANNER_HOUR_PX * 0.5 <= visBottom) return;
    /** @type {ScrollToOptions} */
    const target: ScrollToOptions = { top: Math.max(0, y - headH - PLANNER_HOUR_PX * 1.5), behavior: opts.smooth ? 'smooth' : 'auto' };
    // Cuộn NGANG phải đi CHUNG 1 lệnh scrollTo với cuộn dọc: 2 lệnh scrollTo smooth liên tiếp trên cùng 1 khung thì lệnh sau
    // HUỶ hoạt ảnh của lệnh trước -> trước đây cuộn dọc tới "bây giờ" bị dừng giữa chừng, không tới đúng giờ.
    if (opts.dateStr !== undefined) target.left = plannerDayColumnLeft(opts.dateStr);
    wrapper.scrollTo(target);
}

// Gọi sau khi lưới đã vẽ: tuần hiện tại -> cuộn tới "bây giờ"; tuần khác -> cuộn tới 07:00.
export function plannerApplyInitialScroll(smooth: boolean) {
    if (!tkbState.plannerNeedScrollNow) return;
    tkbState.plannerNeedScrollNow = false;
    requestAnimationFrame(() => {
        const isThisWeek = plannerIsSameDate(plannerGetMonday(new Date()), tkbState.plannerWeekStart);
        const now = new Date();
        plannerScrollToMinute(isThisWeek ? now.getHours() * 60 + now.getMinutes() : 7 * 60, { smooth, dateStr: isThisWeek ? fmtLocalDate(now) : null });
    });
}

// Cuộn NGANG để cột của ngày `dateStr` hiện đủ trong khung (điện thoại chỉ thấy ~3 cột/lần).
// dateStr = null -> về đầu tuần (Thứ 2).
function plannerDayColumnLeft(dateStr: string) {
    const wrapper = document.getElementById('planner-wrapper');
    if (!wrapper || !wrapper.clientWidth) return 0;
    let left = 0;
    if (dateStr) {
        const col = (wrapper.querySelector(`.planner-day-col[data-date="${dateStr}"]`) as HTMLElement|null);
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
    tkbState.plannerNeedScrollNow = true;
    if (!plannerIsSameDate(plannerGetMonday(new Date()), tkbState.plannerWeekStart)) {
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
    const existingCount = (tkbState.plannerBlocksByDate[dateStr] || []).length;
    openPlannerEditor({
        id: null, dateStr, title: '', start_min: start, end_min: end,
        color: PLANNER_COLORS[existingCount % PLANNER_COLORS.length], centered: true
    });
};

// Chuyển lưới sang tuần chứa `dateStr` rồi tải lại (dùng khi việc vừa lưu/dời nằm ngoài tuần đang xem)
export async function plannerShowWeekOf(dateStr: string) {
    plannerStashCurrentWeek();
    const prev = tkbState.plannerWeekStart;
    tkbState.plannerWeekStart = plannerGetMonday(parseLocalDateStr(dateStr) || new Date());
    const dir = tkbState.plannerWeekStart > prev ? 1 : (tkbState.plannerWeekStart < prev ? -1 : 0);
    updatePlannerWeekHeader();
    updatePlannerWeekLabel();
    plannerNavigated(dir);
    // Tuần đích có thể đã nhớ dữ liệu cũ -> bỏ để lần tải này lấy bản MỚI (có việc vừa lưu/dời sang đó).
    _plannerWeekCache.delete(plannerWeekKey(tkbState.plannerWeekStart));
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

export function updatePlannerWeekHeader() {
    const dates = plannerWeekDates();
    const today = new Date();
    dates.forEach((d, i) => {
        const cell = document.getElementById(`planner-dh-${i}`);
        const col = document.getElementById(`planner-col-${i}`);
        if (!cell || !col) return;
        const isToday = plannerIsSameDate(d, today);
        (cell.querySelector('.dh-name') as HTMLElement).innerText = plannerDayName(d);
        (cell.querySelector('.dh-date') as HTMLElement).innerText = fmtDM(d);
        cell.classList.toggle('is-today', isToday);
        col.classList.toggle('is-today-col', isToday);
        col.dataset.date = fmtLocalDate(d);
        col.classList.toggle('is-past-col', plannerIsPastDate(col.dataset.date));
    });
}

export function updatePlannerWeekLabel() {
    const label = document.getElementById('planner-week-text');
    if (!label) return;
    const dates = plannerWeekDates();
    const start = dates[0], end = dates[6];
    const today = new Date();
    const isThisWeek = plannerIsSameDate(plannerGetMonday(today), tkbState.plannerWeekStart);
    const rangeText = `${fmtDM(start)} - ${fmtDM(end)}`;
    label.innerText = isThisWeek ? `This week, ${rangeText}` : `Week ${rangeText}`;
}

// ---- Đổi tuần: phản hồi NGAY (không chờ mạng) + trượt nhẹ theo hướng bấm ----
// Trước đây đổi tuần chỉ cập nhật tiêu đề rồi để NGUYÊN khối việc của tuần cũ cho tới khi truy vấn Supabase xong
// mới "nhảy" sang tuần mới (cảm giác chậm + giật). Giờ: (1) nhớ dữ liệu từng tuần đã xem, (2) tải sẵn tuần kề bên
// lúc rảnh, (3) khi đổi tuần vẽ ngay dữ liệu đã nhớ (hoặc lưới trống nếu chưa có) rồi mới đồng bộ lại bằng mạng.
const PLANNER_WEEK_CACHE_MAX = 16;
/** @type {Map<string, {blocks: any, allDay: any}>} */
export const _plannerWeekCache = new Map();


export function plannerWeekKey(weekStart: Date) { return fmtLocalDate(weekStart); }
export function plannerDatesOf(weekStart: Date) {
    return Array.from({ length: 7 }, (_, i) => new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i));
}
export function plannerEmptyWeekMaps(dates: Date[]) {
    const m: Record<string, any[]> = {};
    dates.forEach((d: Date) => { m[fmtLocalDate(d)] = []; });
    return m;
}
export function plannerRememberWeek(key: string, blocks: any, allDay: any) {
    _plannerWeekCache.delete(key); // đưa lên cuối = mới dùng gần nhất
    _plannerWeekCache.set(key, { blocks, allDay });
    while (_plannerWeekCache.size > PLANNER_WEEK_CACHE_MAX) _plannerWeekCache.delete(_plannerWeekCache.keys().next().value);
}
// Lưu tuần đang xem TRƯỚC khi rời đi (gồm cả các sửa tại chỗ chưa kịp tải lại).
function plannerStashCurrentWeek() {
    if (tkbState._plannerRenderedKey === plannerWeekKey(tkbState.plannerWeekStart)) {
        plannerRememberWeek(tkbState._plannerRenderedKey, tkbState.plannerBlocksByDate, tkbState.plannerAllDayByDate);
    }
}
export function plannerWeekSignature(blocks: any, allDay: any) { return JSON.stringify([blocks, allDay]); }

// Tải sẵn TUẦN HIỆN TẠI vào bộ nhớ ngay sau đăng nhập -> mở tab Kế Hoạch là vẽ được luôn, không hiện lưới trống rồi mới "nhảy" việc vào.
export async function plannerPrefetchCurrentWeek() {
    const weekStart = plannerGetMonday(new Date());
    const key = plannerWeekKey(weekStart);
    if (_plannerWeekCache.has(key)) return;
    try {
        const res: any = await plannerFetchWeek(weekStart);
        if (!res.error && !res.dueErr && !_plannerWeekCache.has(key)) plannerRememberWeek(key, res.blocks, res.allDay);
    } catch (e) { /* lỗi thì thôi: mở tab vẫn tải như bình thường */ }
}

// Tải 1 tuần (2 truy vấn chạy song song) -> { blocks, allDay, error }
export async function plannerFetchWeek(weekStart: Date) {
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
    (data || []).forEach((r: any) => {
        if (!blocks[r.plan_date]) blocks[r.plan_date] = [];
        blocks[r.plan_date].push({ id: r.id, title: r.title || '', start_min: r.start_min, end_min: r.end_min, color: r.color || PLANNER_COLORS[0], priority: r.priority || 'normal', notify_lead_min: r.notify_lead_min ?? null, is_done: !!r.is_done, series_id: r.series_id || null });
    });
    const allDay = plannerEmptyWeekMaps(dates);
    (dueItems || []).forEach((item: any) => {
        if (!allDay[item.due_date]) allDay[item.due_date] = [];
        allDay[item.due_date].push(item);
    });
    return { blocks, allDay, error, dueErr };
}

// Tải sẵn tuần trước/sau lúc trình duyệt rảnh để bấm đổi tuần là có ngay.
let _plannerPrefetchTimer = 0;
export function plannerPrefetchNeighbors() {
    if (!currentUser) return;
    clearTimeout(_plannerPrefetchTimer);
    _plannerPrefetchTimer = window.setTimeout(async () => {
        const base = tkbState.plannerWeekStart;
        for (const delta of [1, -1]) {
            const ws = new Date(base.getFullYear(), base.getMonth(), base.getDate() + delta * 7);
            const key = plannerWeekKey(ws);
            if (_plannerWeekCache.has(key)) continue;
            try {
                const res: any = await plannerFetchWeek(ws);
                if (!res.error && !res.dueErr && !_plannerWeekCache.has(key)) plannerRememberWeek(key, res.blocks, res.allDay);
            } catch (e) { /* tải sẵn là phần thưởng thêm, lỗi thì bỏ qua */ }
        }
    }, 600);
}

// Tuần mới hiện dần + dịch nhẹ theo hướng bấm: khối việc + thẻ "cả ngày". Lưới, đường kẻ
// giờ vẫn đứng yên. Dùng chung weekSlideIn() (core/shared.ts) -> cùng cảm giác với TKB và chế độ Tổng quan.
export function plannerAnimateBlocksIn(dir: number) {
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

function plannerNavigated(dir: number) {
    if (!dir) return;
    weekSlideIn([document.getElementById('planner-week-text')], dir, { dist: 0, duration: 240 });
    if (typeof plannerViewMode !== 'undefined' && plannerViewMode === 'overview') {
        tkbState._plannerNavDir = dir;
        return;
    }
}
export function plannerSetWeekLoading(on: boolean) {
    const wrap = document.getElementById('planner-week-tracks');
    if (wrap) wrap.classList.toggle('is-week-loading', !!on);
    const allDay = document.getElementById('planner-allday-row'); // dải "cả ngày" cũng phải ẩn dữ liệu tuần cũ trong lúc chờ
    if (allDay) allDay.classList.toggle('is-week-loading', !!on);
}

// Vẽ NGAY tuần `plannerWeekStart`: dùng dữ liệu đã nhớ nếu có, chưa có thì lưới trống (không hiện gợi ý "chưa có việc"
// vì đang tải). Sau đó loadPlannerBlocks() đồng bộ lại với server.
function plannerSwapToCurrentWeek(dir: number) {
    closePlannerEditor();
    const key = plannerWeekKey(tkbState.plannerWeekStart);
    const cached = _plannerWeekCache.get(key);
    if (!cached) {
        // Chưa có dữ liệu tuần này: KHÔNG vẽ lưới trống (nháy). Giữ khối cũ, làm mờ + khoá thao tác tới khi tải xong.
        tkbState._plannerPendingDir = dir;
        plannerSetWeekLoading(true);
        return;
    }
    plannerSetWeekLoading(false);
    tkbState.plannerBlocksByDate = cached.blocks;
    tkbState.plannerAllDayByDate = cached.allDay;
    tkbState._plannerRenderedKey = key;
    renderPlannerBlocks(false);
    renderPlannerNowLine();
    renderPlannerAllDay();
    plannerAnimateBlocksIn(dir);
}


window.changePlannerWeek = function(delta) {
    plannerStashCurrentWeek();
    const d = new Date(tkbState.plannerWeekStart);
    d.setDate(d.getDate() + delta * 7);
    tkbState.plannerWeekStart = d;
    const dir = delta > 0 ? 1 : -1;
    updatePlannerWeekHeader();
    updatePlannerWeekLabel();
    plannerNavigated(dir);
    if (!(typeof plannerViewMode !== 'undefined' && plannerViewMode === 'overview')) plannerSwapToCurrentWeek(dir);
    loadPlannerBlocks();
};

window.goToPlannerThisWeek = function() {
    tkbState.plannerNeedScrollNow = true;
    plannerStashCurrentWeek();
    const next = plannerGetMonday(new Date());
    const dir = next > tkbState.plannerWeekStart ? 1 : (next < tkbState.plannerWeekStart ? -1 : 0);
    tkbState.plannerWeekStart = next;
    updatePlannerWeekHeader();
    updatePlannerWeekLabel();
    plannerNavigated(dir);
    if (!(typeof plannerViewMode !== 'undefined' && plannerViewMode === 'overview') && dir) plannerSwapToCurrentWeek(dir);
    loadPlannerBlocks();
};
