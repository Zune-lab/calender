// @ts-check
import { lsGet, STORAGE_KEYS, fmtLocalDate, offlineRead, getPriorityInfo, escapeHtml, weekSlideIn, parseLocalDateStr, lsSet } from '../../core/shared';
import { tkbState } from './calendar-0-state';
import { currentUser, sbClient } from './calendar-1-core';
import { plannerPlansRead, PLANNER_COLORS, plannerIsSameDate, plannerGetMonday, plannerPlanUpdate } from './calendar-4-planner-notify';
import { updatePlannerWeekHeader, updatePlannerWeekLabel } from './calendar-5-planner-ui';
import { loadPlannerBlocks, plannerClassMinutes, loadClassMarks } from './calendar-5-planner-blocks';
// ===== calendar-5b-planner-overview.ts =====
// Chế độ xem "Tổng quan" gọn cho Kế Hoạch Ngày:
//   - Thẻ tiến độ năm (xx% of the year passed, còn N ngày)
//   - Lưới 5 tuần, mỗi ngày tối đa 3 chip 1 dòng (thanh màu + icon tick/vòng tròn + tên),
//     phần dư hiện "+N". Hôm nay được khoanh tròn.
// Dùng lại: plannerWeekStart, plannerGetMonday, fmtLocalDate, plannerIsSameDate,
// PRIORITY_LEVELS, PLANNER_COLORS (calendar-4) và escapeHtml (shared.ts).

const PLANNER_OVERVIEW_WEEKS = 5;      // số tuần hiển thị
const PLANNER_OVERVIEW_MAX_CHIPS = 3;  // số chip tối đa mỗi ngày (phần dư -> "+N")
const PLANNER_OVERVIEW_DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']; // lưới bắt đầu từ Thứ 2

export let plannerViewMode = (function () {
    try { return lsGet(STORAGE_KEYS.plannerViewMode) === 'overview' ? 'overview' : 'grid'; }
    catch (e) { return 'grid'; }
})();
let plannerOverviewByDate: any = {}; // { 'YYYY-MM-DD': [ {kind:'plan'|'due', id, title, color, done, sort} ] }
let plannerOverviewBound = false;

function plannerOverviewDates() {
    const start = new Date(tkbState.plannerWeekStart);
    start.setHours(0, 0, 0, 0);
    const arr: any[] = [];
    for (let i = 0; i < PLANNER_OVERVIEW_WEEKS * 7; i++) {
        const d = new Date(start);
        d.setDate(d.getDate() + i);
        arr.push(d);
    }
    return arr;
}

// ---------- Thẻ tiến độ năm ----------
function renderPlannerYearCard() {
    const el = document.getElementById('planner-year-card');
    if (!el) return;
    const now = new Date();
    const y = now.getFullYear();
    const startY = new Date(y, 0, 1), startNext = new Date(y + 1, 0, 1);
    const totalDays = Math.round((startNext.getTime() - startY.getTime()) / 86400000);
    const dayOfYear = Math.floor((new Date(y, now.getMonth(), now.getDate()).getTime() - startY.getTime()) / 86400000) + 1;
    const pct = Math.round((dayOfYear / totalDays) * 100);
    const left = totalDays - dayOfYear;
    el.innerHTML =
        `<div class="pov-year-top"><span class="pov-year-num">${y}</span><span class="pov-year-pct">${pct}%</span></div>` +
        `<div class="pov-year-bar"><div class="pov-year-bar-fill" style="width:${pct}%"></div></div>` +
        `<div class="pov-year-bottom"><span>${pct}% of the year passed</span><span>${left} days left</span></div>`;
}

// ---------- Tải dữ liệu 5 tuần ----------
let plannerOverviewSeq = 0;
export async function loadPlannerOverview() {
    if (!currentUser) return;
    const seq = ++plannerOverviewSeq;
    // Hướng đổi tuần do plannerNavigated() ghi lại: có hướng -> mờ lưới cũ trong lúc chờ dữ liệu, vẽ xong thì trượt các hàng tuần vào.
    const navDir = tkbState._plannerNavDir;
    tkbState._plannerNavDir = 0;
    const gridEl = document.getElementById('planner-overview-grid');
    if (gridEl && navDir) gridEl.classList.add('is-week-loading');
    const dates = plannerOverviewDates();
    const startStr = fmtLocalDate(dates[0]);
    const endStr = fmtLocalDate(dates[dates.length - 1]);

    updatePlannerOverviewLabel(dates);
    renderPlannerYearCard();

    const [plansRes, dueRes] = await Promise.all([
        offlineRead(`plans:${startStr}:${endStr}`, () => plannerPlansRead(startStr, endStr).select('*')
            .eq('user_id', currentUser.id)
            .gte('plan_date', startStr).lte('plan_date', endStr)
            .order('start_min', { ascending: true })),
        offlineRead(`due:${startStr}:${endStr}`, () => sbClient.from('subject_details')
            .select('id, content, type, due_date, priority')
            .eq('user_id', currentUser.id).eq('status', 'upcoming')
            .gte('due_date', startStr).lte('due_date', endStr)),
        loadClassMarks()
    ]);

    if (seq !== plannerOverviewSeq) return; // đã có lần tải mới hơn (đổi tuần nhanh) -> bỏ kết quả cũ
    plannerOverviewByDate = {};
    dates.forEach(d => { plannerOverviewByDate[fmtLocalDate(d)] = []; });

    if (plansRes.error) {
        console.error('[PlannerOverview] Failed to load plans:', plansRes.error.message);
    } else {
        (plansRes.data || []).forEach((r: any) => {
            if (!plannerOverviewByDate[r.plan_date]) return;
            plannerOverviewByDate[r.plan_date].push({
                kind: 'plan', id: r.id, title: r.title || '(untitled)',
                color: r.color || PLANNER_COLORS[0], done: !!r.is_done, sort: r.start_min || 0
            });
        });
    }
    if (dueRes.error) {
        console.error('[PlannerOverview] Failed to load due tasks:', dueRes.error.message);
    } else {
        (dueRes.data || []).forEach((it: any) => {
            if (!plannerOverviewByDate[it.due_date]) return;
            const info = getPriorityInfo(it.priority);
            plannerOverviewByDate[it.due_date].push({
                kind: 'due', id: it.id, title: it.content || '(untitled)',
                color: info.color, done: false, sort: -1 // việc có hạn xếp trước
            });
        });
    }

    // Trong 1 ngày: việc chưa xong lên trước, việc đã xong xuống sau, rồi theo giờ bắt đầu
    (Object.values(plannerOverviewByDate) as any[]).forEach(list => {
        list.sort((a: any, b: any) => (a.done - b.done) || (a.sort - b.sort));
    });
    renderPlannerOverview(navDir);
}

function updatePlannerOverviewLabel(dates: Date[]) {
    const label = document.getElementById('planner-week-text');
    if (!label) return;
    const a = dates[0], b = dates[dates.length - 1];
    label.innerText = `${a.getDate()} thg ${a.getMonth() + 1} – ${b.getDate()} thg ${b.getMonth() + 1}`;
}

// ---------- Vẽ lưới ----------
function plannerOverviewChipHtml(it: any) {
    const icon = it.done
        ? '<i class="fas fa-circle-check pov-ico"></i>'
        : '<i class="far fa-circle pov-ico"></i>';
    return `<button type="button" class="pov-chip${it.done ? ' is-done' : ''}" style="--c:${it.color}" ` +
        `data-kind="${it.kind}" data-id="${it.id}" title="${escapeHtml(it.title)}">` +
        `${icon}<span class="pov-chip-text">${escapeHtml(it.title)}</span></button>`;
}

function renderPlannerOverview(dir?: number) {
    const grid = document.getElementById('planner-overview-grid');
    if (!grid) return;
    const dates = plannerOverviewDates();
    const today = new Date();

    let html = '<div class="pov-dow-row">' +
        PLANNER_OVERVIEW_DOW.map(n => `<div class="pov-dow">${n}</div>`).join('') + '</div>';

    for (let w = 0; w < PLANNER_OVERVIEW_WEEKS; w++) {
        html += '<div class="pov-week">';
        for (let i = 0; i < 7; i++) {
            const d = dates[w * 7 + i];
            const key = fmtLocalDate(d);
            const items = plannerOverviewByDate[key] || [];
            const shown = items.slice(0, PLANNER_OVERVIEW_MAX_CHIPS);
            const extra = items.length - shown.length;
            const isToday = plannerIsSameDate(d, today);
            const classMin = plannerClassMinutes(d); // đã trừ giờ cúp và lớp nghỉ
            const dateLabel = (d.getDate() === 1 || (w === 0 && i === 0))
                ? `${d.getDate()}<small>/${d.getMonth() + 1}</small>` : `${d.getDate()}`;
            html += `<div class="pov-day${isToday ? ' is-today' : ''}" data-date="${key}">` +
                `<button type="button" class="pov-daynum" data-date="${key}" title="Open this week in the time grid">${dateLabel}</button>` +
                (classMin ? `<span class="pov-class"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-label="Class"><path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/></svg> ${Math.round(classMin / 6) / 10}h</span>` : '') +
                `<div class="pov-chips">${shown.map(plannerOverviewChipHtml).join('')}</div>` +
                (extra > 0 ? `<button type="button" class="pov-more" data-date="${key}">+${extra}</button>` : '') +
                `</div>`;
        }
        html += '</div>';
    }
    grid.innerHTML = html;
    grid.classList.remove('is-week-loading');
    // Đổi tuần: cả cửa sổ 5 tuần dịch 1 tuần -> các hàng trượt DỌC (tuần sau: từ dưới lên, tuần trước: từ trên xuống), lần lượt từng hàng.
    // Vẽ lại do tick chip/đổi chế độ không truyền `dir` nên không animate.
    weekSlideIn(grid.querySelectorAll('.pov-week'), dir, { axis: 'y', dist: 12, stagger: 28, duration: 300, scale: 1, step: (el: HTMLElement, i: number) => i });
}

// ---------- Tương tác ----------
function bindPlannerOverviewEvents() {
    if (plannerOverviewBound) return;
    const grid = document.getElementById('planner-overview-grid');
    if (!grid) return;
    plannerOverviewBound = true;

    grid.addEventListener('click', async (e) => {
        // Bấm số ngày hoặc "+N" -> nhảy sang lưới giờ của đúng tuần đó
        const jump = ((e.target as Element).closest('.pov-daynum, .pov-more') as HTMLButtonElement);
        if (jump) {
            tkbState.plannerWeekStart = plannerGetMonday(parseLocalDateStr(jump.dataset.date) || new Date());
            setPlannerViewMode('grid');
            return;
        }
        // Bấm chip -> đổi trạng thái xong (kế hoạch) / hoàn thành (việc có hạn)
        const chip = ((e.target as Element).closest('.pov-chip') as HTMLButtonElement);
        if (!chip || chip.disabled) return;
        const id = chip.dataset.id; // giữ nguyên chuỗi (parseInt làm hỏng id dạng UUID)
        if (!id) return;
        chip.disabled = true;

        if (chip.dataset.kind === 'due') {
            await window.markTaskDone(id);
            loadPlannerOverview();
            return;
        }
        const dateKey = (chip.closest('.pov-day') as HTMLElement).dataset.date;
        const item = (plannerOverviewByDate[dateKey!] || []).find((x: any) => x.kind === 'plan' && String(x.id) === String(id));
        if (!item) { chip.disabled = false; return; }
        const next = !item.done;
        item.done = next;
        renderPlannerOverview(); // vẽ lại ngay (lạc quan), lỗi thì hoàn tác bên dưới
        const { error } = await plannerPlanUpdate(id, { is_done: next });
        if (error) {
            console.error('[PlannerOverview] Failed to save done state:', error.message);
            item.done = !next;
            renderPlannerOverview();
        }
    });
}

function plannerApplyViewHint() {
    const hint = document.querySelector('.planner-header-text p');
    if (!hint) return;
    (hint as HTMLElement).innerText = plannerViewMode === 'overview'
        ? 'Click a chip to mark it done. Click a date to open that week in the time grid'
        : 'Drag on the grid to create a task. Drag to move it (even to another day) or resize it to change the time';
}

// Ẩn/hiện lưới và tổng quan, tô nút đang chọn theo plannerViewMode
function applyPlannerViewMode() {
    const wrapper = document.getElementById('planner-wrapper');
    const overview = document.getElementById('planner-overview');
    if (wrapper) wrapper.style.display = plannerViewMode === 'overview' ? 'none' : '';
    if (overview) overview.style.display = plannerViewMode === 'overview' ? 'flex' : 'none';
    document.querySelectorAll('.planner-view-btn').forEach(b => {
        b.classList.toggle('active', (b as HTMLElement).dataset.mode === plannerViewMode);
    });
    plannerApplyViewHint();
}

window.setPlannerViewMode = function (mode) {
    plannerViewMode = mode === 'overview' ? 'overview' : 'grid';
    lsSet(STORAGE_KEYS.plannerViewMode, plannerViewMode);

    applyPlannerViewMode();

    bindPlannerOverviewEvents();
    updatePlannerWeekHeader();
    updatePlannerWeekLabel();   // trả nhãn tuần về dạng thường (overview sẽ tự ghi đè nếu cần)
    loadPlannerBlocks();        // loadPlannerBlocks tự rẽ nhánh theo plannerViewMode
};

// Gọi khi vào tab Kế Hoạch để khôi phục chế độ xem đã lưu
export function initPlannerViewMode() {
    bindPlannerOverviewEvents();
    applyPlannerViewMode();
}
