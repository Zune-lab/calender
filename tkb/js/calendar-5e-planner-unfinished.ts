// Việc một lần chưa tick xong của các ngày trước, có nút chuyển sang hôm nay.
// Không gồm việc lặp. DB chỉ giữ 14 ngày gần nhất (cleanup_setup.sql).
// @ts-check
import { t } from '../../core/i18n';
import { escapeHtml, fmtLocalDate, parseLocalDateStr, dayLabelVN } from '../../core/shared';
import { sbClient, currentUser } from './calendar-1-core';
import { plannerPlanUpdate, plannerClearNotifiedFor, plannerFmtHM } from './calendar-4-planner-notify';
import { loadPlannerBlocks } from './calendar-5-planner-blocks';
import { plannerSnapshot, plannerOfferUndoChange } from './calendar-5d-planner-undo';

export async function openPlannerUnfinished() {
    const dlg = document.createElement('dialog');
    dlg.style.cssText = 'width:min(480px,92vw);max-height:85vh;overflow:auto;border:1px solid rgba(128,128,128,.4);border-radius:16px;padding:16px;background:Canvas;color:CanvasText;color-scheme:light dark';
    dlg.innerHTML = `<form method="dialog" style="text-align:right"><button>${t('Close')}</button></form><h3>${t('Unfinished tasks')}</h3><div>${t('Loading...')}</div>`;
    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg);
    dlg.showModal();
    const box = dlg.lastElementChild as HTMLElement;

    const today = fmtLocalDate(new Date());
    const { data, error } = await sbClient.from('daily_plans').select('id, title, plan_date, start_min')
        .eq('user_id', currentUser.id).eq('is_done', false).is('series_id', null).lt('plan_date', today)
        .order('plan_date', { ascending: false }).order('start_min');
    if (error) { box.textContent = t('Could not load. Check your connection.'); return; }
    if (!data?.length) { box.textContent = t('Nothing left over.'); return; }

    box.textContent = '';
    for (const task of data) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:12px;padding:8px 0;border-top:1px solid rgba(128,128,128,.25)';
        const day = parseLocalDateStr(task.plan_date)!;
        row.innerHTML = `<div style="flex:1;min-width:0">${escapeHtml(task.title || '')}<br><small>${t(dayLabelVN((day.getDay() || 7) + 1))} ${day.getDate()}/${day.getMonth() + 1} · ${plannerFmtHM(task.start_min)}</small></div>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = t('Move to today');
        btn.onclick = async () => {
            btn.disabled = true;
            const before = await plannerSnapshot(task.id, task.plan_date);
            plannerClearNotifiedFor(task.plan_date, task.id);
            const res = await plannerPlanUpdate(task.id, { plan_date: today });
            if (res.error) { btn.disabled = false; btn.textContent = t('Try again'); return; }
            row.remove();
            if (!box.children.length) box.textContent = t('Nothing left over.');
            loadPlannerBlocks();
            dlg.close(); // thanh Hoàn tác nằm dưới lớp dialog nên đóng lại để bấm được
            plannerOfferUndoChange(before);
        };
        row.appendChild(btn);
        box.appendChild(row);
    }
}
