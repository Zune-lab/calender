// ===== Thống kê: tuần này / tuần trước (dữ liệu gốc), 30 ngày / học kỳ (bảng tổng) =====
import { escapeHtml, getPriorityInfo, fmtLocalDate } from '../../core/shared';
import { tkbState } from './calendar-0-state';
import { currentUser, sbClient } from './calendar-1-core';
import { plannerGetMonday } from './calendar-4-planner-notify';
import { plannerFetchWeek, plannerDatesOf } from './calendar-5-planner-ui';
import { plannerClassMinutes, plannerExamMinutes } from './calendar-5-planner-blocks';

const hours = (min: number) => `${Math.round(min / 6) / 10}h`;
let seq = 0;

// Tên màu lưu trên máy này
const NAMES_KEY = 'plannerColorNames';
function colorNames(): Record<string, string> {
    try { return JSON.parse(localStorage.getItem(NAMES_KEY) || '{}'); } catch { return {}; }
}
const colorRows = (rows: [string, number][], total: number) => rows.map(([color, min]) =>
    bar(`<input data-color="${escapeHtml(color)}" value="${escapeHtml(colorNames()[color] || '')}" placeholder="Name">`, min, total, hours(min), color)).join('');

// 30 ngày / cả học kỳ: đọc bảng tổng theo ngày (supabase/planner_daily_stats.sql), tính đến hôm qua
const cache = new Map<string, string>();
const skeleton = (labels: string[]) => `<div class="pst-tiles">${labels.map(l => tile('–', l)).join('')}</div><p class="pst-note">Loading...</p>`;

async function renderLong(box: HTMLElement, from: Date) {
    const mine = ++seq;
    const key = `${currentUser.id}:from:${fmtLocalDate(from)}`;
    box.innerHTML = cache.get(key) ?? skeleton(['planned', 'done', 'tasks']);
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
    const add = (k: string) => rows.reduce((t, r) => t + r[k], 0);
    const colors = new Map<string, number>();
    rows.forEach(r => colors.set(r.color, (colors.get(r.color) || 0) + r.planned_min));
    box.innerHTML = '<div class="pst-tiles">' +
        tile(hours(add('planned_min')), 'planned') + tile(hours(add('done_min')), 'done') +
        tile(`${add('done_tasks')}/${add('tasks')}`, 'tasks') + '</div>' +
        '<p class="pst-note">Up to yesterday.</p><h4>By color</h4>' + colorRows([...colors].sort((a, b) => b[1] - a[1]), add('planned_min'));
    cache.set(key, box.innerHTML);
}

function bar(label: string, value: number, max: number, text: string, color = 'var(--accent-color, #3b82f6)') {
    return `<div class="pst-row"><span class="pst-label">${label}</span>` +
        `<span class="pst-track"><span class="pst-fill" style="width:${max ? value / max * 100 : 0}%;background:${escapeHtml(color)}"></span></span>` +
        `<span class="pst-value">${text}</span></div>`;
}

const tile = (value: string, label: string) => `<div class="pst-tile"><b>${value}</b><span>${label}</span></div>`;

async function renderStats(box: HTMLElement, offset: number) {
    const mine = ++seq;
    const monday = plannerGetMonday(new Date());
    monday.setDate(monday.getDate() + offset * 7);
    const key = `${currentUser.id}:week:${fmtLocalDate(monday)}`;
    // Hiện khung (hoặc số liệu lần xem trước) ngay, tải mới phía sau
    box.innerHTML = cache.get(key) ?? skeleton(['planned', 'done', 'tasks', 'completed', 'in class', 'in exams']);
    const end = new Date(monday);
    end.setDate(end.getDate() + 6);
    const [res, due] = await Promise.all([
        plannerFetchWeek(monday),
        sbClient.from('subject_details').select('status').eq('user_id', currentUser.id).neq('status', 'deleted')
            .gte('due_date', fmtLocalDate(monday)).lte('due_date', fmtLocalDate(end))
    ]);
    if (mine !== seq) return;
    if (res.error) { box.textContent = 'Could not load the statistics. Check your connection.'; return; }

    const dates = plannerDatesOf(monday);
    const days = dates.map((d: Date) => (res.blocks[fmtLocalDate(d)] || []) as PlannerBlock[]);
    const all = days.flat();
    const sum = (list: PlannerBlock[]) => list.reduce((t, b) => t + b.end_min - b.start_min, 0);
    const done = all.filter(b => b.is_done);
    const classes = dates.map((d: Date) => plannerClassMinutes(d));
    const classTotal = classes.reduce((a: number, b: number) => a + b, 0);
    const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const exams: number = dates.reduce((t: number, d: Date) => t + plannerExamMinutes(d), 0);
    const dueDone = due.error ? 0 : due.data.filter((x: any) => x.status === 'done').length;
    const dueText = due.error ? '<span>not available</span>'
        : `<b>${dueDone}</b> <span>done</span>, <b>${due.data.length - dueDone}</b> <span>left</span>`;
    const dayMax = Math.max(0, ...days.map(sum), ...classes);
    const group = (key: (b: PlannerBlock) => string) => {
        const m = new Map<string, number>();
        all.forEach(b => m.set(key(b), (m.get(key(b)) || 0) + b.end_min - b.start_min));
        return [...m].sort((a, b) => b[1] - a[1]);
    };

    box.innerHTML =
        '<div class="pst-tiles">' +
        tile(hours(sum(all)), 'planned') + tile(hours(sum(done)), 'done') +
        tile(`${done.length}/${all.length}`, 'tasks') + tile(`${all.length ? Math.round(done.length / all.length * 100) : 0}%`, 'completed') +
        tile(hours(classTotal), 'in class') + tile(hours(exams), 'in exams') + '</div>' +
        `<p class="pst-note"><span>Subject deadlines</span>: ${dueText}</p>` +
        '<h4>My tasks per day (done / planned)</h4>' +
        days.map((list, i) => bar(names[i], sum(list), dayMax, `${hours(sum(list.filter(b => b.is_done)))} / ${hours(sum(list))}`)).join('') +
        '<h4>Class hours per day</h4>' +
        classes.map((min: number, i: number) => bar(names[i], min, dayMax, hours(min), '#888')).join('') +
        '<h4>By color</h4>' +
        colorRows(group(b => b.color), sum(all)) +
        '<h4>By priority</h4>' +
        group(b => getPriorityInfo(b.priority).label).map(([label, min]) => bar(escapeHtml(label), min, sum(all), hours(min))).join('');
    cache.set(key, box.innerHTML);
}

export function openPlannerStats() {
    const dlg = document.createElement('dialog');
    dlg.className = 'pst';
    dlg.setAttribute('aria-label', 'Statistics');
    dlg.innerHTML = '<form method="dialog" class="pst-head"><h3>Statistics</h3><button class="glass-btn circle small" aria-label="Close">×</button></form>' +
        '<div class="pst-tabs"><button type="button" data-w="0" aria-pressed="true">This week</button><button type="button" data-w="-1">Last week</button><button type="button" data-d="30">30 days</button><button type="button" data-d="sem">Semester</button></div><div class="pst-body"></div>';
    const box = dlg.lastElementChild as HTMLElement;
    dlg.querySelectorAll<HTMLElement>('[data-w]').forEach(b => b.addEventListener('click', () => renderStats(box, Number(b.dataset.w))));
    dlg.querySelectorAll<HTMLElement>('[data-d]').forEach(b => b.addEventListener('click', () => {
        const from = new Date();
        from.setDate(from.getDate() - 30);
        renderLong(box, b.dataset.d === 'sem' ? tkbState.semesterStartDate : from);
    }));
    const tabs = dlg.querySelectorAll<HTMLElement>('.pst-tabs button');
    tabs.forEach(b => b.addEventListener('click', () => tabs.forEach(o => o.setAttribute('aria-pressed', String(o === b)))));
    box.addEventListener('change', e => {
        const input = e.target as HTMLInputElement;
        if (!input.dataset.color) return;
        try { localStorage.setItem(NAMES_KEY, JSON.stringify({ ...colorNames(), [input.dataset.color]: input.value.trim() })); } catch { /* bộ nhớ bị chặn */ }
    });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg);
    dlg.showModal();
    renderStats(box, 0);
}
