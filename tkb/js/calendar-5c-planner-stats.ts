// ===== Thống kê: tuần này / tuần trước (dữ liệu gốc), 30 ngày / học kỳ (bảng tổng) =====
import { escapeHtml, getPriorityInfo, fmtLocalDate } from '../../core/shared';
import { tkbState } from './calendar-0-state';
import { currentUser, sbClient } from './calendar-1-core';
import { plannerGetMonday } from './calendar-4-planner-notify';
import { plannerFetchWeek, plannerDatesOf, plannerWeekKey, plannerRememberWeek, _plannerWeekCache } from './calendar-5-planner-ui';
import { plannerClassMinutes, plannerExamMinutes, loadClassMarks } from './calendar-5-planner-blocks';

const hours = (min: number) => `${Math.round(min / 6) / 10}h`;
let seq = 0;

// Tên màu lưu trên máy này
const NAMES_KEY = 'plannerColorNames';
function colorNames(): Record<string, string> {
    try { return JSON.parse(localStorage.getItem(NAMES_KEY) || '{}'); } catch { return {}; }
}
const colorRows = (rows: [string, number][], total: number) => rows.map(([color, min]) =>
    bar(`<input data-color="${escapeHtml(color)}" value="${escapeHtml(colorNames()[color] || '')}" placeholder="Name">`, min, total, hours(min), color)).join('');

function bar(label: string, value: number, max: number, text: string, color = 'var(--accent-color, #3b82f6)') {
    return `<div class="pst-row"><span class="pst-label">${label}</span>` +
        `<span class="pst-track"><span class="pst-fill" style="width:${max ? value / max * 100 : 0}%;background:${escapeHtml(color)}"></span></span>` +
        `<span class="pst-value">${text}</span></div>`;
}

// Ô số liệu: số + nhãn; extra là dòng phụ nhỏ (vd giờ đã cúp)
const tile = (value: string, label: string, extra = '') =>
    `<div class="pst-tile"><b>${value}</b><span>${label}</span>${extra}</div>`;

// Thẻ chính: vòng tiến độ + đã xong bao nhiêu việc
function hero(done: string, total: string, doneMin: string, plannedMin: string, pct: number, previous = '') {
    return '<section class="pst-card pst-hero">' +
        `<div class="pst-ring" style="--p:${pct}"><strong>${pct}%</strong></div>` +
        `<div><b>${done}<small>/${total}</small></b> <span>tasks done</span>` +
        `<p class="pst-note"><span>Hours done</span>: <b>${doneMin} / ${plannedMin}</b></p>${previous}</div></section>`;
}

const section = (title: string, body: string, open = false) =>
    body ? `<details class="pst-card"${open ? ' open' : ''}><summary>${title}</summary>${body}</details>` : '';

interface DayItem { title: string; color: string; min: number; left: number }

// Từng việc trong 1 ngày: trùng tên + màu thì cộng lại, dài nhất lên đầu
function dayItems(blocks: PlannerBlock[]) {
    const m = new Map<string, DayItem>();
    for (const b of blocks) {
        const title = b.title || 'Untitled task';
        const key = `${b.color}|${title}`;
        const it = m.get(key) || { title, color: b.color, min: 0, left: 0 };
        it.min += b.end_min - b.start_min;
        if (!b.is_done) it.left++;
        m.set(key, it);
    }
    return [...m.values()].sort((a, b) => b.min - a.min);
}

// Thanh nền dài theo số giờ so với việc dài nhất trong ngày
const itemList = (items: DayItem[] = []) => items.length ? '<span class="pst-items">' + items.map(it =>
    `<span class="pst-item${it.left ? '' : ' is-done'}" style="--c:${escapeHtml(it.color)};--w:${it.min / items[0].min * 100}%">` +
    `<span>${escapeHtml(it.title)}</span><b>${hours(it.min)}</b></span>`).join('') + '</span>' : '';

interface Column { tick: string; name: string; a: number; b: number; now?: boolean; items?: DayItem[] }

// Biểu đồ cột xếp chồng. Chạm / rê vào một cột thì dòng dưới biểu đồ hiện đúng số của cột đó.
function chart(cols: Column[], nameA: string, nameB: string) {
    const max = Math.max(60, ...cols.map(c => c.a + c.b));
    const found = cols.findIndex(c => c.now);
    const pick = found >= 0 ? found : cols.reduce((best, c, i) => c.a + c.b > cols[best].a + cols[best].b ? i : best, 0);
    const seg = (min: number, kind: string, color = '') => min ? `<i class="${kind}" style="height:${min / max * 100}%${color && `;background:${escapeHtml(color)}`}"></i>` : '';
    // Có danh sách việc thì phần việc của mình chia khúc theo màu từng việc (việc dài nhất nằm dưới cùng)
    const own = (c: Column) => c.items ? [...c.items].reverse().map(it => seg(it.min, 'a', it.color)).join('') : seg(c.a, 'a');
    return '<section class="pst-card">' +
        `<div class="pst-legend"><span class="a${cols[0]?.items ? ' mix' : ''}">${nameA}</span><span class="b">${nameB}</span><em>${hours(max)}</em></div>` +
        `<div class="pst-chart${cols.length > 10 ? ' dense' : ''}">` + cols.map((c, i) =>
            `<button type="button" class="pst-col${c.now ? ' now' : ''}" data-i="${i}" aria-pressed="${i === pick}" aria-label="${c.name}: ${hours(c.a)} + ${hours(c.b)}">` +
            (cols.length > 10 ? '' : `<span class="pst-total">${c.a + c.b ? hours(c.a + c.b) : ''}</span>`) +
            `<span class="pst-stack">${seg(c.b, 'b')}${own(c)}</span><span class="pst-tick">${c.tick}</span></button>`).join('') + '</div>' +
        cols.map((c, i) => `<p class="pst-detail" data-i="${i}"${i === pick ? '' : ' hidden'}><strong>${c.name}</strong>` +
            `<span class="a"><span>${nameA}</span> <b>${hours(c.a)}</b></span><span class="b"><span>${nameB}</span> <b>${hours(c.b)}</b></span>${itemList(c.items)}</p>`).join('') +
        '</section>';
}

function pickColumn(target: EventTarget | null) {
    const col = (target as Element).closest?.<HTMLElement>('.pst-col');
    if (!col || col.getAttribute('aria-pressed') === 'true') return;
    const card = col.closest('.pst-card')!;
    card.querySelectorAll<HTMLElement>('.pst-col').forEach(c => c.setAttribute('aria-pressed', String(c === col)));
    card.querySelectorAll<HTMLElement>('.pst-detail').forEach(d => { d.hidden = d.dataset.i !== col.dataset.i; });
}

function weekChart(dates: Date[], days: PlannerBlock[][], tasks: number[], classes: number[]) {
    const ticks = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']; // tên ngắn cho cột hẹp (T2..CN)
    const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const today = fmtLocalDate(new Date());
    return chart(dates.map((d, i) => ({ tick: ticks[i], name: names[i], a: tasks[i], b: classes[i], now: fmtLocalDate(d) === today, items: dayItems(days[i]) })), 'My tasks', 'Class');
}

// Kỳ dài: mỗi cột 1 tuần (đã xong / chưa xong), tuần không có việc vẫn giữ chỗ
function trendChart(rows: any[], from: Date) {
    const short = (d: Date) => `${d.getDate()}/${d.getMonth() + 1}`;
    const weeks: { monday: Date; done: number; left: number }[] = [];
    const now = plannerGetMonday(new Date());
    for (const m = plannerGetMonday(from); m <= now; m.setDate(m.getDate() + 7)) weeks.push({ monday: new Date(m), done: 0, left: 0 });
    const byKey = new Map(weeks.map(w => [fmtLocalDate(w.monday), w]));
    rows.forEach(r => {
        const [y, mo, d] = String(r.day).split('-').map(Number);
        const w = byKey.get(fmtLocalDate(plannerGetMonday(new Date(y, mo - 1, d))));
        if (w) { w.done += r.done_min; w.left += r.planned_min - r.done_min; }
    });
    const step = Math.ceil(weeks.length / 6);
    return chart(weeks.map((w, i) => {
        const end = new Date(w.monday);
        end.setDate(end.getDate() + 6);
        return { tick: i % step ? '' : short(w.monday), name: `${short(w.monday)} – ${short(end)}`, a: w.done, b: w.left };
    }), 'Done', 'Not done');
}

const skeleton = '<div class="pst-skel"></div><div class="pst-skel tall"></div>';

// Nội dung mới hiện dần + trượt nhẹ theo hướng bấm (dir = 0: chỉ hiện dần)
function enter(box: HTMLElement, dir: number) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    box.animate([{ opacity: 0, transform: `translateX(${dir * 12}px)` }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' });
}

// 30 ngày / cả học kỳ: đọc bảng tổng theo ngày (supabase/planner_daily_stats.sql), tính đến hôm qua
// Bảng tổng chỉ cập nhật mỗi đêm nên tải 1 lần là đủ cho cả phiên
const longCache = new Map<string, any[]>();

function longHtml(rows: any[], from: Date) {
    const add = (k: string) => rows.reduce((t, r) => t + r[k], 0);
    const colors = new Map<string, number>();
    rows.forEach(r => colors.set(r.color, (colors.get(r.color) || 0) + r.planned_min));
    const total = add('tasks'), done = add('done_tasks'), planned = add('planned_min');
    return (total
        ? hero(`${done}`, `${total}`, hours(add('done_min')), hours(planned), Math.round(done / total * 100)) +
            trendChart(rows, from) +
            section('By color', colorRows([...colors].sort((a, b) => b[1] - a[1]), planned))
        : '<p class="pst-empty">No tasks in this period.</p>') +
        '<p class="pst-note center">Up to yesterday.</p>';
}

async function renderLong(box: HTMLElement, from: Date) {
    const mine = ++seq;
    const key = `${currentUser.id}:${fmtLocalDate(from)}`;
    const known = longCache.get(key);
    if (known) { box.innerHTML = longHtml(known, from); return; }
    box.innerHTML = skeleton;
    const rows: any[] = [];
    for (let i = 0; ; i += 1000) {
        const { data, error } = await sbClient.from('planner_daily_stats').select('*')
            .eq('user_id', currentUser.id).gte('day', fmtLocalDate(from))
            .order('day').order('color').range(i, i + 999);
        if (mine !== seq) return;
        if (error) { box.textContent = 'Could not load. Check your connection and run supabase/planner_daily_stats.sql once.'; return; }
        rows.push(...data);
        if (data.length < 1000) break;
    }
    longCache.set(key, rows);
    box.innerHTML = longHtml(rows, from);
    enter(box, 0);
}

// Vẽ 1 tuần từ dữ liệu đã có. dueItems = null: hạn nộp chưa tải xong / tải lỗi.
function weekHtml(monday: Date, blocks: Record<string, PlannerBlock[]>, dueItems: any[] | null, previous?: Record<string, PlannerBlock[]>) {
    const dates = plannerDatesOf(monday);
    const days = dates.map((d: Date) => blocks[fmtLocalDate(d)] || []);
    const all = days.flat();
    const sum = (list: PlannerBlock[]) => list.reduce((t, b) => t + b.end_min - b.start_min, 0);
    const done = all.filter(b => b.is_done);
    const classes = dates.map((d: Date) => plannerClassMinutes(d));
    const skipped: number = dates.reduce((t: number, d: Date) => t + plannerClassMinutes(d, true), 0);
    const exams: number = dates.reduce((t: number, d: Date) => t + plannerExamMinutes(d), 0);
    const group = (key: (b: PlannerBlock) => string) => {
        const m = new Map<string, number>();
        all.forEach(b => m.set(key(b), (m.get(key(b)) || 0) + b.end_min - b.start_min));
        return [...m].sort((a, b) => b[1] - a[1]);
    };
    const left = dueItems ? `${dueItems.filter(x => x.status !== 'done').length}` : '–';

    // Mốc so sánh: tuần trước
    const before = Object.values(previous || {}).flat();
    const beforeText = before.length ? `<p class="pst-note"><span>Last week</span>: <b>${before.filter(b => b.is_done).length}/${before.length}</b></p>` : '';

    return hero(`${done.length}`, `${all.length}`, hours(sum(done)), hours(sum(all)), all.length ? Math.round(done.length / all.length * 100) : 0, beforeText) +
        '<div class="pst-tiles">' +
        tile(hours(classes.reduce((a: number, b: number) => a + b, 0)), 'in class',
            skipped ? `<small><span>Skipped</span> ${hours(skipped)}</small>` : '') +
        tile(hours(exams), 'in exams') +
        tile(left, 'deadlines left') + '</div>' +
        weekChart(dates, days, days.map(sum), classes) +
        section('By color', colorRows(group(b => b.color), sum(all))) +
        section('By priority', group(b => getPriorityInfo(b.priority).label).map(([label, min]) => bar(escapeHtml(label), min, sum(all), hours(min))).join(''));
}

// Hạn nộp đã tải lần trước, theo tuần
const dueCache = new Map<string, any[]>();

async function renderStats(box: HTMLElement, offset: number) {
    const mine = ++seq;
    const monday = plannerGetMonday(new Date());
    monday.setDate(monday.getDate() + offset * 7);
    const weekKey = plannerWeekKey(monday);
    const key = `${currentUser.id}:${weekKey}`;
    const prevMonday = new Date(monday);
    prevMonday.setDate(prevMonday.getDate() - 7);
    const prevKey = plannerWeekKey(prevMonday);
    const prevKnown = () => offset === 0 ? _plannerWeekCache.get(prevKey)?.blocks : undefined;
    // Có sẵn trong bộ nhớ (tuần đang vẽ trên lưới, hoặc tuần đã tải trước) thì hiện ngay, tải mới phía sau
    const known = tkbState._plannerRenderedKey === weekKey ? tkbState.plannerBlocksByDate : _plannerWeekCache.get(weekKey)?.blocks;
    let shown = known ? weekHtml(monday, known, dueCache.get(key) ?? null, prevKnown()) : skeleton;
    box.innerHTML = shown;
    const end = new Date(monday);
    end.setDate(end.getDate() + 6);
    const [res, due] = await Promise.all([
        plannerFetchWeek(monday),
        sbClient.from('subject_details').select('status').eq('user_id', currentUser.id).neq('status', 'deleted')
            .gte('due_date', fmtLocalDate(monday)).lte('due_date', fmtLocalDate(end)),
        loadClassMarks()
    ]);
    if (mine !== seq) return;
    if (res.error) {
        if (!known) box.textContent = 'Could not load the statistics. Check your connection.';
        return;
    }
    if (!due.error) dueCache.set(key, due.data);
    if (!res.dueErr) plannerRememberWeek(weekKey, res.blocks, res.allDay);
    const draw = () => {
        const next = weekHtml(monday, res.blocks, due.error ? null : due.data, prevKnown());
        if (next === shown) return;
        // Vẽ lại thì giữ nguyên mục đang mở và cột đang chọn
        const opened = [...box.querySelectorAll('details')].map(d => d.open);
        const picked = box.querySelector('.pst-col[aria-pressed="true"]')?.getAttribute('data-i');
        const wasLoading = shown === skeleton;
        box.innerHTML = shown = next;
        if (wasLoading) enter(box, 0);
        box.querySelectorAll('details').forEach((d, i) => { d.open = !!opened[i]; });
        if (picked) pickColumn(box.querySelector(`.pst-col[data-i="${picked}"]`));
    };
    draw();
    // Chưa có tuần trước trong bộ nhớ thì tải sau, không bắt bảng phải đợi
    if (offset !== 0 || prevKnown()) return;
    const prev = await plannerFetchWeek(prevMonday);
    if (mine !== seq || prev.error || prev.dueErr) return;
    plannerRememberWeek(prevKey, prev.blocks, prev.allDay);
    draw();
}

// Khung hộp thoại dùng chung (Thống kê, Việc chưa xong): đầu có nút ×, bấm ra ngoài thì đóng
export function plannerDialog(title: string, inner: string, extraClass = '') {
    const dlg = document.createElement('dialog');
    dlg.className = `pst ${extraClass}`.trim();
    dlg.setAttribute('aria-label', title);
    dlg.innerHTML = `<form method="dialog" class="pst-head"><h3>${title}</h3><button class="glass-btn circle" aria-label="Close"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button></form>` + inner;
    // Bấm ra vùng tối bên ngoài thì đóng (nhấn và thả đều ở ngoài, để kéo chọn chữ không làm đóng nhầm)
    const outside = (e: MouseEvent) => {
        const r = dlg.getBoundingClientRect();
        return e.target === dlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    };
    let pressedOutside = false;
    dlg.addEventListener('pointerdown', e => { pressedOutside = outside(e); });
    dlg.addEventListener('click', e => { if (pressedOutside && outside(e)) dlg.close(); });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg);
    dlg.showModal();
    return { dlg, box: dlg.lastElementChild as HTMLElement };
}

export function openPlannerStats() {
    const { dlg, box } = plannerDialog('Statistics',
        '<div class="pst-tabs"><button type="button" data-w="0" aria-pressed="true">This week</button><button type="button" data-w="-1">Last week</button><button type="button" data-d="30">30 days</button><button type="button" data-d="sem">Semester</button></div><div class="pst-body first"></div>');
    const tabs = [...dlg.querySelectorAll<HTMLElement>('.pst-tabs button')];
    let current = 0;
    tabs.forEach((tab, i) => tab.addEventListener('click', () => {
        if (i === current) return;
        // "Tuần trước" nằm bên phải "Tuần này" nên trượt theo vị trí tab
        const dir = i > current ? 1 : -1;
        current = i;
        box.classList.remove('first');
        tabs.forEach(o => o.setAttribute('aria-pressed', String(o === tab)));
        if (tab.dataset.w) renderStats(box, Number(tab.dataset.w));
        else {
            const from = new Date();
            from.setDate(from.getDate() - 30);
            renderLong(box, tab.dataset.d === 'sem' ? tkbState.semesterStartDate : from);
        }
        box.scrollTop = 0;
        enter(box, dir);
    }));
    box.addEventListener('click', e => pickColumn(e.target));
    box.addEventListener('pointerover', e => { if (e.pointerType === 'mouse') pickColumn(e.target); });
    box.addEventListener('change', e => {
        const input = e.target as HTMLInputElement;
        if (!input.dataset.color) return;
        try { localStorage.setItem(NAMES_KEY, JSON.stringify({ ...colorNames(), [input.dataset.color]: input.value.trim() })); } catch { /* bộ nhớ bị chặn */ }
    });
    renderStats(box, 0);
}
