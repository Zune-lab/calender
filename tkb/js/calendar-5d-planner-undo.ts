// Hoàn tác thao tác gần nhất với MỘT việc: xoá, kéo/co giãn, đổi giờ trong popup.
// @ts-check
import { t } from '../../core/i18n';
import { sbClient, currentUser } from './calendar-1-core';
import { plannerPlansRead, plannerPlanUpdate, plannerClearNotifiedFor } from './calendar-4-planner-notify';
import { loadPlannerBlocks } from './calendar-5-planner-blocks';
import { plannerReadExtra, plannerSaveExtra } from './calendar-5a2-planner-editor';

let timer: any, bar: HTMLElement | null = null, pending: null | (() => Promise<any>) = null;

// Chụp dòng đầy đủ + danh sách ngày bị bỏ qua của chuỗi, TRƯỚC khi thay đổi. null = đọc lỗi.
export async function plannerSnapshot(id: number | string, dateStr: string) {
    const { data: row, error } = await plannerPlansRead(dateStr, dateStr).eq('id', id).maybeSingle();
    if (error || !row) return null;
    let skip: string[] | null = null;
    if (row.series_id) {
        const res = await sbClient.from('plan_series').select('skip_dates').eq('id', row.series_id).maybeSingle();
        if (res.error) return null;
        skip = res.data?.skip_dates ?? null;
    }
    const extra = row.series_id ? [] : await plannerReadExtra(row.id);
    return { row, skip, extra };
}

async function restoreSkip(snap: any) {
    if (!snap.skip) return {};
    return sbClient.from('plan_series').update({ skip_dates: snap.skip }).eq('id', snap.row.series_id);
}

export function plannerOfferUndoDelete(snap: any) {
    if (!snap) return;
    show('Task deleted', async () => {
        const { repeat_rule, repeat_note, ...row } = snap.row;
        const { error } = await sbClient.from('daily_plans').insert([row]);
        if (error) return { error };
        if (snap.extra?.length) await plannerSaveExtra(row.id, snap.extra);
        return restoreSkip(snap);
    });
}

export function plannerOfferUndoChange(snap: any) {
    if (!snap) return;
    const r = snap.row;
    show('Task updated', async () => {
        plannerClearNotifiedFor(r.plan_date, r.id);
        const { error } = await plannerPlanUpdate(r.id, {
            plan_date: r.plan_date, start_min: r.start_min, end_min: r.end_min, title: r.title,
            color: r.color, priority: r.priority, notify_lead_min: r.notify_lead_min
        });
        return error ? { error } : restoreSkip(snap); // trigger ghi thêm ngày vào skip_dates khi dời ngày -> trả lại như cũ
    });
}

export function plannerHideUndo() {
    clearTimeout(timer);
    bar?.remove();
    bar = null;
    pending = null;
}

async function run() {
    const undo = pending;
    if (!undo) return;
    plannerHideUndo();
    const res: any = await undo();
    if (res?.error) {
        console.error('[Planner] Undo failed:', res.error.message);
        if (typeof showAlert === 'function') showAlert(t('Could not undo. Reloading data.'), t('Connection error'));
    }
    loadPlannerBlocks();
}

function show(label: string, undo: () => Promise<any>) {
    plannerHideUndo();
    pending = undo;
    bar = document.createElement('div');
    bar.className = 'planner-undo';
    bar.setAttribute('role', 'status');
    const text = document.createElement('span');
    text.textContent = t(label);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = t('Undo');
    btn.onclick = run;
    bar.append(text, btn);
    document.body.appendChild(bar);
    timer = setTimeout(plannerHideUndo, 7000);
}

document.addEventListener('keydown', (e) => {
    if (!pending || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
    if ((e.target as HTMLElement).closest('input, textarea, [contenteditable]')) return;
    e.preventDefault();
    run();
});
