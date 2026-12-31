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
    bar(`<input data-color="${escapeHtml(color)}" value="${escapeHtml(colorNames()[color] || '')}" placeholder="Name" style="width:100%">`, min, total, hours(min), color)).join('');

// 30 ngày / cả học kỳ: đọc bảng tổng theo ngày (supabase/planner_daily_stats.sql), tính đến hôm qua
async function renderLong(box: HTMLElement, from: Date) {
    const mine = ++seq;
    box.textContent = 'Loading...';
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
    box.innerHTML = `<p><b>${hours(add('planned_min'))}</b> planned · <b>${hours(add('done_min'))}</b> done · <b>${add('done_tasks')}/${add('tasks')}</b> tasks</p>` +
        '<p>Up to yesterday.</p><h4>By color</h4>' + colorRows([...colors].sort((a, b) => b[1] - a[1]), add('planned_min'));
}

function bar(label: string, value: number, max: number, text: string, color = 'var(--accent-color, #3b82f6)') {
    return `<div style="display:flex;align-items:center;gap:8px;margin:4px 0"><span style="width:70px">${label}</span>` +
        `<span style="flex:1;height:10px;border-radius:5px;background:rgba(128,128,128,.2)"><span style="display:block;height:100%;border-radius:5px;width:${max ? value / max * 100 : 0}%;background:${escapeHtml(color)}"></span></span>` +
        `<span style="width:80px;text-align:right">${text}</span></div>`;
}

async function renderStats(box: HTMLElement, offset: number) {
    const mine = ++seq;
    const monday = plannerGetMonday(new Date());
    monday.setDate(monday.getDate() + offset * 7);
    box.textContent = 'Loading...';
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
    const dueText = due.error ? 'not available' : `${due.data.filter((x: any) => x.status === 'done').length} done, ${due.data.filter((x: any) => x.status !== 'done').length} left`;
    const dayMax = Math.max(0, ...days.map(sum), ...classes);
    const group = (key: (b: PlannerBlock) => string) => {
        const m = new Map<string, number>();
        all.forEach(b => m.set(key(b), (m.get(key(b)) || 0) + b.end_min - b.start_min));
        return [...m].sort((a, b) => b[1] - a[1]);
    };

    box.innerHTML =
        `<p><b>${hours(sum(all))}</b> planned · <b>${hours(sum(done))}</b> done · <b>${done.length}/${all.length}</b> tasks (${all.length ? Math.round(done.length / all.length * 100) : 0}%) · <b>${hours(classTotal)}</b> in class · <b>${hours(exams)}</b> in exams</p>` +
        `<p>Subject deadlines: ${dueText}</p>` +
        '<h4>My tasks per day (done / planned)</h4>' +
        days.map((list, i) => bar(names[i], sum(list), dayMax, `${hours(sum(list.filter(b => b.is_done)))} / ${hours(sum(list))}`)).join('') +
        '<h4>Class hours per day</h4>' +
        classes.map((min: number, i: number) => bar(names[i], min, dayMax, hours(min), '#888')).join('') +
        '<h4>By color</h4>' +
        colorRows(group(b => b.color), sum(all)) +
        '<h4>By priority</h4>' +
        group(b => getPriorityInfo(b.priority).label).map(([label, min]) => bar(escapeHtml(label), min, sum(all), hours(min))).join('');
}

export function openPlannerStats() {
    const dlg = document.createElement('dialog');
    dlg.style.cssText = 'width:min(520px,92vw);max-height:85vh;overflow:auto;border:1px solid rgba(128,128,128,.4);border-radius:16px;padding:16px;background:Canvas;color:CanvasText;color-scheme:light dark';
    dlg.innerHTML = '<form method="dialog" style="text-align:right"><button>Close</button></form>' +
        '<div><button type="button" data-w="0">This week</button> <button type="button" data-w="-1">Last week</button> <button type="button" data-d="30">30 days</button> <button type="button" data-d="sem">Semester</button></div><div></div>';
    const box = dlg.lastElementChild as HTMLElement;
    dlg.querySelectorAll<HTMLElement>('[data-w]').forEach(b => b.addEventListener('click', () => renderStats(box, Number(b.dataset.w))));
    dlg.querySelectorAll<HTMLElement>('[data-d]').forEach(b => b.addEventListener('click', () => {
        const from = new Date();
        from.setDate(from.getDate() - 30);
        renderLong(box, b.dataset.d === 'sem' ? tkbState.semesterStartDate : from);
    }));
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
