// @ts-check
import { plannerWithUndo } from './calendar-5d-planner-undo';
import { sbClient, currentUser } from './calendar-1-core';
import { tkbState } from './calendar-0-state';
import { byId, fmtLocalDate, parseLocalDateStr, formatRepeatRule, repeatDatesBetween, PLANNER_OPEN_AHEAD_DAYS, expandRepeatDates, parseRepeatRule } from '../../core/shared';
import { plannerIsPastDate, plannerShowWeekOf, plannerScrollToMinute } from './calendar-5-planner-ui';
import { plannerFmtHM, checkUpcomingPlannerNotifications, plannerGetMonday, PLANNER_MIN_DURATION, plannerPlanUpdate, plannerClearNotifiedFor, plannerPlanDelete } from './calendar-4-planner-notify';
import { loadPlannerBlocks, renderPlannerBlocks, applyPlannerDayReflow } from './calendar-5-planner-blocks';
// ===== calendar-5a2-planner-editor.ts ===== hộp chỉnh sửa khối kế hoạch (mốc nhắc, lặp, lưu, xoá)
// Tách ra từ calendar-5a-planner-drag-editor.ts, nạp NGAY SAU file đó.

// ---- Mốc nhắc thêm (bảng planner_extra_remind) ----
const plannerExtraBoxes = () => ([...document.querySelectorAll('#planner-editor-extra input')] as HTMLInputElement[]);

// draft.extraLoaded: chỉ ghi khi đã đọc được (hoặc việc mới) để không xoá nhầm mốc đã lưu
// null = đọc lỗi (khác với [] = không có mốc nào)
export async function plannerReadExtra(refId: number | string) {
    const { data, error } = await sbClient.from('planner_extra_remind').select('mins').eq('user_id', currentUser.id).eq('ref_id', refId);
    return error ? null : (data?.[0]?.mins ?? []);
}

async function plannerLoadExtra(draft: any) {
    plannerExtraBoxes().forEach((b) => { b.checked = false; b.disabled = !!draft.id; });
    draft.extraLoaded = !draft.id;
    draft.extraMins = [];
    if (!draft.id) return;
    const mins = await plannerReadExtra(draft.series_id || draft.id);
    if (!mins || tkbState.plannerEditingDraft !== draft) return;
    draft.extraMins = mins;
    plannerExtraBoxes().forEach((b) => { b.checked = mins.includes(Number(b.value)); b.disabled = false; });
    draft.extraLoaded = true;
}

export async function plannerSaveExtra(refId: number | string, mins: number[] | null) {
    const table = sbClient.from('planner_extra_remind');
    const { error } = mins!.length
        ? await table.upsert({ user_id: currentUser.id, ref_id: refId, mins }, { onConflict: 'user_id,ref_id' })
        : await table.delete().eq('user_id', currentUser.id).eq('ref_id', refId);
    if (error) {
        console.error('[Planner] Lỗi lưu mốc nhắc thêm:', error.message);
        if (typeof showAlert === 'function') showAlert('Could not save the extra reminders.', 'Connection error');
    }
}

// ---- Popover đặt tên / chỉnh sửa / xóa ----
export function openPlannerEditor(block: any, e?: MouseEvent) {
    tkbState.plannerEditingDraft = block;

    const editor = byId('planner-editor');
    const inner = editor.querySelector('.planner-editor-inner');
    const titleInput = byId('planner-editor-title');
    const dateInput = document.getElementById('planner-editor-date');
    const startInput = document.getElementById('planner-editor-start');
    const endInput = document.getElementById('planner-editor-end');
    const deleteBtn = byId('planner-editor-delete');
    const colorsWrap = byId('planner-editor-colors');

    if (dateInput) {
        (dateInput as HTMLInputElement).value = block.dateStr;
        // Việc đã có nằm ở ngày cũ: bỏ min để còn hiển thị được ngày gốc (kiểm tra lại lúc Lưu)
        if (block.id && plannerIsPastDate(block.dateStr)) dateInput.removeAttribute('min');
        else (dateInput as HTMLInputElement).min = fmtLocalDate(new Date());
    }
    document.querySelectorAll('#planner-editor-dur button').forEach(b => b.classList.remove('active'));
    (startInput as HTMLInputElement).value = plannerFmtHM(block.start_min);
    (endInput as HTMLInputElement).value = plannerFmtHM(block.end_min);
    (titleInput as HTMLInputElement).value = block.title || '';
    deleteBtn.style.display = block.id ? 'flex' : 'none';
    byId('planner-editor-duplicate').style.display = block.id ? '' : 'none';
    (document.getElementById('planner-editor-remind') as HTMLSelectElement).value = String(block.notify_lead_min ?? '');
    plannerLoadExtra(block);

    // Lặp lại: hiện cho việc mới và việc đơn lẻ; việc đã thuộc 1 chuỗi thì hiện ô "áp dụng cho các lần lặp sau"
    const repeatBox = document.getElementById('planner-editor-repeat');
    const seriesApply = document.getElementById('planner-series-apply');
    const isSeriesBlock = !!(block.id && block.series_id);
    plannerRepeatSnapshot = null;
    // Việc thuộc chuỗi: ô Lặp lại cũng có (đổi kiểu/số tuần lặp TỪ ô này trở đi) nhưng ẩn tới khi đọc xong luật hiện tại của chuỗi
    // Bản nhân đôi luôn là việc đơn lẻ -> ẩn ô Lặp lại
    if (repeatBox) { repeatBox.hidden = isSeriesBlock || !!block.isCopy; repeatBox.classList.remove('is-collapsed'); }
    const repeatSummary = document.getElementById('planner-repeat-summary');
    if (repeatSummary) repeatSummary.hidden = true;
    if (seriesApply) seriesApply.hidden = !(block.id && block.series_id);
    (document.getElementById('planner-apply-series') as HTMLInputElement).checked = false;
    document.querySelectorAll('#planner-repeat-mode button').forEach(b => b.classList.toggle('active', (b as HTMLElement).dataset.mode === 'none'));
    document.querySelectorAll('#planner-repeat-days button').forEach(b => b.classList.remove('active'));
    plannerSyncRepeatUi('none');
    const repeatHint = document.getElementById('planner-repeat-hint');
    if (repeatHint) repeatHint.hidden = true;
    const weeksSel = (document.getElementById('planner-repeat-weeks') as HTMLSelectElement | null);
    if (weeksSel) { const keepOpt = weeksSel.querySelector('option[value="keep"]'); if (keepOpt) keepOpt.remove(); weeksSel.value = '4'; }
    const changeBtn = (repeatSummary as HTMLButtonElement | null);
    if (changeBtn) changeBtn.disabled = false;
    if (isSeriesBlock) {
        // Giữ chỗ dòng tóm tắt ngay khi mở popup để không bị hiện trễ / giật khi chờ tải luật lặp
        const text = document.getElementById('planner-repeat-summary-text');
        if (repeatBox && changeBtn && text) {
            text.textContent = '↻ Repeating…';
            changeBtn.disabled = true;
            changeBtn.hidden = false;
            repeatBox.hidden = false;
            repeatBox.classList.add('is-collapsed');
        }
        plannerLoadSeriesInfo(block.series_id).then(info => {
            if (tkbState.plannerEditingDraft !== block) return; // đã đóng/mở việc khác
            if (info && plannerApplySeriesRepeatUi(info) && repeatBox) {
                if (changeBtn) changeBtn.disabled = false;
                repeatBox.hidden = false;
                if (repeatHint) repeatHint.hidden = false;
                // Gọn: chỉ 1 dòng tóm tắt luật hiện tại + nút "Đổi"; bấm vào mới bung các nút chọn kiểu lặp
                const sumText = document.getElementById('planner-repeat-summary-text');
                if (sumText && repeatSummary) {
                    sumText.textContent = '↻ ' + plannerDescribeRepeat(info);
                    repeatSummary.hidden = false;
                    repeatBox.classList.add('is-collapsed');
                }
                plannerFitEditor();
            } else if (repeatBox) repeatBox.hidden = true; // không đọc được luật -> ẩn như cũ
        });
    }

    colorsWrap.querySelectorAll('.planner-color-swatch').forEach(sw => {
        sw.classList.toggle('active', (sw as HTMLElement).dataset.color?.toLowerCase() === (block.color || '').toLowerCase());
    });

    // MỤC 3: hiện đúng mức ưu tiên đã lưu (mặc định "Bình thường" nếu là việc mới/chưa từng set)
    const priorityWrap = document.getElementById('planner-editor-priority');
    if (priorityWrap) {
        const targetPriority = block.priority || 'normal';
        priorityWrap.querySelectorAll('.priority-btn').forEach(btn => {
            btn.classList.toggle('active', (btn as HTMLElement).dataset.priority === targetPriority);
        });
    }

    // Đưa popup ra thẳng <body>: nằm trong .main-glass-dashboard (có backdrop-filter) thì position:fixed bị tính theo khung đó
    // và bị overflow:hidden cắt mất trên màn hình nhỏ.
    if (editor.parentElement !== document.body) document.body.appendChild(editor);
    editor.classList.remove('hidden');
    // Mỗi lần mở: gọn lại và cuộn về đầu, không giữ trạng thái của việc trước
    byId('planner-editor-more').removeAttribute('open');
    byId('planner-editor-extra').removeAttribute('open');
    (editor.querySelector('.planner-editor-body') as HTMLElement).scrollTop = 0;

    // Đo kích thước THẬT của popup sau khi hiện ra (khác nhau giữa desktop 250px và mobile tới 280px),
    // thay vì đoán cứng 250x300 -> tránh popup (và hàng chọn màu bên trong) bị tràn ra ngoài màn hình.
    // FIX BUG "KHÔNG THẤY ĐƯỢC NÚT Ở DƯỚI (Không quan trọng lắm / Lưu)": trước đây dùng
    // getBoundingClientRect() để đo — nhưng popup có animation "plannerPopIn" bắt đầu bằng
    // transform: scale(0.94), và getBoundingClientRect() BỊ ẢNH HƯỞNG bởi transform (trả về kích
    // thước đã bị co lại theo scale tại đúng thời điểm animation vừa chạy được 1 khung hình) ->
    // popH đo được NHỎ HƠN THẬT ~6%, khiến phép tính vị trí lầm tưởng popup lùn hơn thực tế, không
    // chừa đủ chỗ -> phần dưới cùng (mới thêm hàng chọn ưu tiên nên popup cao hơn trước) bị tràn ra
    // ngoài màn hình, không cuộn/thấy được. offsetWidth/offsetHeight đo đúng kích thước LAYOUT
    // THẬT của phần tử, KHÔNG bị ảnh hưởng bởi transform, nên luôn chính xác bất kể animation.
    // FIX BUG "TRÀN RA NGOÀI, KHÔNG THẤY/CUỘN ĐƯỢC NÚT LƯU": trước đây kẹp toạ độ theo
    // window.innerWidth/innerHeight — SAI hệ quy chiếu. .planner-editor-inner là position:fixed,
    // nhưng .main-glass-dashboard (cha bọc ngoài) có backdrop-filter, mà theo spec CSS,
    // backdrop-filter (giống transform/filter) biến chính ancestor đó thành containing block MỚI
    // cho mọi con cháu position:fixed bên trong nó — tức toạ độ left/top thực chất được tính theo
    // khung .main-glass-dashboard (nhỏ hơn, lệch vị trí so với viewport thật), KHÔNG còn theo cả
    // trình duyệt như suy nghĩ thông thường về position:fixed nữa. Đã vậy .main-glass-dashboard
    // còn có overflow:hidden nên phần "tràn" bị cắt cụt hẳn (không cuộn được) chứ không phải chỉ
    // lấn ra ngoài rìa — khớp đúng lỗi trong ảnh chụp.
    // -> Đo đúng khung chứa thật (getBoundingClientRect của .main-glass-dashboard) và quy đổi toạ
    // độ con trỏ (vốn tính theo viewport) sang toạ độ TƯƠNG ĐỐI trong khung đó trước khi kẹp, để
    // nếu không đủ chỗ phía dưới thì popup tự "chạy lên" bên trong đúng khung nhìn thấy được.
    const cRect = plannerViewportRect();

    const pad = 12;
    const popW = (inner as HTMLElement).offsetWidth || 250;
    // Giới hạn chiều cao theo khung thật (popup dài hơn thì CUỘN được bên trong) RỒI mới đo, để kẹp vị trí đúng với chiều cao cuối cùng.
    (inner as HTMLElement).style.maxHeight = plannerEditorMaxHeight(cRect, pad) + 'px';
    const popH = (inner as HTMLElement).offsetHeight || 300;
    const clientX = (e && e.clientX) || (cRect.left + cRect.width / 2);
    const clientY = (e && e.clientY) || (cRect.top + cRect.height / 2);

    // FIX BUG "POPUP CHE MẤT THANH HEADER KHI BẤM GẦN GÓC MÀN HÌNH": trước đây popup luôn
    // được CĂN GIỮA theo điểm bấm (x = relX - popW/2, y = relY - 20) rồi mới KẸP (clamp) cho
    // không tràn ra ngoài khung chứa. Cách này ổn khi bấm ở giữa màn hình, nhưng hễ bấm gần
    // SÁT một góc/cạnh nào đó (vd góc trên-phải như trong ảnh chụp) thì phép kẹp buộc popup
    // phải "dí" cứng vào đúng cái góc chật đó -> đè lên header hoặc các phần tử khác ở góc đó,
    // thay vì tự tránh sang chỗ rộng hơn.
    // Giờ ĐỔI CÁCH: xác định điểm bấm đang thuộc NỬA nào của khung chứa (trái/phải, trên/dưới)
    // -> suy ra popup đang GẦN/SÁT góc nào -> cho popup "mọc" ngược về phía CÒN LẠI (phía đối
    // diện, rộng rãi hơn) thay vì đè lên đúng góc chật đó. Áp dụng chung cho cả 2 trường hợp gọi
    // hàm này (kéo-thả tạo việc mới & bấm sửa việc đã có), vì cả 2 đều dùng chung khối code này.
    const relX = clientX - cRect.left;
    const relY = clientY - cRect.top;
    const nearRightEdge = relX > cRect.width / 2;   // bấm ở nửa phải -> đang sát góc/cạnh phải -> mọc sang trái
    const nearBottomEdge = relY > cRect.height / 2;  // bấm ở nửa dưới -> đang sát góc/cạnh dưới -> mọc lên trên

    const gap = 10; // khoảng hở nhỏ giữa điểm bấm và popup, để không đè thẳng lên ngón tay/con trỏ
    let x = nearRightEdge ? (relX - popW - gap) : (relX + gap);
    let y = nearBottomEdge ? (relY - popH - gap) : (relY + gap);

    // Vẫn giữ kẹp làm lưới an toàn cuối cùng, phòng khi khung chứa quá nhỏ (mobile hẹp) khiến
    // popup không đủ chỗ ở cả 2 phía.
    if (block.centered) { // mở từ nút "+ Thêm việc": không có điểm bấm -> căn giữa khung nhìn
        x = (cRect.width - popW) / 2;
        y = (cRect.height - popH) / 2;
    }
    x = Math.max(pad, Math.min(cRect.width - popW - pad, x));
    y = Math.max(pad, Math.min(cRect.height - popH - pad, y));
    (inner as HTMLElement).style.left = x + 'px';
    (inner as HTMLElement).style.top = y + 'px';

    setTimeout(() => titleInput.focus(), 60);
    setTimeout(() => document.addEventListener('pointerdown', onOutsidePlannerEditorClick), 0);
}

// Chiều cao tối đa của popup: bằng khung nhìn thật (.main-glass-dashboard) trừ lề; ở dạng bottom-sheet trên điện thoại (khớp
// @media max-width 850px bên CSS) còn trừ chỗ thanh điều hướng dưới (80px + vùng an toàn iPhone).
function plannerViewportRect() {
    return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}
function plannerEditorMaxHeight(cRect: any, pad: number) {
    const sheet = !!(window.matchMedia && window.matchMedia('(max-width: 850px)').matches);
    return Math.max(220, cRect.height - pad * 2 - (sheet ? 80 + 34 : 0));
}

// Gọi mỗi khi nội dung popup đổi chiều cao SAU khi đã mở (bung/thu ô lặp, chọn "Theo thứ"...): cập nhật max-height và kéo popup
// lên nếu phần dưới đang tràn ra ngoài khung (bottom-sheet tự mọc lên trên nên không cần).
export function plannerFitEditor() {
    const inner = (document.querySelector('#planner-editor .planner-editor-inner') as HTMLElement | null);
    if (!inner) return;
    const cRect = plannerViewportRect();
    const pad = 12;
    inner.style.maxHeight = plannerEditorMaxHeight(cRect, pad) + 'px';
    const top = parseFloat(inner.style.top);
    if (!Number.isNaN(top)) inner.style.top = Math.max(pad, Math.min(cRect.height - inner.offsetHeight - pad, top)) + 'px';
}

// Hiện/ẩn hàng chọn thứ + số tuần theo chế độ lặp; "Theo thứ" mà chưa chọn thứ nào -> mặc định thứ của ngày đang chọn
export function plannerSyncRepeatUi(mode: string) {
    const days = document.getElementById('planner-repeat-days');
    const weeks = document.getElementById('planner-repeat-weeks-row');
    if (days) days.hidden = mode !== 'weekly';
    if (weeks) weeks.hidden = mode === 'none';
    if (mode === 'weekly' && days && !days.querySelector('button.active')) {
        const d = parseLocalDateStr((document.getElementById('planner-editor-date') as HTMLInputElement).value) || new Date();
        const btn = days.querySelector(`button[data-dow="${d.getDay() === 0 ? 7 : d.getDay()}"]`);
        if (btn) btn.classList.add('active');
    }
}

// Theo lựa chọn "Lặp lại" trong popup: dates = các ngày sẽ có việc (chỉ để chọn tuần hiển thị; 1 phần tử = không lặp),
// rule = 'daily' | 'weekly:1,3,5', until = ngày cuối của chuỗi (null = "Đến khi tôi đổi").
// Database chỉ lưu 1 dòng plan_series cho cả chuỗi, không tạo từng ngày.
function plannerRepeatDatesFor(startStr: string) {
    const none = { dates: [startStr], rule: null, until: null };
    const modeBtn = document.querySelector('#planner-repeat-mode button.active');
    const mode = modeBtn ? (modeBtn as HTMLElement).dataset.mode : 'none';
    if (mode === 'none') return none;
    const weekdays = [...document.querySelectorAll('#planner-repeat-days button.active')].map(b => Number((b as HTMLElement).dataset.dow));
    const weeksVal = (document.getElementById('planner-repeat-weeks') as HTMLSelectElement).value;
    const rule = formatRepeatRule(mode, weekdays);
    if (!rule || (mode === 'weekly' && !weekdays.length)) return none;
    if (weeksVal === 'keep' && plannerRepeatSnapshot && plannerRepeatSnapshot.endDate) {
        const dates = repeatDatesBetween(startStr, plannerRepeatSnapshot.endDate, mode, weekdays);
        return dates.length > 1 ? { dates, rule, until: plannerRepeatSnapshot.endDate } : none;
    }
    if (weeksVal === 'forever') {
        const start = parseLocalDateStr(startStr);
        const to = start ? fmtLocalDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + PLANNER_OPEN_AHEAD_DAYS)) : startStr;
        const dates = repeatDatesBetween(startStr, to, mode, weekdays);
        return dates.length > 1 ? { dates, rule, until: null } : none;
    }
    const dates = expandRepeatDates(startStr, mode, weekdays, Number(weeksVal));
    return dates.length > 1 ? { dates, rule, until: dates[dates.length - 1] } : none;
}

// Tạo 1 dòng plan_series cho cả chuỗi lặp (bắt đầu từ startStr)
// ---------------------------------------------------------
// ĐỔI KIỂU LẶP CỦA VIỆC ĐÃ THUỘC 1 CHUỖI
// Sửa ô của ngày nào thì tính lặp TỪ ĐÚNG Ô ĐÓ: chuỗi cũ dừng ngay trước ô này (các ngày trước giữ nguyên làm lịch sử),
// ô này thành lần đầu của chuỗi MỚI với luật / số tuần mới (số tuần đếm từ ô này). "Không lặp" = từ ô này chỉ còn 1 việc đơn lẻ.
// ---------------------------------------------------------
/** @type {{ mode: string, days: string, weeks: string, endDate: string | null } | null} */
let plannerRepeatSnapshot: any = null; // luật của chuỗi lúc mở popup (để biết người dùng có đổi gì không); null = không phải việc thuộc chuỗi
/** @type {Map<string, { repeat_rule: string, end_date: string | null }>} */
const _plannerSeriesInfoCache = new Map();

// Luật hiện tại của chuỗi (view chỉ cho luật ở ngày bung ra, không đáng tin với ô đã sửa riêng) -> đọc thẳng plan_series.
async function plannerLoadSeriesInfo(seriesId: string) {
    const hit = _plannerSeriesInfoCache.get(seriesId);
    if (hit) return hit;
    try {
        const { data, error } = await sbClient.from('plan_series').select('repeat_rule, end_date').eq('id', seriesId).maybeSingle();
        if (error || !data) return null;
        _plannerSeriesInfoCache.set(seriesId, data);
        return data;
    } catch (e) {
        return null;
    }
}

// Tải sẵn luật của các chuỗi đang hiện trên lưới (1 truy vấn) -> mở popup là có ngay
export async function plannerPrefetchSeriesInfo() {
    const ids = [...new Set((Object.values(tkbState.plannerBlocksByDate) as any[]).flat().map(b => b.series_id))]
        .filter(id => id && !_plannerSeriesInfoCache.has(id));
    if (!ids.length) return;
    try {
        const { data } = await sbClient.from('plan_series').select('id, repeat_rule, end_date').in('id', ids);
        (data || []).forEach((r: any) => _plannerSeriesInfoCache.set(r.id, { repeat_rule: r.repeat_rule, end_date: r.end_date }));
    } catch (e) { /* mất mạng: lúc mở popup sẽ thử lại */ }
}

// Điền ô Lặp lại theo luật hiện tại của chuỗi và ghi nhớ làm mốc so sánh. Trả false nếu luật không đọc được.
function plannerApplySeriesRepeatUi(info: any) {
    const rule = parseRepeatRule(info.repeat_rule);
    const sel = (document.getElementById('planner-repeat-weeks') as HTMLSelectElement | null);
    if (!rule || !sel) return false;
    const days = rule.mode === 'weekly' ? rule.weekdays : [];
    document.querySelectorAll('#planner-repeat-mode button').forEach(b => b.classList.toggle('active', (b as HTMLElement).dataset.mode === rule.mode));
    document.querySelectorAll('#planner-repeat-days button').forEach(b => b.classList.toggle('active', days.includes(Number((b as HTMLElement).dataset.dow))));
    plannerSyncRepeatUi(rule.mode);
    const old = sel.querySelector('option[value="keep"]');
    if (old) old.remove();
    if (info.end_date) {
        const e = String(info.end_date);
        sel.insertBefore(new Option(`Keep (until ${e.slice(8, 10)}/${e.slice(5, 7)})`, 'keep'), sel.firstChild);
        sel.value = 'keep';
    } else {
        sel.value = 'forever';
    }
    plannerRepeatSnapshot = { mode: rule.mode, days: [...days].sort((a, b) => a - b).join(','), weeks: sel.value, endDate: info.end_date ? String(info.end_date) : null };
    return true;
}

// "Hằng ngày · đến khi tôi đổi" / "T2, T4 · đến 15/01"
function plannerDescribeRepeat(info: any) {
    const rule = parseRepeatRule(info.repeat_rule);
    if (!rule) return '';
    const names = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const what = (rule.mode === 'daily' || rule.weekdays.length === 7) ? 'Daily' : rule.weekdays.map(d => names[d]).join(', ');
    const e = info.end_date ? String(info.end_date) : '';
    return `${what} · ${e ? 'until ' + e.slice(8, 10) + '/' + e.slice(5, 7) : 'until I change it'}`;
}

// Đã đổi kiểu lặp thì ô "Áp dụng cho các lần lặp sau" vô nghĩa (chuỗi mới đã mang luôn phần sửa) -> ẩn cho gọn.
export function plannerSyncSeriesApply() {
    const apply = document.getElementById('planner-series-apply');
    const d = tkbState.plannerEditingDraft;
    if (!apply || !d || !(d.id && d.series_id)) return;
    apply.hidden = plannerSeriesRepeatChanged();
    if (apply.hidden) (document.getElementById('planner-apply-series') as HTMLInputElement).checked = false;
}

// Người dùng có đổi kiểu lặp (chế độ / các thứ / số tuần) so với luật lúc mở popup không?
function plannerSeriesRepeatChanged() {
    const snap = plannerRepeatSnapshot;
    if (!snap) return false;
    const modeBtn = document.querySelector('#planner-repeat-mode button.active');
    const mode = modeBtn ? (modeBtn as HTMLElement).dataset.mode : 'none';
    const days = [...document.querySelectorAll('#planner-repeat-days button.active')].map(b => Number((b as HTMLElement).dataset.dow)).sort((a, b) => a - b).join(',');
    const weeks = (document.getElementById('planner-repeat-weeks') as HTMLSelectElement).value;
    if (mode !== snap.mode) return true;
    if (mode === 'none') return false;
    return (mode === 'weekly' && days !== snap.days) || weeks !== snap.weeks;
}

// rep = kết quả plannerRepeatDatesFor() tính từ ô đang sửa. Thứ tự an toàn: tạo chuỗi mới -> gắn ô này sang chuỗi mới ->
// cắt chuỗi cũ; bước nào lỗi thì hoàn lại các bước trước để không mất việc.
async function plannerReSeries(draft: any, newDate: string, fields: any, rep: any) {
    const oldSeries = draft.series_id;
    const newSeries = rep.rule ? plannerNewSeriesId() : null; // null = không lặp nữa: ô này thành việc đơn lẻ
    const fail = (err: any) => {
        console.error('[Planner] Lỗi đổi kiểu lặp:', err && err.message);
        if (typeof showAlert === 'function') showAlert('Could not change the repeat rule. Please try again.', 'Connection error');
        return loadPlannerBlocks();
    };
    if (newSeries) {
        const { error } = await plannerInsertSeries(newSeries, newDate, rep.rule, rep.until, fields);
        if (error) return fail(error);
    }
    if (!newSeries && fields.extra) await plannerSaveExtra(draft.id, fields.extra); // thôi lặp: mốc thêm chuyển về việc đơn
    const { error: headErr } = await sbClient.from('daily_plans').update({ series_id: newSeries }).eq('id', draft.id).eq('user_id', currentUser.id);
    if (headErr) {
        if (newSeries) await sbClient.from('plan_series').delete().eq('id', newSeries);
        return fail(headErr);
    }
    const { error: stopErr } = await sbClient.rpc('plan_series_stop', { p_series: oldSeries, p_from: draft.dateStr });
    if (stopErr) {
        await sbClient.from('daily_plans').update({ series_id: oldSeries }).eq('id', draft.id).eq('user_id', currentUser.id);
        if (newSeries) await sbClient.from('plan_series').delete().eq('id', newSeries);
        return fail(stopErr);
    }
    _plannerSeriesInfoCache.clear();
    tkbState.plannerNeedScrollNow = false;
    await loadPlannerBlocks();
    checkUpcomingPlannerNotifications();
}

async function plannerInsertSeries(seriesId: string, startStr: string, rule: string, until: string | null, fields: any) {
    const res: any = await sbClient.from('plan_series').insert([{
        id: seriesId, user_id: currentUser.id, title: fields.title, start_min: fields.start, end_min: fields.end,
        color: fields.color, priority: fields.priority, notify_lead_min: fields.notify_lead_min, start_date: startStr, end_date: until, repeat_rule: rule
    }]);
    if (!res.error && fields.extra && fields.extra.length) await plannerSaveExtra(seriesId, fields.extra);
    return res;
}

function plannerNewSeriesId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    const b = window.crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function plannerParseHM(value: any) {
    if (!value) return null;
    const [h, m] = value.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
}

function onOutsidePlannerEditorClick(e: Event) {
    const editor = document.getElementById('planner-editor');
    if (!editor || editor.classList.contains('hidden')) return;
    if (editor.contains(e.target as Node)) return;
    savePlannerEditor();
}

export function closePlannerEditor() {
    const editor = document.getElementById('planner-editor');
    if (!editor) return;
    editor.classList.add('hidden');
    document.removeEventListener('pointerdown', onOutsidePlannerEditorClick);
    const draft = tkbState.plannerEditingDraft;
    tkbState.plannerEditingDraft = null;
    // Việc mới bị bỏ (xoá / đóng mà không lưu): lúc vẽ nháp giờ học đã bị thu hẹp để nhường cột, phải chia lại.
    // Chỉ đổi vị trí, không vẽ lại khối, để không phá thao tác kéo vừa bắt đầu bên ngoài hộp.
    if (draft && !draft.id) {
        const col = document.querySelector<HTMLElement>(`[id^="planner-col-"][data-date="${draft.dateStr}"]`);
        if (col) applyPlannerDayReflow(draft.dateStr, col);
    }
}

// Tuần cần hiện sau khi tạo chuỗi lặp: nếu tuần của ngày bắt đầu chỉ có 1 lần lặp (vd bắt đầu vào Chủ nhật) thì nhảy sang
// tuần của lần lặp kế tiếp để thấy ngay việc lặp trải ra các ngày, thay vì trông như "không có gì xảy ra".
function plannerWeekTargetForSeries(startStr: string, dates: string[]) {
    const wkStart = plannerGetMonday(parseLocalDateStr(startStr) || new Date());
    const wkEndStr = fmtLocalDate(new Date(wkStart.getFullYear(), wkStart.getMonth(), wkStart.getDate() + 6));
    const inWeek = dates.filter((d: string) => d <= wkEndStr).length;
    return inWeek <= 1 && dates.length > 1 ? dates[1] : startStr;
}

export async function savePlannerEditor() {
    if (!tkbState.plannerEditingDraft) return;
    const titleInput = document.getElementById('planner-editor-title');
    const startInput = document.getElementById('planner-editor-start');
    const endInput = document.getElementById('planner-editor-end');
    const colorsWrap = byId('planner-editor-colors');
    const priorityWrap = document.getElementById('planner-editor-priority');
    const activeSwatch = colorsWrap.querySelector('.planner-color-swatch.active');
    const activePriorityBtn = priorityWrap ? priorityWrap.querySelector('.priority-btn.active') : null;
    const title = (titleInput as HTMLInputElement).value.trim();
    const color = activeSwatch ? (activeSwatch as HTMLElement).dataset.color : tkbState.plannerEditingDraft.color;
    const priority = activePriorityBtn ? (activePriorityBtn as HTMLElement).dataset.priority : (tkbState.plannerEditingDraft.priority || 'normal');
    const draft = tkbState.plannerEditingDraft;
    const remindVal = (document.getElementById('planner-editor-remind') as HTMLSelectElement).value;
    const notify_lead_min = remindVal === '' ? null : Number(remindVal); // null = theo cài đặt chung
    const remindChanged = notify_lead_min !== (draft.notify_lead_min ?? null);
    // Đọc trước khi đóng popup; null = chưa đọc được mốc cũ -> không ghi đè
    let extra = draft.extraLoaded ? plannerExtraBoxes().filter((b) => b.checked).map((b) => Number(b.value)) : null;
    const extraChanged = !!extra && String(extra) !== String(draft.extraMins);
    const dateInput = document.getElementById('planner-editor-date');
    const newDate = (dateInput && /^\d{4}-\d{2}-\d{2}$/.test((dateInput as HTMLInputElement).value)) ? (dateInput as HTMLInputElement).value : draft.dateStr;
    const dateChanged = newDate !== draft.dateStr;

    if (dateChanged && plannerIsPastDate(newDate)) {
        // Ngày cũ -> trả ô ngày về giá trị hợp lệ, nháy đỏ, GIỮ popup mở để người dùng chọn lại
        const safeDate = draft.id ? draft.dateStr : fmtLocalDate(new Date());
        if (dateInput) {
            (dateInput as HTMLInputElement).value = safeDate;
            dateInput.classList.add('is-invalid');
            setTimeout(() => dateInput.classList.remove('is-invalid'), 900);
            dateInput.title = 'A task cannot be moved to a past day';
        }
        return;
    }

    // Đọc giờ người dùng tự gõ — nếu bỏ trống hoặc sai thì giữ nguyên giờ cũ của khối
    let start = plannerParseHM((startInput as HTMLInputElement).value);
    let end = plannerParseHM((endInput as HTMLInputElement).value);
    if (start === null) start = draft.start_min;
    if (end === null) end = draft.end_min;
    start = Math.max(0, Math.min(1439, start));
    end = Math.max(0, Math.min(1440, end));
    if (end - start < PLANNER_MIN_DURATION) end = Math.min(1440, start + PLANNER_MIN_DURATION);

    // Việc thuộc chuỗi mà người dùng đổi kiểu lặp: chụp lựa chọn TRƯỚC khi đóng popup (ô lặp tính từ ngày của ô này)
    const seriesRepeat = (draft.id && draft.series_id && plannerSeriesRepeatChanged()) ? plannerRepeatDatesFor(newDate) : null;

    // Chụp các ô còn lại TRƯỚC khi đóng popup: trong lúc đang lưu, người dùng có thể mở việc khác và popup bị đặt lại
    const applySeries = (document.getElementById('planner-apply-series') as HTMLInputElement).checked;
    const convertRepeat = (draft.id && !draft.series_id) ? plannerRepeatDatesFor(newDate) : null;

    closePlannerEditor();

    if (!title && !draft.id) return; // tạo mới nhưng không đặt tên -> bỏ qua, không lưu khối rỗng

    if (draft.id) {
        const local = (tkbState.plannerBlocksByDate[draft.dateStr] || []).find((b: PlannerBlock) => b.id === draft.id);
        const original = local && { ...local };
        if (local) { local.title = title; local.color = color; local.start_min = start; local.end_min = end; local.priority = priority; local.notify_lead_min = notify_lead_min; }
        if (dateChanged && local) { // đổi sang ngày khác -> dời khối sang mảng của ngày mới (nếu ngày đó đang hiện)
            tkbState.plannerBlocksByDate[draft.dateStr] = (tkbState.plannerBlocksByDate[draft.dateStr] || []).filter((b: PlannerBlock) => b.id !== draft.id);
            if (tkbState.plannerBlocksByDate[newDate]) tkbState.plannerBlocksByDate[newDate].push(local);
        }
        renderPlannerBlocks();
        const updatePayload: any = { title, color, start_min: start, end_min: end, priority, notify_lead_min };
        if (dateChanged) updatePayload.plan_date = newDate;
        // Chỉ hoàn tác được khi sửa đúng một việc (không áp dụng cho chuỗi, không đổi kiểu lặp)
        const undoable = !(applySeries && draft.series_id) && !seriesRepeat && !convertRepeat?.rule && !extraChanged
            && (dateChanged || start !== draft.start_min || end !== draft.end_min);
        const write = () => plannerPlanUpdate(draft.id, updatePayload);
        const { error } = undoable && original ? await plannerWithUndo('change', draft.id, draft.dateStr, original, write) : await write();
        if (error) {
            console.error('[Planner] Lỗi lưu việc:', error.message);
            if (typeof showAlert === 'function') showAlert('Could not save this task. Reloading data.', 'Connection error');
            loadPlannerBlocks();
            return;
        }
        if (extraChanged) await plannerSaveExtra(draft.series_id || draft.id, extra); // lưu trước khi tách chuỗi
        // Đóng popup trước khi đọc xong mốc cũ mà lại sắp tạo chuỗi mới -> đọc lại để mang theo
        if (!extra && (seriesRepeat || !draft.series_id)) extra = await plannerReadExtra(draft.series_id || draft.id);
        if (seriesRepeat) { // đổi kiểu lặp: chuỗi mới (mang cả tên/màu/giờ vừa sửa) bắt đầu đúng từ ô này, nên không cần ô "áp dụng cho các lần sau"
            await plannerReSeries(draft, newDate, { title, start, end, color, priority, notify_lead_min, extra }, seriesRepeat);
            return;
        }
        if (draft.series_id && applySeries) {
            // Áp thay đổi (tên/màu/giờ/mức ưu tiên — KHÔNG đổi ngày) cho mọi lần lặp SAU việc này; trigger DB tự reset cờ báo nếu giờ đổi
            const { error: seriesErr } = await sbClient.rpc('plan_series_edit_following', {
                p_series: draft.series_id, p_after: draft.dateStr, p_title: title, p_color: color, p_start: start, p_end: end, p_priority: priority, p_lead: notify_lead_min
            });
            if (seriesErr) {
                console.error('[Planner] Lỗi cập nhật các lần lặp sau:', seriesErr.message);
                if (typeof showAlert === 'function') showAlert('Task saved, but later repeats were not updated.', 'Connection error');
            }
            loadPlannerBlocks();
        }
        if (!draft.series_id && convertRepeat) { // việc đơn lẻ được đặt lặp: biến nó thành lần đầu của 1 chuỗi mới + tạo các lần lặp sau
            const { dates: repDates, rule: repRule, until: repUntil } = convertRepeat;
            if (repDates.length > 1 && repRule) {
                const seriesId = plannerNewSeriesId();
                // việc đã có sẵn thành lần đầu của chuỗi (dòng thật, nên giữ nguyên trạng thái xong/báo), các ngày sau do luật tự bung ra
                const { error: headErr } = await sbClient.from('daily_plans').update({ series_id: seriesId }).eq('id', draft.id).eq('user_id', currentUser.id);
                const { error: repErr } = headErr ? { error: headErr } : await plannerInsertSeries(seriesId, newDate, repRule, repUntil, { title, start, end, color, priority, notify_lead_min, extra });
                if (repErr) {
                    console.error('[Planner] Lỗi tạo việc lặp lại:', repErr.message);
                    if (!headErr) await sbClient.from('daily_plans').update({ series_id: null }).eq('id', draft.id).eq('user_id', currentUser.id);
                    if (typeof showAlert === 'function') showAlert('Could not create the repeating task. Please try again.', 'Connection error');
                    loadPlannerBlocks();
                    return;
                }
                tkbState.plannerNeedScrollNow = false;
                await plannerShowWeekOf(plannerWeekTargetForSeries(newDate, repDates));
                checkUpcomingPlannerNotifications();
                return;
            }
        }
        if (dateChanged || remindChanged || start !== draft.start_min) plannerClearNotifiedFor(draft.dateStr, draft.id); // chỉ khi giờ/ngày đổi mới cho báo lại
        if (dateChanged && !tkbState.plannerBlocksByDate[newDate]) await plannerShowWeekOf(newDate); // ngày mới ngoài tuần đang xem -> nhảy tới đó
    } else {
        const { dates: repeatDates, rule: repeatRule, until: repeatUntil } = plannerRepeatDatesFor(newDate);
        if (repeatDates.length > 1 && repeatRule) {
            const seriesId = plannerNewSeriesId();
            const { error: repErr } = await plannerInsertSeries(seriesId, newDate, repeatRule, repeatUntil, { title, start, end, color, priority, notify_lead_min, extra });
            if (repErr) {
                console.error('[Planner] Lỗi tạo việc lặp lại:', repErr.message);
                if (typeof showAlert === 'function') showAlert('Could not create the repeating task. Please try again.', 'Connection error');
                return;
            }
            tkbState.plannerNeedScrollNow = false;
            await plannerShowWeekOf(plannerWeekTargetForSeries(newDate, repeatDates));
            plannerScrollToMinute(start, { smooth: false });
            checkUpcomingPlannerNotifications();
            return;
        }
        const { data, error } = await sbClient.from('daily_plans').insert([{
            user_id: currentUser.id, plan_date: newDate, title,
            start_min: start, end_min: end, color, priority, notify_lead_min
        }]).select().single();
        if (!error && extra && extra.length) await plannerSaveExtra(data.id, extra);
        if (error) {
            console.error('[Planner] Lỗi tạo việc mới:', error.message);
            if (typeof showAlert === 'function') showAlert('Could not create the task. Please try again.', 'Connection error');
            return;
        }
        if (!tkbState.plannerBlocksByDate[newDate]) {
            // Ngày được chọn nằm ngoài tuần đang xem -> chuyển tới đúng tuần đó để thấy việc vừa tạo
            tkbState.plannerNeedScrollNow = false;
            await plannerShowWeekOf(newDate);
            plannerScrollToMinute(start, { smooth: false });
        } else {
            tkbState.plannerBlocksByDate[newDate].push({ id: data.id, title: data.title, start_min: data.start_min, end_min: data.end_min, color: data.color, priority: data.priority || 'normal', notify_lead_min: data.notify_lead_min, is_done: !!data.is_done });
            renderPlannerBlocks();
            plannerScrollToMinute(start, { ifHidden: true, smooth: true });
        }
    }
    checkUpcomingPlannerNotifications(); // báo ngay nếu việc vừa lưu đã lọt sẵn khung nhắc 5 phút
}


// Nhân đôi: mở form VIỆC MỚI, chép nội dung đang hiện trong form, ngày gợi ý là hôm sau (không lùi về quá khứ).
// Bản sao luôn là việc đơn lẻ; việc gốc giữ nguyên, kể cả phần vừa sửa trong form mà chưa lưu.
export function duplicatePlannerEditorBlock() {
    const draft = tkbState.plannerEditingDraft;
    if (!draft || !draft.id) return;
    const value = (name: string) => (document.getElementById(`planner-editor-${name}`) as HTMLInputElement).value;
    const color = (byId('planner-editor-colors').querySelector('.planner-color-swatch.active') as HTMLElement | null)?.dataset.color;
    const priority = (document.querySelector('#planner-editor-priority .priority-btn.active') as HTMLElement | null)?.dataset.priority;
    const extra = plannerExtraBoxes().filter((b) => b.checked).map((b) => b.value);
    const remind = value('remind');
    const day = parseLocalDateStr(value('date') || draft.dateStr) || new Date();
    day.setDate(day.getDate() + 1);
    const next = fmtLocalDate(day);
    const copy = {
        id: null, isCopy: true, dateStr: plannerIsPastDate(next) ? fmtLocalDate(new Date()) : next, centered: true,
        title: value('title'), start_min: plannerParseHM(value('start')) ?? draft.start_min, end_min: plannerParseHM(value('end')) ?? draft.end_min,
        color: color || draft.color, priority: priority || draft.priority, notify_lead_min: remind === '' ? null : Number(remind),
    };
    closePlannerEditor();
    openPlannerEditor(copy);
    plannerExtraBoxes().forEach((b) => { b.checked = extra.includes(b.value); });
}

export async function deletePlannerEditorBlock() {
    if (!tkbState.plannerEditingDraft || !tkbState.plannerEditingDraft.id) { closePlannerEditor(); return; }
    const id = tkbState.plannerEditingDraft.id;
    const dateStr = tkbState.plannerEditingDraft.dateStr;
    const seriesId = tkbState.plannerEditingDraft.series_id;
    const deleteFollowing = !!seriesId && (document.getElementById('planner-apply-series') as HTMLInputElement).checked;
    closePlannerEditor();

    if (deleteFollowing) { // xoá việc này + mọi lần lặp sau nó (các lần đã qua giữ nguyên làm lịch sử)
        const { error: seriesErr } = await sbClient.rpc('plan_series_stop', { p_series: seriesId, p_from: dateStr });
        if (seriesErr) {
            console.error('[Planner] Lỗi xóa chuỗi lặp:', seriesErr.message);
            if (typeof showAlert === 'function') showAlert('Could not delete the repeats. Reloading data.', 'Connection error');
        }
        loadPlannerBlocks();
        return;
    }

    const original = (tkbState.plannerBlocksByDate[dateStr] || []).find((b: PlannerBlock) => b.id === id);
    if (tkbState.plannerBlocksByDate[dateStr]) {
        tkbState.plannerBlocksByDate[dateStr] = tkbState.plannerBlocksByDate[dateStr].filter((b: PlannerBlock) => b.id !== id);
    }
    renderPlannerBlocks();
    const remove = () => plannerPlanDelete(id);
    const { error } = original ? await plannerWithUndo('delete', id, dateStr, original, remove) : await remove();
    if (error) {
        console.error('[Planner] Lỗi xóa việc:', error.message);
        if (typeof showAlert === 'function') showAlert('Could not delete this task. Reloading data.', 'Connection error');
        loadPlannerBlocks();
    }
}