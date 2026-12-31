// @ts-check
import { plannerSnapshot, plannerOfferUndoDelete, plannerOfferUndoChange } from './calendar-5d-planner-undo';
import { tkbState } from './calendar-0-state';
import { plannerSnap, plannerPxToMin, PLANNER_COLORS, PLANNER_SNAP_MIN, plannerWeekDates, PLANNER_MIN_DURATION, plannerFmtHM, plannerClearNotifiedFor, plannerPlanUpdate } from './calendar-4-planner-notify';
import { openPlannerEditor } from './calendar-5a2-planner-editor';
import { plannerIsPastDate } from './calendar-5-planner-ui';
import { byId, fmtLocalDate } from '../../core/shared';
import { plannerReflowDayWithDraft, positionPlannerBlockEl, renderPlannerBlocks, loadPlannerBlocks } from './calendar-5-planner-blocks';
// ===== calendar-5a-planner-drag-editor.ts ===== kéo thả khối, tự cuộn
// Tách ra từ calendar-5-planner-ui.ts.

// ---- Tự cuộn khung khi kéo gần sát mép (trên/dưới/trái/phải) ----
const PLANNER_EDGE_ZONE = 46;      // px tính từ mép khung, vào vùng này là bắt đầu tự cuộn
const PLANNER_MAX_SCROLL_SPD = 16; // tốc độ cuộn tối đa (px/khung hình)
let plannerAutoScrollVX = 0, plannerAutoScrollVY = 0, plannerAutoScrollRAF: any = null;

function plannerUpdateAutoScroll(clientX: number, clientY: number) {
    const wrapper = document.getElementById('planner-wrapper');
    if (!wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    // Cột giờ (ghim trái) và hàng Thứ (ghim trên) che mất mép khung -> vùng tự cuộn tính từ mép ngoài của chúng
    const hours = document.getElementById('planner-hours-col');
    const head = wrapper.querySelector('.planner-sticky-head');
    const left = rect.left + (hours ? hours.offsetWidth : 0);
    const top = rect.top + (head ? (head as HTMLElement).offsetHeight : 0);

    let vy = 0;
    if (clientY < top + PLANNER_EDGE_ZONE) {
        vy = -PLANNER_MAX_SCROLL_SPD * (1 - Math.max(0, clientY - top) / PLANNER_EDGE_ZONE);
    } else if (clientY > rect.bottom - PLANNER_EDGE_ZONE) {
        vy = PLANNER_MAX_SCROLL_SPD * (1 - Math.max(0, rect.bottom - clientY) / PLANNER_EDGE_ZONE);
    }
    let vx = 0;
    if (clientX < left + PLANNER_EDGE_ZONE) {
        vx = -PLANNER_MAX_SCROLL_SPD * (1 - Math.max(0, clientX - left) / PLANNER_EDGE_ZONE);
    } else if (clientX > rect.right - PLANNER_EDGE_ZONE) {
        vx = PLANNER_MAX_SCROLL_SPD * (1 - Math.max(0, rect.right - clientX) / PLANNER_EDGE_ZONE);
    }

    plannerAutoScrollVX = vx;
    plannerAutoScrollVY = vy;
    if ((vx !== 0 || vy !== 0) && !plannerAutoScrollRAF) {
        plannerAutoScrollRAF = requestAnimationFrame(plannerAutoScrollStep);
    }
}

function plannerAutoScrollStep() {
    plannerAutoScrollRAF = null;
    if (!tkbState.plannerDrag) return; // đã thả tay ra rồi thì dừng
    const wrapper = document.getElementById('planner-wrapper');
    if (!wrapper) return;
    if (plannerAutoScrollVY !== 0) wrapper.scrollTop += plannerAutoScrollVY;
    if (plannerAutoScrollVX !== 0) wrapper.scrollLeft += plannerAutoScrollVX;
    if (plannerAutoScrollVY !== 0 || plannerAutoScrollVX !== 0) {
        if (tkbState.plannerDrag.mode === 'create') plannerRecalcCreateDrag(tkbState.plannerDrag.lastClientY);
        else plannerRecalcBlockDrag(tkbState.plannerDrag.lastClientX, tkbState.plannerDrag.lastClientY);
        plannerAutoScrollRAF = requestAnimationFrame(plannerAutoScrollStep);
    }
}

function plannerStopAutoScroll() {
    plannerAutoScrollVX = 0; plannerAutoScrollVY = 0;
    if (plannerAutoScrollRAF) { cancelAnimationFrame(plannerAutoScrollRAF); plannerAutoScrollRAF = null; }
}

// ---- Cảm ứng: phải NHẤN GIỮ mới kéo được, vuốt bình thường chỉ cuộn lưới (trước đây vuốt trúng việc là dời nó đi mất) ----
const PLANNER_HOLD_MS = 500;
const PLANNER_HOLD_SLOP = 12; // px ngón tay được phép rung khi đang giữ
const PLANNER_SCROLL_GUARD_MS = 200; // chạm ngay khi lưới còn đang trôi = chỉ để hãm cuộn
let plannerLastScrollAt = 0;
// scroll không nổi bọt nên phải nghe ở pha capture; bỏ qua cuộn do chính thao tác kéo gây ra
document.addEventListener('scroll', () => { if (!tkbState.plannerDrag) plannerLastScrollAt = Date.now(); }, { capture: true, passive: true });

// Giữ 1 việc -> việc đó "mở khoá" vài giây: lưới đứng yên, kéo/co giãn thoải mái không cần giữ lại.
const PLANNER_ARM_MS = 4000;
export let plannerArmedId: any = null, plannerArmTimer: any = null, plannerDisarmedAt = -1;
function plannerArm(id: number | string) {
    plannerDisarm();
    plannerArmedId = id;
    document.querySelector(`.planner-block[data-id="${id}"]`)?.classList.add('is-armed');
    plannerArmTimer = setTimeout(plannerDisarm, PLANNER_ARM_MS);
}
function plannerDisarm() {
    clearTimeout(plannerArmTimer);
    plannerArmedId = null;
    document.querySelectorAll('.planner-block.is-armed').forEach(el => el.classList.remove('is-armed'));
}
// Chạm ra ngoài việc đang mở khoá -> khoá lại ngay (để cuộn tiếp, khỏi chờ hết giờ)
document.addEventListener('pointerdown', (e) => {
    if (plannerArmedId !== null && !(e.target as Element).closest('.planner-block.is-armed')) { plannerDisarmedAt = e.timeStamp; plannerDisarm(); }
}, true);

// onHold: giữ đủ lâu -> bắt đầu kéo. onTap(upEvent): chạm nhẹ. Vuốt (hoặc trình duyệt nhận là cuộn) -> không làm gì.
function plannerTouchHold(e: PointerEvent, onHold: () => void, onTap: (ev: PointerEvent) => void) {
    if (Date.now() - plannerLastScrollAt < PLANNER_SCROLL_GUARD_MS) return;
    const off = () => {
        clearTimeout(timer);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', off);
        document.removeEventListener('scroll', off, true);
    };
    const move = (ev: PointerEvent) => {
        if (ev.pointerId === e.pointerId && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > PLANNER_HOLD_SLOP) off();
    };
    const up = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) { off(); onTap(ev); } };
    const timer = setTimeout(() => {
        off();
        if (tkbState.plannerDrag) return;
        if (navigator.vibrate) navigator.vibrate(15);
        onHold();
    }, PLANNER_HOLD_MS);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', off);
    document.addEventListener('scroll', off, true);
}
// Đang kéo thì chặn cuộn. Phải gắn sẵn với passive:false trước khi ngón tay chạm thì iOS Safari mới cho chặn.
document.addEventListener('touchmove', (e) => { const onArmed = plannerArmedId !== null && (e.target as Element).closest?.('.planner-block.is-armed');
    if ((tkbState.plannerDrag || onArmed) && e.cancelable) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', (e) => { if ((e.target as Element).closest('#planner-week-tracks')) e.preventDefault(); });

// ---- Tạo khối mới: chuột thì kéo trên cột trống; cảm ứng thì chạm 1 lần (giữ/vuốt chỉ để di chuyển lưới) ----
function plannerTouchTap(up: PointerEvent, col: HTMLElement) {
    const start = Math.min(1380, plannerSnap(plannerPxToMin(up.clientY - col.getBoundingClientRect().top)));
    const n = (tkbState.plannerBlocksByDate[col.dataset.date!] || []).length;
    openPlannerEditor({ id: null, dateStr: col.dataset.date, title: '', start_min: start, end_min: start + 60, color: PLANNER_COLORS[n % PLANNER_COLORS.length] }, up);
}
export function onPlannerTracksPointerDown(e: PointerEvent) {
    if ((e.target as Element).closest('.planner-block')) return; // đã có handler riêng cho khối đang tồn tại
    if (e.button !== undefined && e.button !== 0) return;
    const col = (e.target as Element).closest<HTMLElement>('.planner-day-col');
    if (!col) return;
    if (plannerIsPastDate(col.dataset.date!)) return; // ngày đã qua: không tạo việc mới
    if (e.pointerType === 'touch') {
        // Đang mở form hoặc đang mở khoá 1 việc -> chạm ra ngoài không tạo việc mới (khỏi mất chữ đang gõ)
        if (plannerDisarmedAt === e.timeStamp || !byId('planner-editor').classList.contains('hidden')) return;
        plannerTouchHold(e, () => {}, (up: PointerEvent) => plannerTouchTap(up, col));
        return;
    }
    e.preventDefault();

    const rect = col.getBoundingClientRect();
    const dateStr = col.dataset.date!;
    const startMin = plannerSnap(plannerPxToMin(e.clientY - rect.top));

    const existingCount = (tkbState.plannerBlocksByDate[dateStr] || []).length;
    const tempEl = document.createElement('div');
    tempEl.className = 'planner-block planner-block-drafting';
    tempEl.style.setProperty('--block-color', PLANNER_COLORS[existingCount % PLANNER_COLORS.length]);
    col.appendChild(tempEl);
    const initEnd = startMin + PLANNER_SNAP_MIN;
    const layoutSelf = plannerReflowDayWithDraft(dateStr, col, '__draft__', startMin, initEnd);
    positionPlannerBlockEl(tempEl, startMin, initEnd, layoutSelf.col, layoutSelf.totalCols, layoutSelf.span);

    tkbState.plannerDrag = { mode: 'create', col, dateStr, originStart: startMin, el: tempEl, moved: false, lastClientX: e.clientX, lastClientY: e.clientY };

    window.addEventListener('pointermove', onPlannerTracksPointerMove);
    window.addEventListener('pointerup', onPlannerTracksPointerUp, { once: true });
    window.addEventListener('pointercancel', plannerCancelDrag, { once: true });
}

// Huỷ kéo giữa chừng (pointercancel): dọn khối nháp/listener, vẽ lại từ dữ liệu gốc, KHÔNG lưu gì.
function plannerCancelDrag() {
    window.removeEventListener('pointermove', onPlannerTracksPointerMove);
    window.removeEventListener('pointermove', onPlannerBlockPointerMove);
    window.removeEventListener('pointerup', onPlannerTracksPointerUp);
    window.removeEventListener('pointerup', onPlannerBlockPointerUp);
    plannerStopAutoScroll();
    if (tkbState.plannerDrag) {
        if (tkbState.plannerDrag.mode === 'create' && tkbState.plannerDrag.el) tkbState.plannerDrag.el.remove();
        tkbState.plannerDrag = null;
        plannerDisarm();
        renderPlannerBlocks();
    }
}

function plannerRecalcCreateDrag(clientY: number) {
    const rect = tkbState.plannerDrag.col.getBoundingClientRect(); // lấy live để không lệch nếu khung vừa tự cuộn
    const currentMin = plannerSnap(plannerPxToMin(clientY - rect.top));
    let start = Math.min(tkbState.plannerDrag.originStart, currentMin);
    let end = Math.max(tkbState.plannerDrag.originStart, currentMin);
    if (end - start < PLANNER_SNAP_MIN) end = start + PLANNER_SNAP_MIN;
    if (Math.abs(currentMin - tkbState.plannerDrag.originStart) >= PLANNER_SNAP_MIN) tkbState.plannerDrag.moved = true;
    tkbState.plannerDrag.finalStart = start;
    tkbState.plannerDrag.finalEnd = end;
    const layoutSelf = plannerReflowDayWithDraft(tkbState.plannerDrag.dateStr, tkbState.plannerDrag.col, '__draft__', start, end);
    positionPlannerBlockEl(tkbState.plannerDrag.el, start, end, layoutSelf.col, layoutSelf.totalCols, layoutSelf.span);
}

function onPlannerTracksPointerMove(e: PointerEvent) {
    if (!tkbState.plannerDrag || tkbState.plannerDrag.mode !== 'create') return;
    tkbState.plannerDrag.lastClientX = e.clientX; tkbState.plannerDrag.lastClientY = e.clientY;
    plannerUpdateAutoScroll(e.clientX, e.clientY);
    plannerRecalcCreateDrag(e.clientY);
}

function onPlannerTracksPointerUp(e: PointerEvent) {
    window.removeEventListener('pointercancel', plannerCancelDrag);
    window.removeEventListener('pointermove', onPlannerTracksPointerMove);
    plannerStopAutoScroll();
    if (!tkbState.plannerDrag || tkbState.plannerDrag.mode !== 'create') return;
    const { el, dateStr } = tkbState.plannerDrag;

    let start = tkbState.plannerDrag.finalStart !== undefined ? tkbState.plannerDrag.finalStart : tkbState.plannerDrag.originStart;
    let end = tkbState.plannerDrag.finalEnd !== undefined ? tkbState.plannerDrag.finalEnd : tkbState.plannerDrag.originStart + 60;
    if (!tkbState.plannerDrag.moved) end = Math.min(1440, start + 60); // chỉ bấm (không kéo) -> mặc định khối 1 tiếng

    el.remove();
    tkbState.plannerDrag = null;

    const existingCount = (tkbState.plannerBlocksByDate[dateStr] || []).length;
    openPlannerEditor({ id: null, dateStr, title: '', start_min: start, end_min: end, color: PLANNER_COLORS[existingCount % PLANNER_COLORS.length] }, e);
}

// ---- Kéo dời / co giãn khối đã có (kéo dọc = đổi giờ, kéo ngang khi "move" = đổi sang ngày khác) ----
export function onPlannerBlockPointerDown(e: PointerEvent, blockId: number | string, dateStr: string, mode: string, held?: boolean) {
    e.stopPropagation();
    const block = (tkbState.plannerBlocksByDate[dateStr] || []).find((b: PlannerBlock) => b.id === blockId);
    if (!block) return;
    if (e.pointerType === 'touch' && !held && plannerArmedId !== blockId) {
        plannerTouchHold(e, () => onPlannerBlockPointerDown(e, blockId, dateStr, mode, true), (up: PointerEvent) => openPlannerEditor({ ...block, dateStr }, up));
        return;
    }
    e.preventDefault();
    const col = document.getElementById(`planner-col-${plannerWeekDates().findIndex(d => fmtLocalDate(d) === dateStr)}`);
    if (!col) return;
    const rect = col.getBoundingClientRect();
    const el = col.querySelector(`.planner-block[data-id="${blockId}"]`);
    if (!el) return;

    tkbState.plannerDrag = {
        mode, col, currentCol: col, el, blockId, dateStr, currentDateStr: dateStr,
        originStart: block.start_min, originEnd: block.end_min,
        pointerStartMin: plannerPxToMin(e.clientY - rect.top),
        moved: false, lastClientX: e.clientX, lastClientY: e.clientY, fromHold: !!held
    };
    if (e.pointerType === 'touch') plannerArm(blockId);
    clearTimeout(plannerArmTimer); // đang kéo thì chưa đếm giờ khoá lại
    if (mode === 'move') el.classList.add('is-dragging');

    window.addEventListener('pointermove', onPlannerBlockPointerMove);
    window.addEventListener('pointerup', onPlannerBlockPointerUp, { once: true });
    window.addEventListener('pointercancel', plannerCancelDrag, { once: true });
}

function plannerRecalcBlockDrag(clientX: number, clientY: number) {
    // Đang dời khối ngang qua cột ngày khác -> chuyển khối sang cột đó ngay khi đang kéo (chỉ áp dụng cho "move")
    if (tkbState.plannerDrag.mode === 'move') {
        for (let i = 0; i < 7; i++) {
            const c = document.getElementById(`planner-col-${i}`);
            if (!c) continue;
            const r = c.getBoundingClientRect();
            if (clientX >= r.left && clientX < r.right) {
                const blockedPast = plannerIsPastDate(c.dataset.date!) && c.dataset.date !== tkbState.plannerDrag.dateStr;
                if (!blockedPast && c.dataset.date !== tkbState.plannerDrag.currentDateStr) {
                    const prevCol = tkbState.plannerDrag.currentCol;
                    const prevDateStr = tkbState.plannerDrag.currentDateStr;
                    c.appendChild(tkbState.plannerDrag.el);
                    tkbState.plannerDrag.currentCol = c;
                    tkbState.plannerDrag.currentDateStr = c.dataset.date;
                    tkbState.plannerDrag.moved = true;
                    // Ngày cũ vừa mất khối đang kéo -> dồn lại cột cho các việc còn lại ở ngày đó,
                    // y như khi khối này chưa từng tồn tại ở đó nữa.
                    if (prevCol && prevDateStr) plannerReflowDayWithDraft(prevDateStr, prevCol, tkbState.plannerDrag.blockId, -1, -1);
                }
                break;
            }
        }
    }

    const liveRect = tkbState.plannerDrag.currentCol.getBoundingClientRect(); // lấy live để không lệch nếu khung vừa tự cuộn
    const currentMin = plannerPxToMin(clientY - liveRect.top);
    const delta = plannerSnap(currentMin - tkbState.plannerDrag.pointerStartMin);
    if (delta !== 0) tkbState.plannerDrag.moved = true;

    let start = tkbState.plannerDrag.originStart, end = tkbState.plannerDrag.originEnd;
    if (tkbState.plannerDrag.mode === 'move') {
        const duration = tkbState.plannerDrag.originEnd - tkbState.plannerDrag.originStart;
        start = Math.max(0, Math.min(1440 - duration, tkbState.plannerDrag.originStart + delta));
        end = start + duration;
    } else if (tkbState.plannerDrag.mode === 'resize-top') {
        start = Math.max(0, Math.min(tkbState.plannerDrag.originEnd - PLANNER_MIN_DURATION, tkbState.plannerDrag.originStart + delta));
        end = tkbState.plannerDrag.originEnd;
    } else if (tkbState.plannerDrag.mode === 'resize-bottom') {
        end = Math.min(1440, Math.max(tkbState.plannerDrag.originStart + PLANNER_MIN_DURATION, tkbState.plannerDrag.originEnd + delta));
        start = tkbState.plannerDrag.originStart;
    }
    tkbState.plannerDrag.finalStart = start;
    tkbState.plannerDrag.finalEnd = end;
    const layoutSelf = plannerReflowDayWithDraft(tkbState.plannerDrag.currentDateStr, tkbState.plannerDrag.currentCol, tkbState.plannerDrag.blockId, start, end);
    positionPlannerBlockEl(tkbState.plannerDrag.el, start, end, layoutSelf.col, layoutSelf.totalCols, layoutSelf.span);
    const timeSpan = tkbState.plannerDrag.el.querySelector('.planner-block-time');
    if (timeSpan) timeSpan.innerText = `${plannerFmtHM(start)} - ${plannerFmtHM(end)}`;
}

function onPlannerBlockPointerMove(e: PointerEvent) {
    if (!tkbState.plannerDrag || tkbState.plannerDrag.mode === 'create') return;
    tkbState.plannerDrag.lastClientX = e.clientX; tkbState.plannerDrag.lastClientY = e.clientY;
    plannerUpdateAutoScroll(e.clientX, e.clientY);
    plannerRecalcBlockDrag(e.clientX, e.clientY);
}

async function onPlannerBlockPointerUp(e: PointerEvent) {
    window.removeEventListener('pointercancel', plannerCancelDrag);
    window.removeEventListener('pointermove', onPlannerBlockPointerMove);
    plannerStopAutoScroll();
    if (!tkbState.plannerDrag || tkbState.plannerDrag.mode === 'create') { tkbState.plannerDrag = null; return; }
    if (tkbState.plannerDrag.el) tkbState.plannerDrag.el.classList.remove('is-dragging');

    const { blockId, dateStr, moved, currentDateStr } = tkbState.plannerDrag;
    const finalDateStr = currentDateStr || dateStr;
    const block = (tkbState.plannerBlocksByDate[dateStr] || []).find((b: PlannerBlock) => b.id === blockId);
    const fromHold = tkbState.plannerDrag.fromHold;
    if (plannerArmedId === blockId) plannerArm(blockId); // đếm lại 4 giây sau mỗi lần thả tay

    if (!moved) {
        // Không kéo -> xem như bấm vào khối để mở popover chỉnh sửa
        tkbState.plannerDrag = null;
        if (fromHold && plannerArmedId === blockId) return; // vừa giữ để mở khoá, chưa kéo
        plannerDisarm();
        if (block) openPlannerEditor({ ...block, dateStr }, e);
        return;
    }

    const start = tkbState.plannerDrag.finalStart, end = tkbState.plannerDrag.finalEnd;
    tkbState.plannerDrag = null;
    if (!block) return;

    block.start_min = start;
    block.end_min = end;

    const dateChanged = finalDateStr !== dateStr;
    if (dateChanged) {
        // Chuyển khối sang mảng dữ liệu của ngày mới + vẽ lại toàn bộ để gắn đúng sự kiện theo ngày mới
        tkbState.plannerBlocksByDate[dateStr] = (tkbState.plannerBlocksByDate[dateStr] || []).filter((b: PlannerBlock) => b.id !== blockId);
        if (!tkbState.plannerBlocksByDate[finalDateStr]) tkbState.plannerBlocksByDate[finalDateStr] = [];
        tkbState.plannerBlocksByDate[finalDateStr].push(block);
    }
    // Luôn vẽ lại toàn bộ khối sau khi dời/co giãn xong (kể cả khi không đổi ngày), để đảm bảo
    // layout cột (khi trùng giờ với việc khác) khớp chính xác với dữ liệu vừa cập nhật.
    renderPlannerBlocks();

    // Cờ push_notified do trigger trong DB tự reset khi đổi giờ/ngày; ở đây chỉ xoá mốc "đã báo/đã reo" cục bộ.
    const updatePayload: any = { start_min: start, end_min: end };
    if (dateChanged) updatePayload.plan_date = finalDateStr;
    plannerClearNotifiedFor(dateStr, blockId);

    const before = await plannerSnapshot(blockId, dateStr);
    const { error } = await plannerPlanUpdate(blockId, updatePayload);
    if (!error) plannerOfferUndoChange(before);
    if (error) {
        console.error('[Planner] Task update failed:', error.message);
        if (typeof showAlert === 'function') showAlert('Could not save the new time or date of this task. Reloading data.', 'Connection error');
        loadPlannerBlocks(); // đồng bộ lại với dữ liệu thật thay vì để giao diện lệch DB
    }
}
