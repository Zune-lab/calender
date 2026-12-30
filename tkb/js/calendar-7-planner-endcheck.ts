// @ts-check
import { plannerPlanUpdate, plannerPlansRead } from './calendar-4-planner-notify';
import { fmtLocalDate, lsSet, lsGet, readNotifClick } from '../../core/shared';
import { currentUser, sbClient } from './calendar-1-core';
import { plannerReadExtra, plannerSaveExtra } from './calendar-5a2-planner-editor';
import { loadPlannerBlocks } from './calendar-5-planner-blocks';
import { applyTabState } from './calendar-1b-tabs-week';
// Hết giờ 1 việc trong Kế Hoạch Ngày -> hỏi "xong chưa?". Push do planner-push-cron gửi; file này lo hộp thoại trả lời.
// Xong -> tick · +30 phút -> kéo giờ kết thúc (hết giờ mới sẽ hỏi lại) · Sang mai -> chép sang ngày mai · Để sau -> thôi không hỏi.

const endCheckKey = (p: PlannerBlock & { plan_date: string }) => `endcheck_${p.plan_date}_${p.id}_${p.end_min}`;
let endCheckOpen = false;
const EXTEND_MIN = 30;                 // "làm thêm" bao nhiêu phút (nhãn nút trong sw.js phải khớp)
const SNOOZE_CHOICES = [5, 10, 30];    // các mốc hoãn trong hộp thoại
const SNOOZE_DEFAULT = 10;

// Lưu câu trả lời cho 1 việc vừa hết giờ (dùng chung cho hộp thoại và nút trên thông báo)
async function applyEndCheck(p: PlannerBlock & { plan_date: string }, act: any) {
    let res: any = { error: null };
    if (act === 'done') res = await plannerPlanUpdate(p.id, { is_done: true });
    if (act === 'more') {
        const now = new Date();
        const nowMin = now.getHours() * 60 + now.getMinutes();
        res = await plannerPlanUpdate(p.id, { end_min: Math.min(1440, Math.max(p.end_min, nowMin) + EXTEND_MIN) });
    }
    if (act === 'tomorrow') {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        const next = fmtLocalDate(d);
        // Đã có sẵn việc y hệt vào ngày mai (bấm ở máy khác, hoặc việc lặp hằng ngày) thì không chép thêm
        const { data: rows, error } = await plannerPlansRead(next, next)
            .select('title, start_min, end_min').eq('user_id', currentUser.id).eq('plan_date', next);
        if (error) return false;
        const exists = (rows || []).some((r: PlannerBlock & { plan_date: string }) => r.title === p.title && r.start_min === p.start_min && r.end_min === p.end_min);
        if (!exists) res = await sbClient.from('daily_plans').insert({
            user_id: currentUser.id, plan_date: next, title: p.title,
            start_min: p.start_min, end_min: p.end_min, color: p.color, priority: p.priority, notify_lead_min: p.notify_lead_min,
        }).select('id').single();
        if (!exists && !res.error) { // bản chép mang theo các mốc nhắc thêm
            const mins = await plannerReadExtra(p.series_id || p.id);
            if (mins && mins.length) await plannerSaveExtra(res.data.id, mins);
        }
    }
    if (res.error) return false;
    if (act !== 'more') lsSet(endCheckKey(p), '1');
    if (act !== 'skip') loadPlannerBlocks();
    return true;
}

// Kéo thêm chỉ có nghĩa với việc hôm nay và chưa sát nửa đêm
function canExtend(p: PlannerBlock & { plan_date: string }) {
    const now = new Date();
    return p.plan_date === fmtLocalDate(now) && now.getHours() * 60 + now.getMinutes() < 1440 - EXTEND_MIN;
}

// forced = {id, date, act?} khi mở từ thông báo; không có thì tìm việc hết giờ trong 3 tiếng gần nhất chưa trả lời.
// Trả về false = chưa xử lý được (app đang ẩn, chưa đăng nhập, lỗi mạng...) để nơi gọi giữ lại và thử sau.
async function plannerEndCheck(forced: any) {
    const act = forced && forced.act;
    if (!currentUser || document.hidden) return false;
    if (endCheckOpen && !act) { // hộp đang hỏi đúng việc này thì coi như đã xử lý, kẻo đóng xong lại hỏi nữa
        const open = (document.querySelector('.endcheck-overlay[data-id]') as HTMLElement);
        return !!forced && open?.dataset.id === forced.id;
    }
    const now = new Date();
    const today = fmtLocalDate(now);
    const date = (forced && forced.date) || today;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    // Lọc ngay trên server: phiên này chạy mỗi phút, không cần tải cả ngày về rồi mới lọc
    let query = plannerPlansRead(date, date)
        .select('id, series_id, title, plan_date, start_min, end_min, color, priority, notify_lead_min')
        .eq('user_id', currentUser.id).eq('plan_date', date).eq('is_done', false);
    query = forced ? query.eq('id', forced.id) : query.gte('end_min', nowMin - 180).lte('end_min', nowMin);
    const { data, error } = await query;
    if (error || !data) return false;
    const p = data.find((r: PlannerBlock & { plan_date: string }) => forced || !lsGet(endCheckKey(r)));
    if (!p) return true; // đã xong / đã xoá

    if (act) {
        // Thông báo cũ: việc đã được kéo giờ rồi thì không cộng thêm lần nữa
        if (act === 'more' && p.plan_date === today && p.end_min > nowMin) return true;
        // Hộp thoại đang hỏi đúng việc này thì đóng lại, vì đã trả lời trên thông báo
        const open = (document.querySelector(`.endcheck-overlay[data-id="${p.id}"]`) as HTMLElement);
        if (open) { open.remove(); endCheckOpen = false; }
        if ((act !== 'more' || canExtend(p)) && (await applyEndCheck(p, act))) {
            const done = { done: 'Marked as done', more: `Added ${EXTEND_MIN} minutes`, tomorrow: 'Moved to tomorrow' }[act as 'done' | 'more' | 'tomorrow'];
            if (done) showAlert(p.title || 'Untitled task', done); // "Để sau" thì im lặng
            return true;
        }
    }
    if (!endCheckOpen) showEndCheck(p); // không lưu được / không kéo thêm được -> hỏi lại trong app
    return true;
}

function showEndCheck(p: PlannerBlock & { plan_date: string }) {
    endCheckOpen = true;
    const box = document.createElement('div');
    box.className = 'endcheck-overlay';
    box.dataset.id = p.id as string;
    box.innerHTML = `<div class="endcheck-card" role="dialog" aria-modal="true">
        <p>Time's up. Is this task done?</p><strong></strong>
        <button type="button" data-act="done" class="primary">Done</button>
        <button type="button" data-act="more">${EXTEND_MIN} more minutes</button>
        <button type="button" data-act="tomorrow">Not yet, move to tomorrow</button>
        <button type="button" data-act="skip">Later</button>
        <small></small></div>`;
    (box.querySelector('strong') as HTMLElement).textContent = p.title || 'Untitled task';
    if (!canExtend(p)) (box.querySelector('[data-act="more"]') as HTMLElement).remove();
    box.addEventListener('click', async (e) => {
        const btn = (e.target as HTMLElement).closest('button');
        if (!btn) return;
        box.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        if (!(await applyEndCheck(p, btn.dataset.act))) {
            (box.querySelector('small') as HTMLElement).textContent = 'Could not save. Please try again.';
            box.querySelectorAll('button').forEach((b) => { b.disabled = false; });
            return;
        }
        box.remove();
        endCheckOpen = false;
    });
    document.body.appendChild(box);
}

// Hoãn nhắc: có s.min (bấm nút trên thông báo) thì lưu luôn, không thì hiện hộp chọn số phút
const plannerSnoozeSave = (s: SnoozeRequest, min: number) => sbClient.from('planner_snooze').upsert({
    user_id: currentUser.id, plan_id: s.id, plan_date: s.date, remind_at: new Date(Date.now() + min * 60000).toISOString(),
}, { onConflict: 'user_id,plan_id,plan_date' });

async function plannerSnooze(s: SnoozeRequest) {
    if (s.min && !(await plannerSnoozeSave(s, s.min)).error) return;
    document.querySelector('.snooze-overlay')?.remove();
    const box = document.createElement('div');
    box.className = 'endcheck-overlay snooze-overlay';
    box.innerHTML = `<div class="endcheck-card" role="dialog" aria-modal="true">
        <p>Remind me again in?</p>
        ${SNOOZE_CHOICES.map((m) => `<button type="button" data-min="${m}"${m === SNOOZE_DEFAULT ? ' class="primary"' : ''}>${m} min</button>`).join('')}
        <button type="button" data-min="0">No thanks</button>
        <small></small></div>`;
    box.addEventListener('click', async (e) => {
        const btn = (e.target as HTMLElement).closest('button');
        if (!btn) return;
        const min = Number(btn.dataset.min);
        if (min && (await plannerSnoozeSave(s, min)).error) {
            (box.querySelector('small') as HTMLElement).textContent = 'Could not save. Please try again.';
            return;
        }
        box.remove();
    });
    document.body.appendChild(box);
}

(function initPlannerEndCheck() {
    const toCheck = (q: any) => q.get('check') ? { id: q.get('check'), date: q.get('date'), act: q.get('act') } : null;
    const toSnooze = (q: any) => q.get('snooze') ? { id: q.get('snooze'), date: q.get('date'), min: Number(q.get('min')) } : null;
    const q = new URLSearchParams(location.search);
    let pending = toCheck(q);
    let snooze = toSnooze(q);
    if (pending || snooze) history.replaceState(null, '', location.pathname);
    let openPlanner = !!(pending || snooze); // mở từ thông báo -> phải đứng ở tab Kế Hoạch
    let retry = 0;
    let busy = false; // chạy lần lượt: tự kiểm tra không được chen vào lúc đang lưu câu trả lời từ thông báo
    const check = async () => {
        if (busy) return;
        busy = true;
        const forced = pending;
        pending = null;
        let handled = false;
        try { handled = await plannerEndCheck(forced); } finally { busy = false; }
        if (!handled && forced) pending = pending || forced;
        else if (pending) check(); // có thông báo mới bấm trong lúc đang chạy
    };
    const run = () => {
        if (!currentUser) {
            // Phiên đăng nhập chưa khôi phục: đang có câu trả lời chờ thì thử lại sớm, đừng đợi 60s
            clearTimeout(retry);
            if (pending || snooze) retry = setTimeout(run, 500);
            return;
        }
        if (openPlanner) { openPlanner = false; applyTabState('planner'); }
        check();
        if (snooze) plannerSnooze(snooze);
        snooze = null;
    };
    // Lấy thông báo sw.js đã ghi (khi URL/postMessage bị mất)
    const pull = async () => {
        if (document.hidden) return;
        const saved = await readNotifClick(true);
        if (!saved) return;
        pending = toCheck(saved) || pending;
        snooze = toSnooze(saved) || snooze;
        openPlanner = true;
        run();
    };
    // iOS có thể hiện app TRƯỚC khi sw.js ghi xong -> đọc vài lần
    const pullSoon = () => [0, 800, 2500].forEach((ms) => setTimeout(pull, ms));
    pullSoon();
    document.addEventListener('visibilitychange', pullSoon);
    window.addEventListener('focus', pullSoon);
    if (navigator.serviceWorker) {
        navigator.serviceWorker.addEventListener('message', (e) => {
            if (/^planner-/.test(e.data?.type)) readNotifClick(true); // đã nhận qua message, bỏ bản lưu
            if (e.data && e.data.type === 'planner-end-check') { pending = e.data.check; openPlanner = true; run(); }
            if (e.data && e.data.type === 'planner-snooze') { snooze = e.data.snooze; openPlanner = true; run(); } // chưa đăng nhập xong thì giữ lại
        });
    }
    setTimeout(run, 2500); // đợi phiên đăng nhập khôi phục
    setInterval(run, 60000);
    document.addEventListener('visibilitychange', run);
})();
