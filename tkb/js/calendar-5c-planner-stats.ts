// ===== Thống kê tuần này / tuần trước. Dữ liệu cũ hơn 14 ngày bị xoá nên không xem xa hơn. =====
import { escapeHtml, getPriorityInfo, fmtLocalDate } from '../../core/shared';
import { plannerGetMonday } from './calendar-4-planner-notify';
import { plannerFetchWeek, plannerDatesOf } from './calendar-5-planner-ui';
import { plannerClassMinutes } from './calendar-5-planner-blocks';

const hours = (min: number) => `${Math.round(min / 6) / 10}h`;
let seq = 0;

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
    const res = await plannerFetchWeek(monday);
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
    const dayMax = Math.max(0, ...days.map(sum), ...classes);
    const group = (key: (b: PlannerBlock) => string) => {
        const m = new Map<string, number>();
        all.forEach(b => m.set(key(b), (m.get(key(b)) || 0) + b.end_min - b.start_min));
        return [...m].sort((a, b) => b[1] - a[1]);
    };

    box.innerHTML =
        `<p><b>${hours(sum(all))}</b> planned · <b>${hours(sum(done))}</b> done · <b>${done.length}/${all.length}</b> tasks (${all.length ? Math.round(done.length / all.length * 100) : 0}%) · <b>${hours(classTotal)}</b> in class</p>` +
        '<h4>My tasks per day (done / planned)</h4>' +
        days.map((list, i) => bar(names[i], sum(list), dayMax, `${hours(sum(list.filter(b => b.is_done)))} / ${hours(sum(list))}`)).join('') +
        '<h4>Class hours per day</h4>' +
        classes.map((min: number, i: number) => bar(names[i], min, dayMax, hours(min), '#888')).join('') +
        '<h4>By color</h4>' +
        group(b => b.color).map(([color, min]) => bar('', min, sum(all), hours(min), color)).join('') +
        '<h4>By priority</h4>' +
        group(b => getPriorityInfo(b.priority).label).map(([label, min]) => bar(escapeHtml(label), min, sum(all), hours(min))).join('');
}

export function openPlannerStats() {
    const dlg = document.createElement('dialog');
    dlg.style.cssText = 'width:min(520px,92vw);max-height:85vh;overflow:auto;border:1px solid rgba(128,128,128,.4);border-radius:16px;padding:16px;background:Canvas;color:CanvasText;color-scheme:light dark';
    dlg.innerHTML = '<form method="dialog" style="text-align:right"><button>Close</button></form>' +
        '<div><button type="button" data-w="0">This week</button> <button type="button" data-w="-1">Last week</button></div><div></div>';
    const box = dlg.lastElementChild as HTMLElement;
    dlg.querySelectorAll<HTMLElement>('[data-w]').forEach(b => b.addEventListener('click', () => renderStats(box, Number(b.dataset.w))));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg);
    dlg.showModal();
    renderStats(box, 0);
}
