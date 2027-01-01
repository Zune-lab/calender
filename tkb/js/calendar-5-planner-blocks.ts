import { currentUser } from './calendar-1-core';
import { closePlannerEditor, plannerPrefetchSeriesInfo } from './calendar-5a2-planner-editor';
import { plannerViewMode, loadPlannerOverview } from './calendar-5b-planner-overview';
import { tkbState } from './calendar-0-state';
import { plannerWeekKey, _plannerWeekCache, plannerEmptyWeekMaps, plannerDatesOf, plannerApplyInitialScroll, plannerFetchWeek, plannerSetWeekLoading, plannerWeekSignature, plannerRememberWeek, plannerAnimateBlocksIn, plannerPrefetchNeighbors } from './calendar-5-planner-ui';
import { plannerWeekDates, plannerIsSameDate, PLANNER_HOUR_PX, plannerFmtHM, plannerPlanUpdate } from './calendar-4-planner-notify';
import { fmtLocalDate, getPriorityInfo, escapeHtml, calendarDayDiff, isSubjectActiveInWeek, sguPeriodStartMin, sguPeriodEndMin, parseVNExamDate, parseClockMinutes, baseSubjectKey, classAbsence, offlineRead } from '../../core/shared';
import { sbClient } from './calendar-1-core';
import type { ClassMark } from '../../core/shared';
import { plannerArmedId, onPlannerBlockPointerDown } from './calendar-5a-planner-drag-editor';
// ===== calendar-5-planner-blocks.ts: tải dữ liệu tuần và vẽ khối việc (tách từ calendar-5-planner-ui.ts) =====
let _plannerLoadSeq = 0;
export async function loadPlannerBlocks() {
    if (!currentUser) return;
    const loadSeq = ++_plannerLoadSeq; // bấm đổi tuần liên tiếp: chỉ lần gọi MỚI NHẤT được vẽ
    const tracksWrap = document.getElementById('planner-week-tracks');
    if (!tracksWrap) return;
    closePlannerEditor();

    // Chế độ "Tổng quan" (calendar-5b-planner-overview.ts) tự tải lưới 5 tuần của nó.
    if (typeof plannerViewMode !== 'undefined' && plannerViewMode === 'overview') {
        loadPlannerOverview();
        return;
    }

    const weekStart = tkbState.plannerWeekStart;
    const key = plannerWeekKey(weekStart);

    // Có dữ liệu đã nhớ mà lưới chưa vẽ tuần này (vd mở tab lần đầu) -> vẽ ngay, khỏi chờ mạng.
    // Đang chờ tuần mới sau khi bấm đổi tuần (khối cũ còn hiện, đã làm mờ) thì KHÔNG vẽ lưới trống.
    const cached = _plannerWeekCache.get(key);
    const waitingSwap = tracksWrap.classList.contains('is-week-loading');
    if (tkbState._plannerRenderedKey !== key && !waitingSwap) {
        if (cached) {
            tkbState.plannerBlocksByDate = cached.blocks;
            tkbState.plannerAllDayByDate = cached.allDay;
        } else {
            tkbState.plannerBlocksByDate = plannerEmptyWeekMaps(plannerDatesOf(weekStart));
            tkbState.plannerAllDayByDate = plannerEmptyWeekMaps(plannerDatesOf(weekStart));
        }
        tkbState._plannerRenderedKey = key;
        renderPlannerBlocks(!cached);
        renderPlannerNowLine();
        renderPlannerAllDay();
        plannerApplyInitialScroll(false);
    }
    const hadData = !!cached || (tkbState._plannerRenderedKey === key && (Object.values(tkbState.plannerBlocksByDate) as any[]).some(a => a.length));

    // Trong lúc chờ tuần mới, khối việc đang trong suốt (.is-week-loading) -> mạng treo thì phải bỏ chờ, không để "tàng hình" mãi
    let timer = 0;
    const res: any = await Promise.race([
        plannerFetchWeek(weekStart),
        new Promise((resolve) => { timer = window.setTimeout(() => resolve({ error: { message: 'Server request timed out' } }), 10000); }),
    ]);
    clearTimeout(timer);
    if (loadSeq !== _plannerLoadSeq) return; // đã có lần tải mới hơn (đổi tuần tiếp) -> bỏ kết quả cũ

    if (res.error) {
        console.error('[Planner] Failed to load the weekly plan:', res.error.message);
        if (waitingSwap) { // khối cũ đang hiện là của tuần KHÁC -> thay bằng lưới trống của tuần này
            tkbState.plannerBlocksByDate = plannerEmptyWeekMaps(plannerDatesOf(weekStart));
            tkbState.plannerAllDayByDate = plannerEmptyWeekMaps(plannerDatesOf(weekStart));
            tkbState._plannerRenderedKey = key;
            renderPlannerAllDay();
        }
        plannerSetWeekLoading(false);
        renderPlannerBlocks(false); // bỏ trạng thái "đang tải" (hiện gợi ý trống nếu thật sự không có gì)
        if (!hadData && typeof showAlert === 'function') showAlert('Could not load the daily planner. Check your connection, then switch weeks or reload.', 'Connection error');
        return;
    }
    if (res.dueErr) console.error('[Planner] Failed to load due notes and tasks:', res.dueErr.message);

    // Chỉ vẽ lại khi dữ liệu server KHÁC cái đang hiện (tránh nháy khi đổi tuần đã có sẵn trong bộ nhớ).
    const sameAsShown = !waitingSwap && plannerWeekSignature(res.blocks, res.allDay) === plannerWeekSignature(tkbState.plannerBlocksByDate, tkbState.plannerAllDayByDate);
    tkbState.plannerBlocksByDate = res.blocks;
    tkbState.plannerAllDayByDate = res.dueErr ? tkbState.plannerAllDayByDate : res.allDay;
    plannerRememberWeek(key, tkbState.plannerBlocksByDate, tkbState.plannerAllDayByDate);
    tkbState._plannerRenderedKey = key;
    if (waitingSwap || !sameAsShown || !hadData) {
        plannerSetWeekLoading(false);
        renderPlannerBlocks(false);
        renderPlannerNowLine();
        renderPlannerAllDay();
        if (waitingSwap) { plannerAnimateBlocksIn(tkbState._plannerPendingDir); tkbState._plannerPendingDir = 0; }
    } else {
        const hint = document.getElementById('planner-empty-hint'); // dữ liệu y hệt: giữ nguyên khối, chỉ chốt gợi ý trống
        if (hint) hint.classList.toggle('is-hidden', (Object.values(tkbState.plannerBlocksByDate) as any[]).some(a => a.length));
    }
    plannerApplyInitialScroll(false);
    plannerPrefetchNeighbors();
}



export function renderPlannerAllDay() {
    const dates = plannerWeekDates();
    let hasAny = false;
    dates.forEach((d, i) => {
        const col = document.getElementById(`planner-allday-${i}`);
        if (!col) return;
        const items = tkbState.plannerAllDayByDate[fmtLocalDate(d)] || [];
        if (items.length) hasAny = true;
        col.innerHTML = items.map((item: any) => {
            const info = getPriorityInfo(item.priority);
            const label = item.type === 'task' ? 'Task' : 'Note';
            const safeContent = escapeHtml(item.content || '(no content)');
            return `<button type="button" class="planner-allday-chip" style="--chip-color:${info.color}" data-id="${item.id}" title="${label}: ${safeContent} — click to mark as done">` +
                `<span class="allday-chip-dot"></span><span class="allday-chip-text">${safeContent}</span></button>`;
        }).join('');
    });
    const row = document.getElementById('planner-allday-row');
    if (row) row.classList.toggle('is-empty', !hasAny);
}

export function renderPlannerNowLine() {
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

function computePlannerDayLayout(blocks: LayoutItem[]) {
    const layout = new Map();
    if (!blocks || blocks.length === 0) return layout;

    // 1) Sắp theo giờ bắt đầu, rồi gom thành từng cụm việc chồng giờ liên tiếp nhau
    const sorted = blocks.slice().sort((a: LayoutItem, b: LayoutItem) => a.start_min - b.start_min || a.end_min - b.end_min);
    const groups: any[] = [];
    let group: any[] = [];
    let groupEnd = -Infinity;
    sorted.forEach((b: LayoutItem) => {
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
        const colEnds: any[] = []; // giờ kết thúc của việc cuối cùng đang chiếm mỗi cột
        g.forEach((b: LayoutItem) => {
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
        g.forEach((b: LayoutItem) => { layout.get(b.id).totalCols = totalCols; });
        // 3) Giãn khối sang các cột TRỐNG bên phải (không có việc nào chồng giờ ở đó) -> khối đỡ hẹp hơn mức cần thiết,
        //    giống Google Calendar: 1 việc dài nằm cạnh 2 việc ngắn sẽ chiếm phần cột còn thừa khi 2 việc kia đã hết.
        g.forEach((b: LayoutItem) => {
            const L = layout.get(b.id);
            let span = 1;
            for (let c = L.col + 1; c < totalCols; c++) {
                const blocked = g.some((o: any) => o !== b && layout.get(o.id).col === c && o.start_min < b.end_min && o.end_min > b.start_min);
                if (blocked) break;
                span++;
            }
            L.span = span;
        });
    });
    return layout;
}

// Giờ học/lịch thi cũng chiếm cột như một việc, để việc trùng giờ nằm cạnh bên thay vì đè lên.
function plannerLockedItems(colEl: HTMLElement) {
    return [...colEl.querySelectorAll<HTMLElement>('.planner-class')].map((el, i) =>
        ({ el, id: `__class${i}`, start_min: Number(el.dataset.start), end_min: Number(el.dataset.end) }));
}

function placeLockedItems(locked: ReturnType<typeof plannerLockedItems>, layout: Map<any, any>) {
    locked.forEach(({ el, id }) => {
        const L = layout.get(id);
        if (L) applyPlannerBlockColumn(el, L.col, L.totalCols, L.span);
    });
}

// Tính lại layout (không đổi dữ liệu) cho 1 ngày, có tính thêm 1 khối "đang kéo/đang vẽ nháp"
// (movingId có thể là id thật của khối đang kéo, hoặc id giả '__draft__' khi đang tạo khối mới).
// Áp dụng vị trí mới cho các khối CÒN LẠI (khác movingId) ngay trong hàm này; trả về {col,totalCols}
// dành riêng cho khối đang kéo/vẽ để nơi gọi tự đặt vị trí cho nó.
export function plannerReflowDayWithDraft(dateStr: string, colEl: HTMLElement, movingId: number | string, movingStart: number, movingEnd: number) {
    const others = (tkbState.plannerBlocksByDate[dateStr] || []).filter((b: PlannerBlock) => b.id !== movingId);
    const combined = others.map((b: PlannerBlock) => ({ id: b.id, start_min: b.start_min, end_min: b.end_min }));
    combined.push({ id: movingId, start_min: movingStart, end_min: movingEnd });
    const locked = plannerLockedItems(colEl);
    const layout = computePlannerDayLayout([...locked, ...combined]);
    placeLockedItems(locked, layout);
    others.forEach((b: PlannerBlock) => {
        const el = colEl.querySelector<HTMLElement>(`.planner-block[data-id="${b.id}"]`);
        if (!el) return;
        const L = layout.get(b.id) || { col: 0, totalCols: 1, span: 1 };
        positionPlannerBlockEl(el, b.start_min, b.end_min, L.col, L.totalCols, L.span);
    });
    return layout.get(movingId) || { col: 0, totalCols: 1, span: 1 };
}

// Vẽ lại layout (cột) cho toàn bộ khối của 1 ngày, dùng khi render tĩnh (không kéo-thả)
export function applyPlannerDayReflow(dateStr: string, colEl: HTMLElement) {
    const blocks = tkbState.plannerBlocksByDate[dateStr] || [];
    const locked = plannerLockedItems(colEl);
    const layout = computePlannerDayLayout([...locked, ...blocks]);
    placeLockedItems(locked, layout);
    blocks.forEach((b: PlannerBlock) => {
        const el = colEl.querySelector<HTMLElement>(`.planner-block[data-id="${b.id}"]`);
        if (!el) return;
        const L = layout.get(b.id) || { col: 0, totalCols: 1, span: 1 };
        positionPlannerBlockEl(el, b.start_min, b.end_min, L.col, L.totalCols, L.span);
    });
}

// Giờ học lấy thẳng từ TKB, chỉ để hiển thị (không lưu vào daily_plans nên không sửa/xoá/tick được).
function plannerClassRange(sub: Subject): [number, number] | null {
    const t = (sub.exact_time || '').match(/(\d{1,2}):(\d{2})\D+?(\d{1,2}):(\d{2})/);
    if (t) return [+t[1] * 60 + +t[2], +t[3] * 60 + +t[4]];
    const p = (sub.time_slot || '').match(/Tiết\s*(\d+)\s*-\s*(\d+)/i);
    if (!p) return null;
    const start = sguPeriodStartMin(+p[1]), end = sguPeriodEndMin(+p[2]);
    return start !== undefined && end !== undefined ? [start, end] : null;
}

// Khối khoá (TKB, lịch thi): pointer-events: none, không nằm trong plannerBlocksByDate nên không chỉnh được.
function addLockedBlock(col: HTMLElement, cls: string, start: number, end: number, title: string, info: string) {
    const el = document.createElement('div');
    el.className = cls;
    el.dataset.start = String(start);
    el.dataset.end = String(end);
    el.style.top = (start / 60) * PLANNER_HOUR_PX + 'px';
    el.style.height = ((end - start) / 60) * PLANNER_HOUR_PX + 'px';
    el.innerHTML = `<b>${escapeHtml(title)}</b><span>${escapeHtml(info)}</span>`;
    col.prepend(el); // nằm dưới các khối việc
}

const EXAM_BLOCK_MIN = 90; // lịch thi không có giờ kết thúc

function renderPlannerExams(col: HTMLElement, date: Date): number {
    let count = 0;
    ((window._examsCache || []) as Exam[]).forEach(exam => {
        const d = parseVNExamDate(exam.exam_date);
        const start = parseClockMinutes(exam.exam_time);
        if (!d || start === null || !plannerIsSameDate(d, date)) return;
        addLockedBlock(col, 'planner-class is-exam', start, Math.min(1440, start + EXAM_BLOCK_MIN), `Exam: ${exam.subject_name}`,
            `${plannerFmtHM(start)}${exam.room ? ' · ' + exam.room : ''}`);
        count++;
    });
    return count;
}

export function plannerExamMinutes(date: Date): number {
    return ((window._examsCache || []) as Exam[]).reduce((total, exam) => {
        const d = parseVNExamDate(exam.exam_date);
        const start = parseClockMinutes(exam.exam_time);
        return total + (d && start !== null && plannerIsSameDate(d, date) ? Math.min(EXAM_BLOCK_MIN, 1440 - start) : 0);
    }, 0);
}

// Đánh dấu cúp / lớp nghỉ của mọi môn. Tải 1 lần cho mỗi người dùng; force = true sau khi vừa sửa điểm danh.
let classMarks = new Map<string, ClassMark>();
let classMarksUser = '';
let classMarksLoad: Promise<void> = Promise.resolve();
export function loadClassMarks(force = false): Promise<void> {
    if (!currentUser || (!force && classMarksUser === currentUser.id)) return classMarksLoad;
    const userId = classMarksUser = currentUser.id;
    classMarksLoad = (async () => {
        const { data, error } = await offlineRead('absences-all', () =>
            sbClient.from('class_absences').select('subject_key, class_date, start_period, kind, periods').eq('user_id', userId));
        if (error) { classMarksUser = ''; return; } // lần vẽ sau thử lại
        classMarks = new Map((data as any[]).map(m => [`${m.subject_key}|${m.class_date}|${m.start_period}`, m]));
        if (tkbState.plannerWeekStart) renderPlannerBlocks();
    })();
    return classMarksLoad;
}

// Buổi học này bị cúp / nghỉ bao nhiêu: missedMin = số phút không có mặt
function plannerClassAbsence(s: Subject, date: Date, minutes: number) {
    const m = (s.time_slot || '').match(/Tiết\s*(\d+)\s*-\s*(\d+)/i);
    if (!m) return { off: false, missed: 0, missedMin: 0 };
    const first = Math.min(+m[1], +m[2]), periods = Math.abs(+m[2] - +m[1]) + 1;
    const absence = classAbsence(periods, classMarks.get(`${baseSubjectKey(s.name)}|${fmtLocalDate(date)}|${first}`));
    return { ...absence, missedMin: Math.round(minutes * absence.missed / periods) };
}

// skipped = true: trả về số phút đã cúp (không gồm lớp nghỉ) thay vì số phút trên lớp
export function plannerClassMinutes(date: Date, skipped = false): number {
    const days = calendarDayDiff(date, tkbState.semesterStartDate);
    if (days < 0) return 0;
    const day = (date.getDay() + 6) % 7 + 2;
    return (tkbState.allLoadedSubjects || []).reduce((total: number, s: Subject) => {
        const range = Number(s.day) === day && isSubjectActiveInWeek(s, Math.floor(days / 7)) ? plannerClassRange(s) : null;
        if (!range || range[1] <= range[0]) return total;
        const minutes = range[1] - range[0];
        const absence = plannerClassAbsence(s, date, minutes);
        return total + (skipped ? (absence.off ? 0 : absence.missedMin) : minutes - absence.missedMin);
    }, 0);
}

function renderPlannerClasses(col: HTMLElement, date: Date): number {
    col.querySelectorAll('.planner-class').forEach(el => el.remove());
    let count = renderPlannerExams(col, date); // vẽ trước để nằm trên giờ học nếu trùng giờ
    const days = calendarDayDiff(date, tkbState.semesterStartDate);
    if (days < 0) return count;
    const day = (date.getDay() + 6) % 7 + 2; // TKB: 2 = Thứ Hai ... 8 = Chủ Nhật
    (tkbState.allLoadedSubjects || []).forEach((s: Subject) => {
        if (Number(s.day) !== day || !isSubjectActiveInWeek(s, Math.floor(days / 7))) return;
        const range = plannerClassRange(s);
        if (!range || range[1] <= range[0]) return;
        const { off, missed, missedMin } = plannerClassAbsence(s, date, range[1] - range[0]);
        const all = missedMin >= range[1] - range[0];
        if (all && !off) return; // cúp cả buổi: tuần đó không hiện trên planner, việc trùng giờ được dùng hết cột
        addLockedBlock(col, 'planner-class', range[0], range[1], s.name,
            `${plannerFmtHM(range[0])} - ${plannerFmtHM(range[1])}${s.room ? ' · ' + s.room : ''}`);
        if (missed) {
            const el = col.firstElementChild!; // khối vừa thêm (col.prepend)
            if (all) el.classList.add('is-missed');
            el.querySelector('b')!.insertAdjacentHTML('afterend', `<em>${off ? 'Class cancelled' : `Skipped ${missed} period${missed > 1 ? 's' : ''}`}</em>`);
        }
        count++;
    });
    return count;
}

// loading = true: đang chờ dữ liệu tuần mới -> chưa hiện gợi ý "chưa có việc" (tránh nháy sai).
export function renderPlannerBlocks(loading?: boolean) {
    loadClassMarks();
    if (!loading && typeof plannerPrefetchSeriesInfo === 'function') plannerPrefetchSeriesInfo();
    let totalBlocks = 0;
    for (let i = 0; i < 7; i++) {
        const col = document.getElementById(`planner-col-${i}`);
        if (!col) continue;
        col.querySelectorAll('.planner-block').forEach(el => el.remove());
        const dateStr = col.dataset.date!;
        const blocks = tkbState.plannerBlocksByDate[dateStr!] || [];
        totalBlocks += blocks.length + renderPlannerClasses(col, plannerWeekDates()[i]);
        blocks.forEach((b: PlannerBlock) => col.appendChild(buildPlannerBlockEl(b, dateStr)));
        applyPlannerDayReflow(dateStr, col);
    }
    const emptyHint = document.getElementById('planner-empty-hint');
    if (emptyHint) emptyHint.classList.toggle('is-hidden', !!loading || totalBlocks > 0);
    renderPlannerNowLine();
}

function buildPlannerBlockEl(b: PlannerBlock, dateStr: string) {
    const el = document.createElement('div');
    const durationMin = b.end_min - b.start_min;
    el.className = 'planner-block' + (durationMin <= 40 ? ' is-compact' : '') + (b.is_done ? ' is-done' : '') + (b.id === plannerArmedId ? ' is-armed' : '');
    el.dataset.id = String(b.id);
    el.dataset.date = dateStr;
    positionPlannerBlockEl(el, b.start_min, b.end_min);
    el.style.setProperty('--block-color', b.color);
    el.innerHTML = `
        <div class="planner-block-handle top" data-handle="top"></div>
        <button type="button" class="planner-block-check${b.is_done ? ' checked' : ''}" title="${b.is_done ? 'Mark as not done' : 'Mark as done'}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
        </button>
        <div class="planner-block-body">
            <span class="planner-block-time">${plannerFmtHM(b.start_min)} - ${plannerFmtHM(b.end_min)}</span>
            <span class="planner-block-title"><span class="priority-dot" style="background:${getPriorityInfo(b.priority).color}" title="${getPriorityInfo(b.priority).label}"></span>${escapeHtml(b.title) || 'Untitled task'}${b.series_id ? '<span class="planner-block-repeat" title="Repeating task">↻</span>' : ''}</span>
        </div>
        <div class="planner-block-handle bottom" data-handle="bottom"></div>
    `;
    (el.querySelector('.planner-block-body') as HTMLElement).addEventListener('pointerdown', (e) => onPlannerBlockPointerDown(e, b.id, dateStr, 'move'));
    el.querySelectorAll<HTMLElement>('.planner-block-handle').forEach(h => {
        h.addEventListener('pointerdown', (e) => onPlannerBlockPointerDown(e, b.id, dateStr, (h as HTMLElement).dataset.handle === 'top' ? 'resize-top' : 'resize-bottom'));
    });
    // Nút tick "đã xong": chặn pointerdown nổi bọt lên .planner-block-body (nếu không chặn, bấm vào
    // nút sẽ bị hiểu nhầm thành bắt đầu KÉO/DI CHUYỂN khối, vì body có listener pointerdown riêng).
    const checkBtn = (el.querySelector('.planner-block-check') as Element);
    checkBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    checkBtn.addEventListener('click', (e) => { e.stopPropagation(); togglePlannerBlockDone(b.id, dateStr, checkBtn); });
    return el;
}

// Bật/tắt trạng thái "đã xong" cho 1 việc trong Kế Hoạch Ngày — cập nhật UI ngay (lạc quan),
// lưu lên Supabase cột "is_done" của bảng daily_plans; nếu lưu lỗi thì tự khôi phục lại UI cũ.
// LƯU Ý: bảng "daily_plans" cần có sẵn cột "is_done" (boolean, mặc định false) — nếu bảng gốc
// chưa có cột này, cần thêm trong Supabase (SQL: alter table daily_plans add column is_done
// boolean not null default false;) trước khi tính năng này hoạt động được.
async function togglePlannerBlockDone(blockId: number | string, dateStr: string, checkBtn: any) {
    const block = (tkbState.plannerBlocksByDate[dateStr] || []).find((b: PlannerBlock) => b.id === blockId);
    if (!block) return;
    const nextDone = !block.is_done;
    block.is_done = nextDone;
    const blockEl = checkBtn.closest('.planner-block');
    blockEl.classList.toggle('is-done', nextDone);
    checkBtn.classList.toggle('checked', nextDone);
    checkBtn.title = nextDone ? 'Mark as not done' : 'Mark as done';

    const { error } = await plannerPlanUpdate(blockId, { is_done: nextDone });
    if (error) {
        console.error('[Planner] Failed to save done state:', error.message);
        block.is_done = !nextDone;
        blockEl.classList.toggle('is-done', block.is_done);
        checkBtn.classList.toggle('checked', block.is_done);
        checkBtn.title = block.is_done ? 'Mark as not done' : 'Mark as done';
    }
}

export function positionPlannerBlockEl(el: HTMLElement, startMin: number, endMin: number, col = 0, totalCols = 1, span = 1) {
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
function applyPlannerBlockColumn(el: HTMLElement, col: number, totalCols: number, span = 1) {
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
