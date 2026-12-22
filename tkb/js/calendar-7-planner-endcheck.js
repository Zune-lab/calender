// @ts-check
// Hết giờ 1 việc trong Kế Hoạch Ngày -> hỏi "xong chưa?". Push do planner-push-cron gửi; file này lo hộp thoại trả lời.
// Xong -> tick · +30 phút -> kéo giờ kết thúc (hết giờ mới sẽ hỏi lại) · Sang mai -> chép sang ngày mai · Để sau -> thôi không hỏi.

const endCheckKey = (p) => `endcheck_${p.plan_date}_${p.id}_${p.end_min}`;
let endCheckOpen = false;

// forced = {id, date} khi mở từ thông báo; không có thì tìm việc hết giờ trong 3 tiếng gần nhất chưa trả lời
async function plannerEndCheck(forced) {
    if (endCheckOpen || !currentUser || document.hidden) return;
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
    if (error || !data || endCheckOpen) return;
    const p = data.find((r) => forced || !lsGet(endCheckKey(r)));
    if (p) showEndCheck(p);
}

function showEndCheck(p) {
    endCheckOpen = true;
    const box = document.createElement('div');
    box.className = 'endcheck-overlay';
    box.innerHTML = `<div class="endcheck-card" role="dialog" aria-modal="true">
        <p>Hết giờ rồi, việc này xong chưa?</p><strong></strong>
        <button type="button" data-act="done" class="primary">Xong rồi</button>
        <button type="button" data-act="more">Làm thêm 30 phút</button>
        <button type="button" data-act="tomorrow">Chưa, dời sang mai</button>
        <button type="button" data-act="skip">Để sau</button>
        <small></small></div>`;
    box.querySelector('strong').textContent = p.title || 'Việc chưa đặt tên';
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    // Kéo thêm chỉ có nghĩa với việc hôm nay và chưa sát nửa đêm
    if (p.plan_date !== fmtLocalDate(now) || nowMin >= 1410) box.querySelector('[data-act="more"]').remove();
    box.addEventListener('click', async (e) => {
        const btn = /** @type {HTMLElement} */ (e.target).closest('button');
        if (!btn) return;
        const act = btn.dataset.act;
        box.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        let res = { error: null };
        if (act === 'done') res = await plannerPlanUpdate(p.id, { is_done: true });
        if (act === 'more') res = await plannerPlanUpdate(p.id, { end_min: Math.min(1440, Math.max(p.end_min, nowMin) + 30) });
        if (act === 'tomorrow') {
            const d = new Date();
            d.setDate(d.getDate() + 1);
            res = await sbClient.from('daily_plans').insert({
                user_id: currentUser.id, plan_date: fmtLocalDate(d), title: p.title,
                start_min: p.start_min, end_min: p.end_min, color: p.color, priority: p.priority, notify_lead_min: p.notify_lead_min,
            }).select('id').single();
            if (!res.error) { // bản chép mang theo các mốc nhắc thêm
                const mins = await plannerReadExtra(p.series_id || p.id);
                if (mins && mins.length) await plannerSaveExtra(res.data.id, mins);
            }
        }
        if (res.error) {
            box.querySelector('small').textContent = 'Chưa lưu được, thử lại nhé.';
            box.querySelectorAll('button').forEach((b) => { b.disabled = false; });
            return;
        }
        if (act !== 'more') lsSet(endCheckKey(p), '1');
        box.remove();
        endCheckOpen = false;
        if (act !== 'skip') loadPlannerBlocks();
    });
    document.body.appendChild(box);
}

// Hoãn nhắc: có s.min (bấm nút trên thông báo) thì lưu luôn, không thì hiện hộp chọn số phút
const plannerSnoozeSave = (s, min) => sbClient.from('planner_snooze').upsert({
    user_id: currentUser.id, plan_id: s.id, plan_date: s.date, remind_at: new Date(Date.now() + min * 60000).toISOString(),
}, { onConflict: 'user_id,plan_id,plan_date' });

async function plannerSnooze(s) {
    if (s.min && !(await plannerSnoozeSave(s, s.min)).error) return;
    document.querySelector('.snooze-overlay')?.remove();
    const box = document.createElement('div');
    box.className = 'endcheck-overlay snooze-overlay';
    box.innerHTML = `<div class="endcheck-card" role="dialog" aria-modal="true">
        <p>Nhắc lại sau bao lâu?</p>
        <button type="button" data-min="5">5 phút</button>
        <button type="button" data-min="10" class="primary">10 phút</button>
        <button type="button" data-min="30">30 phút</button>
        <button type="button" data-min="0">Không cần</button>
        <small></small></div>`;
    box.addEventListener('click', async (e) => {
        const btn = /** @type {HTMLElement} */ (e.target).closest('button');
        if (!btn) return;
        const min = Number(btn.dataset.min);
        if (min && (await plannerSnoozeSave(s, min)).error) {
            box.querySelector('small').textContent = 'Chưa lưu được, thử lại nhé.';
            return;
        }
        box.remove();
    });
    document.body.appendChild(box);
}

(function initPlannerEndCheck() {
    const q = new URLSearchParams(location.search);
    let pending = q.get('check') ? { id: q.get('check'), date: q.get('date') } : null;
    let snooze = q.get('snooze') ? { id: q.get('snooze'), date: q.get('date'), min: Number(q.get('min')) } : null;
    if (pending || snooze) history.replaceState(null, '', location.pathname);
    const run = () => {
        if (!currentUser) return;
        plannerEndCheck(pending);
        pending = null;
        if (snooze) plannerSnooze(snooze);
        snooze = null;
    };
    if (navigator.serviceWorker) {
        navigator.serviceWorker.addEventListener('message', (e) => {
            if (e.data && e.data.type === 'planner-end-check') plannerEndCheck(e.data.check);
            if (e.data && e.data.type === 'planner-snooze') { snooze = e.data.snooze; run(); } // chưa đăng nhập xong thì giữ lại
        });
    }
    setTimeout(run, 2500); // đợi phiên đăng nhập khôi phục
    setInterval(run, 60000);
    document.addEventListener('visibilitychange', run);
})();
