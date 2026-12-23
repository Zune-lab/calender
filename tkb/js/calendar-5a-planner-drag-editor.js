// @ts-check
// ===== calendar-5a-planner-drag-editor.js ===== kéo thả khối, tự cuộn, hộp chỉnh sửa khối kế hoạch
// Tách ra từ calendar-5-planner-ui.js (giữ nguyên thứ tự nạp; xem thẻ <script> trong HTML).

// ---- Tự cuộn khung khi kéo gần sát mép (trên/dưới/trái/phải) ----
const PLANNER_EDGE_ZONE = 46;      // px tính từ mép khung, vào vùng này là bắt đầu tự cuộn
const PLANNER_MAX_SCROLL_SPD = 16; // tốc độ cuộn tối đa (px/khung hình)
let plannerAutoScrollVX = 0, plannerAutoScrollVY = 0, plannerAutoScrollRAF = null;

function plannerUpdateAutoScroll(clientX, clientY) {
    const wrapper = document.getElementById('planner-wrapper');
    if (!wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    // Cột giờ (ghim trái) và hàng Thứ (ghim trên) che mất mép khung -> vùng tự cuộn tính từ mép ngoài của chúng
    const hours = document.getElementById('planner-hours-col');
    const head = wrapper.querySelector('.planner-sticky-head');
    const left = rect.left + (hours ? hours.offsetWidth : 0);
    const top = rect.top + (head ? /** @type {HTMLElement} */ (head).offsetHeight : 0);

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
    if (!plannerDrag) return; // đã thả tay ra rồi thì dừng
    const wrapper = document.getElementById('planner-wrapper');
    if (!wrapper) return;
    if (plannerAutoScrollVY !== 0) wrapper.scrollTop += plannerAutoScrollVY;
    if (plannerAutoScrollVX !== 0) wrapper.scrollLeft += plannerAutoScrollVX;
    if (plannerAutoScrollVY !== 0 || plannerAutoScrollVX !== 0) {
        if (plannerDrag.mode === 'create') plannerRecalcCreateDrag(plannerDrag.lastClientY);
        else plannerRecalcBlockDrag(plannerDrag.lastClientX, plannerDrag.lastClientY);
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
document.addEventListener('scroll', () => { if (!plannerDrag) plannerLastScrollAt = Date.now(); }, { capture: true, passive: true });

// Giữ 1 việc -> việc đó "mở khoá" vài giây: lưới đứng yên, kéo/co giãn thoải mái không cần giữ lại.
const PLANNER_ARM_MS = 4000;
let plannerArmedId = null, plannerArmTimer = null, plannerDisarmedAt = -1;
function plannerArm(id) {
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
    if (plannerArmedId !== null && !/** @type {Element} */ (e.target).closest('.planner-block.is-armed')) { plannerDisarmedAt = e.timeStamp; plannerDisarm(); }
}, true);

// onHold: giữ đủ lâu -> bắt đầu kéo. onTap(upEvent): chạm nhẹ. Vuốt (hoặc trình duyệt nhận là cuộn) -> không làm gì.
function plannerTouchHold(e, onHold, onTap) {
    if (Date.now() - plannerLastScrollAt < PLANNER_SCROLL_GUARD_MS) return;
    const off = () => {
        clearTimeout(timer);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', off);
        document.removeEventListener('scroll', off, true);
    };
    const move = (ev) => {
        if (ev.pointerId === e.pointerId && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > PLANNER_HOLD_SLOP) off();
    };
    const up = (ev) => { if (ev.pointerId === e.pointerId) { off(); onTap(ev); } };
    const timer = setTimeout(() => {
        off();
        if (plannerDrag) return;
        if (navigator.vibrate) navigator.vibrate(15);
        onHold();
    }, PLANNER_HOLD_MS);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', off);
    document.addEventListener('scroll', off, true);
}
// Đang kéo thì chặn cuộn. Phải gắn sẵn với passive:false trước khi ngón tay chạm thì iOS Safari mới cho chặn.
document.addEventListener('touchmove', (e) => { const onArmed = plannerArmedId !== null && /** @type {Element} */ (e.target).closest?.('.planner-block.is-armed');
    if ((plannerDrag || onArmed) && e.cancelable) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', (e) => { if (/** @type {Element} */ (e.target).closest('#planner-week-tracks')) e.preventDefault(); });

// ---- Tạo khối mới: chuột thì kéo trên cột trống; cảm ứng thì chạm 1 lần (giữ/vuốt chỉ để di chuyển lưới) ----
function plannerTouchTap(up, col) {
    const start = Math.min(1380, plannerSnap(plannerPxToMin(up.clientY - col.getBoundingClientRect().top)));
    const n = (plannerBlocksByDate[col.dataset.date] || []).length;
    openPlannerEditor({ id: null, dateStr: col.dataset.date, title: '', start_min: start, end_min: start + 60, color: PLANNER_COLORS[n % PLANNER_COLORS.length] }, up);
}
function onPlannerTracksPointerDown(e) {
    if (e.target.closest('.planner-block')) return; // đã có handler riêng cho khối đang tồn tại
    if (e.button !== undefined && e.button !== 0) return;
    const col = e.target.closest('.planner-day-col');
    if (!col) return;
    if (plannerIsPastDate(col.dataset.date)) return; // ngày đã qua: không tạo việc mới
    if (e.pointerType === 'touch') {
        // Đang mở form hoặc đang mở khoá 1 việc -> chạm ra ngoài không tạo việc mới (khỏi mất chữ đang gõ)
        if (plannerDisarmedAt === e.timeStamp || !document.getElementById('planner-editor').classList.contains('hidden')) return;
        plannerTouchHold(e, () => {}, (up) => plannerTouchTap(up, col));
        return;
    }
    e.preventDefault();

    const rect = col.getBoundingClientRect();
    const dateStr = col.dataset.date;
    const startMin = plannerSnap(plannerPxToMin(e.clientY - rect.top));

    const existingCount = (plannerBlocksByDate[dateStr] || []).length;
    const tempEl = document.createElement('div');
    tempEl.className = 'planner-block planner-block-drafting';
    tempEl.style.setProperty('--block-color', PLANNER_COLORS[existingCount % PLANNER_COLORS.length]);
    col.appendChild(tempEl);
    const initEnd = startMin + PLANNER_SNAP_MIN;
    const layoutSelf = plannerReflowDayWithDraft(dateStr, col, '__draft__', startMin, initEnd);
    positionPlannerBlockEl(tempEl, startMin, initEnd, layoutSelf.col, layoutSelf.totalCols, layoutSelf.span);

    plannerDrag = { mode: 'create', col, dateStr, originStart: startMin, el: tempEl, moved: false, lastClientX: e.clientX, lastClientY: e.clientY };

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
    if (plannerDrag) {
        if (plannerDrag.mode === 'create' && plannerDrag.el) plannerDrag.el.remove();
        plannerDrag = null;
        plannerDisarm();
        renderPlannerBlocks();
    }
}

function plannerRecalcCreateDrag(clientY) {
    const rect = plannerDrag.col.getBoundingClientRect(); // lấy live để không lệch nếu khung vừa tự cuộn
    const currentMin = plannerSnap(plannerPxToMin(clientY - rect.top));
    let start = Math.min(plannerDrag.originStart, currentMin);
    let end = Math.max(plannerDrag.originStart, currentMin);
    if (end - start < PLANNER_SNAP_MIN) end = start + PLANNER_SNAP_MIN;
    if (Math.abs(currentMin - plannerDrag.originStart) >= PLANNER_SNAP_MIN) plannerDrag.moved = true;
    plannerDrag.finalStart = start;
    plannerDrag.finalEnd = end;
    const layoutSelf = plannerReflowDayWithDraft(plannerDrag.dateStr, plannerDrag.col, '__draft__', start, end);
    positionPlannerBlockEl(plannerDrag.el, start, end, layoutSelf.col, layoutSelf.totalCols, layoutSelf.span);
}

function onPlannerTracksPointerMove(e) {
    if (!plannerDrag || plannerDrag.mode !== 'create') return;
    plannerDrag.lastClientX = e.clientX; plannerDrag.lastClientY = e.clientY;
    plannerUpdateAutoScroll(e.clientX, e.clientY);
    plannerRecalcCreateDrag(e.clientY);
}

function onPlannerTracksPointerUp(e) {
    window.removeEventListener('pointercancel', plannerCancelDrag);
    window.removeEventListener('pointermove', onPlannerTracksPointerMove);
    plannerStopAutoScroll();
    if (!plannerDrag || plannerDrag.mode !== 'create') return;
    const { el, dateStr } = plannerDrag;

    let start = plannerDrag.finalStart !== undefined ? plannerDrag.finalStart : plannerDrag.originStart;
    let end = plannerDrag.finalEnd !== undefined ? plannerDrag.finalEnd : plannerDrag.originStart + 60;
    if (!plannerDrag.moved) end = Math.min(1440, start + 60); // chỉ bấm (không kéo) -> mặc định khối 1 tiếng

    el.remove();
    plannerDrag = null;

    const existingCount = (plannerBlocksByDate[dateStr] || []).length;
    openPlannerEditor({ id: null, dateStr, title: '', start_min: start, end_min: end, color: PLANNER_COLORS[existingCount % PLANNER_COLORS.length] }, e);
}

// ---- Kéo dời / co giãn khối đã có (kéo dọc = đổi giờ, kéo ngang khi "move" = đổi sang ngày khác) ----
function onPlannerBlockPointerDown(e, blockId, dateStr, mode, held) {
    e.stopPropagation();
    const block = (plannerBlocksByDate[dateStr] || []).find(b => b.id === blockId);
    if (!block) return;
    if (e.pointerType === 'touch' && !held && plannerArmedId !== blockId) {
        plannerTouchHold(e, () => onPlannerBlockPointerDown(e, blockId, dateStr, mode, true), (up) => openPlannerEditor({ ...block, dateStr }, up));
        return;
    }
    e.preventDefault();
    const col = document.getElementById(`planner-col-${plannerWeekDates().findIndex(d => fmtLocalDate(d) === dateStr)}`);
    if (!col) return;
    const rect = col.getBoundingClientRect();
    const el = col.querySelector(`.planner-block[data-id="${blockId}"]`);
    if (!el) return;

    plannerDrag = {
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

function plannerRecalcBlockDrag(clientX, clientY) {
    // Đang dời khối ngang qua cột ngày khác -> chuyển khối sang cột đó ngay khi đang kéo (chỉ áp dụng cho "move")
    if (plannerDrag.mode === 'move') {
        for (let i = 0; i < 7; i++) {
            const c = document.getElementById(`planner-col-${i}`);
            if (!c) continue;
            const r = c.getBoundingClientRect();
            if (clientX >= r.left && clientX < r.right) {
                const blockedPast = plannerIsPastDate(c.dataset.date) && c.dataset.date !== plannerDrag.dateStr;
                if (!blockedPast && c.dataset.date !== plannerDrag.currentDateStr) {
                    const prevCol = plannerDrag.currentCol;
                    const prevDateStr = plannerDrag.currentDateStr;
                    c.appendChild(plannerDrag.el);
                    plannerDrag.currentCol = c;
                    plannerDrag.currentDateStr = c.dataset.date;
                    plannerDrag.moved = true;
                    // Ngày cũ vừa mất khối đang kéo -> dồn lại cột cho các việc còn lại ở ngày đó,
                    // y như khi khối này chưa từng tồn tại ở đó nữa.
                    if (prevCol && prevDateStr) plannerReflowDayWithDraft(prevDateStr, prevCol, plannerDrag.blockId, -1, -1);
                }
                break;
            }
        }
    }

    const liveRect = plannerDrag.currentCol.getBoundingClientRect(); // lấy live để không lệch nếu khung vừa tự cuộn
    const currentMin = plannerPxToMin(clientY - liveRect.top);
    const delta = plannerSnap(currentMin - plannerDrag.pointerStartMin);
    if (delta !== 0) plannerDrag.moved = true;

    let start = plannerDrag.originStart, end = plannerDrag.originEnd;
    if (plannerDrag.mode === 'move') {
        const duration = plannerDrag.originEnd - plannerDrag.originStart;
        start = Math.max(0, Math.min(1440 - duration, plannerDrag.originStart + delta));
        end = start + duration;
    } else if (plannerDrag.mode === 'resize-top') {
        start = Math.max(0, Math.min(plannerDrag.originEnd - PLANNER_MIN_DURATION, plannerDrag.originStart + delta));
        end = plannerDrag.originEnd;
    } else if (plannerDrag.mode === 'resize-bottom') {
        end = Math.min(1440, Math.max(plannerDrag.originStart + PLANNER_MIN_DURATION, plannerDrag.originEnd + delta));
        start = plannerDrag.originStart;
    }
    plannerDrag.finalStart = start;
    plannerDrag.finalEnd = end;
    const layoutSelf = plannerReflowDayWithDraft(plannerDrag.currentDateStr, plannerDrag.currentCol, plannerDrag.blockId, start, end);
    positionPlannerBlockEl(plannerDrag.el, start, end, layoutSelf.col, layoutSelf.totalCols, layoutSelf.span);
    const timeSpan = plannerDrag.el.querySelector('.planner-block-time');
    if (timeSpan) timeSpan.innerText = `${plannerFmtHM(start)} - ${plannerFmtHM(end)}`;
}

function onPlannerBlockPointerMove(e) {
    if (!plannerDrag || plannerDrag.mode === 'create') return;
    plannerDrag.lastClientX = e.clientX; plannerDrag.lastClientY = e.clientY;
    plannerUpdateAutoScroll(e.clientX, e.clientY);
    plannerRecalcBlockDrag(e.clientX, e.clientY);
}

async function onPlannerBlockPointerUp(e) {
    window.removeEventListener('pointercancel', plannerCancelDrag);
    window.removeEventListener('pointermove', onPlannerBlockPointerMove);
    plannerStopAutoScroll();
    if (!plannerDrag || plannerDrag.mode === 'create') { plannerDrag = null; return; }
    if (plannerDrag.el) plannerDrag.el.classList.remove('is-dragging');

    const { blockId, dateStr, moved, currentDateStr } = plannerDrag;
    const finalDateStr = currentDateStr || dateStr;
    const block = (plannerBlocksByDate[dateStr] || []).find(b => b.id === blockId);
    const fromHold = plannerDrag.fromHold;
    if (plannerArmedId === blockId) plannerArm(blockId); // đếm lại 4 giây sau mỗi lần thả tay

    if (!moved) {
        // Không kéo -> xem như bấm vào khối để mở popover chỉnh sửa
        plannerDrag = null;
        if (fromHold && plannerArmedId === blockId) return; // vừa giữ để mở khoá, chưa kéo
        plannerDisarm();
        if (block) openPlannerEditor({ ...block, dateStr }, e);
        return;
    }

    const start = plannerDrag.finalStart, end = plannerDrag.finalEnd;
    plannerDrag = null;
    if (!block) return;

    block.start_min = start;
    block.end_min = end;

    const dateChanged = finalDateStr !== dateStr;
    if (dateChanged) {
        // Chuyển khối sang mảng dữ liệu của ngày mới + vẽ lại toàn bộ để gắn đúng sự kiện theo ngày mới
        plannerBlocksByDate[dateStr] = (plannerBlocksByDate[dateStr] || []).filter(b => b.id !== blockId);
        if (!plannerBlocksByDate[finalDateStr]) plannerBlocksByDate[finalDateStr] = [];
        plannerBlocksByDate[finalDateStr].push(block);
    }
    // Luôn vẽ lại toàn bộ khối sau khi dời/co giãn xong (kể cả khi không đổi ngày), để đảm bảo
    // layout cột (khi trùng giờ với việc khác) khớp chính xác với dữ liệu vừa cập nhật.
    renderPlannerBlocks();

    // Cờ push_notified do trigger trong DB tự reset khi đổi giờ/ngày; ở đây chỉ xoá mốc "đã báo/đã reo" cục bộ.
    const updatePayload = { start_min: start, end_min: end };
    if (dateChanged) updatePayload.plan_date = finalDateStr;
    plannerClearNotifiedFor(dateStr, blockId);

    const { error } = await plannerPlanUpdate(blockId, updatePayload);
    if (error) {
        console.error('[Planner] Lỗi cập nhật việc:', error.message);
        if (typeof showAlert === 'function') showAlert('Không lưu được thay đổi giờ/ngày của việc này. Đang tải lại dữ liệu.', 'Lỗi kết nối');
        loadPlannerBlocks(); // đồng bộ lại với dữ liệu thật thay vì để giao diện lệch DB
    }
}

// ---- Mốc nhắc thêm (bảng planner_extra_remind) ----
const plannerExtraBoxes = () => /** @type {HTMLInputElement[]} */ ([...document.querySelectorAll('#planner-editor-extra input')]);

// draft.extraLoaded: chỉ ghi khi đã đọc được (hoặc việc mới) để không xoá nhầm mốc đã lưu
// null = đọc lỗi (khác với [] = không có mốc nào)
async function plannerReadExtra(refId) {
    const { data, error } = await sbClient.from('planner_extra_remind').select('mins').eq('user_id', currentUser.id).eq('ref_id', refId);
    return error ? null : (data?.[0]?.mins ?? []);
}

async function plannerLoadExtra(draft) {
    plannerExtraBoxes().forEach((b) => { b.checked = false; b.disabled = !!draft.id; });
    draft.extraLoaded = !draft.id;
    draft.extraMins = [];
    if (!draft.id) return;
    const mins = await plannerReadExtra(draft.series_id || draft.id);
    if (!mins || plannerEditingDraft !== draft) return;
    draft.extraMins = mins;
    plannerExtraBoxes().forEach((b) => { b.checked = mins.includes(Number(b.value)); b.disabled = false; });
    draft.extraLoaded = true;
}

async function plannerSaveExtra(refId, mins) {
    const table = sbClient.from('planner_extra_remind');
    const { error } = mins.length
        ? await table.upsert({ user_id: currentUser.id, ref_id: refId, mins }, { onConflict: 'user_id,ref_id' })
        : await table.delete().eq('user_id', currentUser.id).eq('ref_id', refId);
    if (error) {
        console.error('[Planner] Lỗi lưu mốc nhắc thêm:', error.message);
        if (typeof showAlert === 'function') showAlert('Chưa lưu được các mốc nhắc thêm.', 'Lỗi kết nối');
    }
}

// ---- Popover đặt tên / chỉnh sửa / xóa ----
function openPlannerEditor(block, e) {
    plannerEditingDraft = block;

    const editor = document.getElementById('planner-editor');
    const inner = editor.querySelector('.planner-editor-inner');
    const titleInput = document.getElementById('planner-editor-title');
    const dateInput = document.getElementById('planner-editor-date');
    const startInput = document.getElementById('planner-editor-start');
    const endInput = document.getElementById('planner-editor-end');
    const deleteBtn = document.getElementById('planner-editor-delete');
    const colorsWrap = document.getElementById('planner-editor-colors');

    if (dateInput) {
        /** @type {HTMLInputElement} */ (dateInput).value = block.dateStr;
        // Việc đã có nằm ở ngày cũ: bỏ min để còn hiển thị được ngày gốc (kiểm tra lại lúc Lưu)
        if (block.id && plannerIsPastDate(block.dateStr)) dateInput.removeAttribute('min');
        else /** @type {HTMLInputElement} */ (dateInput).min = fmtLocalDate(new Date());
    }
    document.querySelectorAll('#planner-editor-dur button').forEach(b => b.classList.remove('active'));
    /** @type {HTMLInputElement} */ (startInput).value = plannerFmtHM(block.start_min);
    /** @type {HTMLInputElement} */ (endInput).value = plannerFmtHM(block.end_min);
    /** @type {HTMLInputElement} */ (titleInput).value = block.title || '';
    deleteBtn.style.display = block.id ? 'flex' : 'none';
    /** @type {HTMLSelectElement} */ (document.getElementById('planner-editor-remind')).value = String(block.notify_lead_min ?? '');
    plannerLoadExtra(block);

    // Lặp lại: hiện cho việc mới và việc đơn lẻ; việc đã thuộc 1 chuỗi thì hiện ô "áp dụng cho các lần lặp sau"
    const repeatBox = document.getElementById('planner-editor-repeat');
    const seriesApply = document.getElementById('planner-series-apply');
    const isSeriesBlock = !!(block.id && block.series_id);
    plannerRepeatSnapshot = null;
    // Việc thuộc chuỗi: ô Lặp lại cũng có (đổi kiểu/số tuần lặp TỪ ô này trở đi) nhưng ẩn tới khi đọc xong luật hiện tại của chuỗi
    if (repeatBox) { repeatBox.hidden = isSeriesBlock; repeatBox.classList.remove('is-collapsed'); }
    const repeatSummary = document.getElementById('planner-repeat-summary');
    if (repeatSummary) repeatSummary.hidden = true;
    if (seriesApply) seriesApply.hidden = !(block.id && block.series_id);
    /** @type {HTMLInputElement} */ (document.getElementById('planner-apply-series')).checked = false;
    document.querySelectorAll('#planner-repeat-mode button').forEach(b => b.classList.toggle('active', /** @type {HTMLElement} */ (b).dataset.mode === 'none'));
    document.querySelectorAll('#planner-repeat-days button').forEach(b => b.classList.remove('active'));
    plannerSyncRepeatUi('none');
    const repeatHint = document.getElementById('planner-repeat-hint');
    if (repeatHint) repeatHint.hidden = true;
    const weeksSel = /** @type {HTMLSelectElement | null} */ (document.getElementById('planner-repeat-weeks'));
    if (weeksSel) { const keepOpt = weeksSel.querySelector('option[value="keep"]'); if (keepOpt) keepOpt.remove(); weeksSel.value = '4'; }
    if (isSeriesBlock) {
        plannerLoadSeriesInfo(block.series_id).then(info => {
            if (plannerEditingDraft !== block || !info) return; // đã đóng/mở việc khác, hoặc không đọc được luật -> giữ nguyên (ẩn ô lặp)
            if (plannerApplySeriesRepeatUi(info) && repeatBox) {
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
            }
        });
    }

    colorsWrap.querySelectorAll('.planner-color-swatch').forEach(sw => {
        sw.classList.toggle('active', /** @type {HTMLElement} */ (sw).dataset.color.toLowerCase() === (block.color || '').toLowerCase());
    });

    // MỤC 3: hiện đúng mức ưu tiên đã lưu (mặc định "Bình thường" nếu là việc mới/chưa từng set)
    const priorityWrap = document.getElementById('planner-editor-priority');
    if (priorityWrap) {
        const targetPriority = block.priority || 'normal';
        priorityWrap.querySelectorAll('.priority-btn').forEach(btn => {
            btn.classList.toggle('active', /** @type {HTMLElement} */ (btn).dataset.priority === targetPriority);
        });
    }

    // Đưa popup ra thẳng <body>: nằm trong .main-glass-dashboard (có backdrop-filter) thì position:fixed bị tính theo khung đó
    // và bị overflow:hidden cắt mất trên màn hình nhỏ.
    if (editor.parentElement !== document.body) document.body.appendChild(editor);
    editor.classList.remove('hidden');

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
    const popW = /** @type {HTMLElement} */ (inner).offsetWidth || 250;
    // Giới hạn chiều cao theo khung thật (popup dài hơn thì CUỘN được bên trong) RỒI mới đo, để kẹp vị trí đúng với chiều cao cuối cùng.
    /** @type {HTMLElement} */ (inner).style.maxHeight = plannerEditorMaxHeight(cRect, pad) + 'px';
    const popH = /** @type {HTMLElement} */ (inner).offsetHeight || 300;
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
    /** @type {HTMLElement} */ (inner).style.left = x + 'px';
    /** @type {HTMLElement} */ (inner).style.top = y + 'px';

    setTimeout(() => titleInput.focus(), 60);
    setTimeout(() => document.addEventListener('pointerdown', onOutsidePlannerEditorClick), 0);
}

// Chiều cao tối đa của popup: bằng khung nhìn thật (.main-glass-dashboard) trừ lề; ở dạng bottom-sheet trên điện thoại (khớp
// @media max-width 850px bên CSS) còn trừ chỗ thanh điều hướng dưới (80px + vùng an toàn iPhone).
function plannerViewportRect() {
    return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}
function plannerEditorMaxHeight(cRect, pad) {
    const sheet = !!(window.matchMedia && window.matchMedia('(max-width: 850px)').matches);
    return Math.max(220, cRect.height - pad * 2 - (sheet ? 80 + 34 : 0));
}

// Gọi mỗi khi nội dung popup đổi chiều cao SAU khi đã mở (bung/thu ô lặp, chọn "Theo thứ"...): cập nhật max-height và kéo popup
// lên nếu phần dưới đang tràn ra ngoài khung (bottom-sheet tự mọc lên trên nên không cần).
function plannerFitEditor() {
    const inner = /** @type {HTMLElement | null} */ (document.querySelector('#planner-editor .planner-editor-inner'));
    if (!inner) return;
    const cRect = plannerViewportRect();
    const pad = 12;
    inner.style.maxHeight = plannerEditorMaxHeight(cRect, pad) + 'px';
    const top = parseFloat(inner.style.top);
    if (!Number.isNaN(top)) inner.style.top = Math.max(pad, Math.min(cRect.height - inner.offsetHeight - pad, top)) + 'px';
}

// Hiện/ẩn hàng chọn thứ + số tuần theo chế độ lặp; "Theo thứ" mà chưa chọn thứ nào -> mặc định thứ của ngày đang chọn
function plannerSyncRepeatUi(mode) {
    const days = document.getElementById('planner-repeat-days');
    const weeks = document.getElementById('planner-repeat-weeks-row');
    if (days) days.hidden = mode !== 'weekly';
    if (weeks) weeks.hidden = mode === 'none';
    if (mode === 'weekly' && days && !days.querySelector('button.active')) {
        const d = parseLocalDateStr(/** @type {HTMLInputElement} */ (document.getElementById('planner-editor-date')).value) || new Date();
        const btn = days.querySelector(`button[data-dow="${d.getDay() === 0 ? 7 : d.getDay()}"]`);
        if (btn) btn.classList.add('active');
    }
}

// Theo lựa chọn "Lặp lại" trong popup: dates = các ngày sẽ có việc (chỉ để chọn tuần hiển thị; 1 phần tử = không lặp),
// rule = 'daily' | 'weekly:1,3,5', until = ngày cuối của chuỗi (null = "Đến khi tôi đổi").
// Database chỉ lưu 1 dòng plan_series cho cả chuỗi, không tạo từng ngày.
function plannerRepeatDatesFor(startStr) {
    const none = { dates: [startStr], rule: null, until: null };
    const modeBtn = document.querySelector('#planner-repeat-mode button.active');
    const mode = modeBtn ? /** @type {HTMLElement} */ (modeBtn).dataset.mode : 'none';
    if (mode === 'none') return none;
    const weekdays = [...document.querySelectorAll('#planner-repeat-days button.active')].map(b => Number(/** @type {HTMLElement} */ (b).dataset.dow));
    const weeksVal = /** @type {HTMLSelectElement} */ (document.getElementById('planner-repeat-weeks')).value;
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
let plannerRepeatSnapshot = null; // luật của chuỗi lúc mở popup (để biết người dùng có đổi gì không); null = không phải việc thuộc chuỗi
/** @type {Map<string, { repeat_rule: string, end_date: string | null }>} */
const _plannerSeriesInfoCache = new Map();

// Luật hiện tại của chuỗi (view chỉ cho luật ở ngày bung ra, không đáng tin với ô đã sửa riêng) -> đọc thẳng plan_series.
async function plannerLoadSeriesInfo(seriesId) {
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

// Điền ô Lặp lại theo luật hiện tại của chuỗi và ghi nhớ làm mốc so sánh. Trả false nếu luật không đọc được.
function plannerApplySeriesRepeatUi(info) {
    const rule = parseRepeatRule(info.repeat_rule);
    const sel = /** @type {HTMLSelectElement | null} */ (document.getElementById('planner-repeat-weeks'));
    if (!rule || !sel) return false;
    const days = rule.mode === 'weekly' ? rule.weekdays : [];
    document.querySelectorAll('#planner-repeat-mode button').forEach(b => b.classList.toggle('active', /** @type {HTMLElement} */ (b).dataset.mode === rule.mode));
    document.querySelectorAll('#planner-repeat-days button').forEach(b => b.classList.toggle('active', days.includes(Number(/** @type {HTMLElement} */ (b).dataset.dow))));
    plannerSyncRepeatUi(rule.mode);
    const old = sel.querySelector('option[value="keep"]');
    if (old) old.remove();
    if (info.end_date) {
        const e = String(info.end_date);
        sel.insertBefore(new Option(`Giữ nguyên (đến ${e.slice(8, 10)}/${e.slice(5, 7)})`, 'keep'), sel.firstChild);
        sel.value = 'keep';
    } else {
        sel.value = 'forever';
    }
    plannerRepeatSnapshot = { mode: rule.mode, days: [...days].sort((a, b) => a - b).join(','), weeks: sel.value, endDate: info.end_date ? String(info.end_date) : null };
    return true;
}

// "Hằng ngày · đến khi tôi đổi" / "T2, T4 · đến 15/01"
function plannerDescribeRepeat(info) {
    const rule = parseRepeatRule(info.repeat_rule);
    if (!rule) return '';
    const names = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    const what = (rule.mode === 'daily' || rule.weekdays.length === 7) ? 'Hằng ngày' : rule.weekdays.map(d => names[d]).join(', ');
    const e = info.end_date ? String(info.end_date) : '';
    return `${what} · ${e ? 'đến ' + e.slice(8, 10) + '/' + e.slice(5, 7) : 'đến khi tôi đổi'}`;
}

// Đã đổi kiểu lặp thì ô "Áp dụng cho các lần lặp sau" vô nghĩa (chuỗi mới đã mang luôn phần sửa) -> ẩn cho gọn.
function plannerSyncSeriesApply() {
    const apply = document.getElementById('planner-series-apply');
    const d = plannerEditingDraft;
    if (!apply || !d || !(d.id && d.series_id)) return;
    apply.hidden = plannerSeriesRepeatChanged();
    if (apply.hidden) /** @type {HTMLInputElement} */ (document.getElementById('planner-apply-series')).checked = false;
}

// Người dùng có đổi kiểu lặp (chế độ / các thứ / số tuần) so với luật lúc mở popup không?
function plannerSeriesRepeatChanged() {
    const snap = plannerRepeatSnapshot;
    if (!snap) return false;
    const modeBtn = document.querySelector('#planner-repeat-mode button.active');
    const mode = modeBtn ? /** @type {HTMLElement} */ (modeBtn).dataset.mode : 'none';
    const days = [...document.querySelectorAll('#planner-repeat-days button.active')].map(b => Number(/** @type {HTMLElement} */ (b).dataset.dow)).sort((a, b) => a - b).join(',');
    const weeks = /** @type {HTMLSelectElement} */ (document.getElementById('planner-repeat-weeks')).value;
    if (mode !== snap.mode) return true;
    if (mode === 'none') return false;
    return (mode === 'weekly' && days !== snap.days) || weeks !== snap.weeks;
}

// rep = kết quả plannerRepeatDatesFor() tính từ ô đang sửa. Thứ tự an toàn: tạo chuỗi mới -> gắn ô này sang chuỗi mới ->
// cắt chuỗi cũ; bước nào lỗi thì hoàn lại các bước trước để không mất việc.
async function plannerReSeries(draft, newDate, fields, rep) {
    const oldSeries = draft.series_id;
    const newSeries = rep.rule ? plannerNewSeriesId() : null; // null = không lặp nữa: ô này thành việc đơn lẻ
    const fail = (err) => {
        console.error('[Planner] Lỗi đổi kiểu lặp:', err && err.message);
        if (typeof showAlert === 'function') showAlert('Không đổi được kiểu lặp. Vui lòng thử lại.', 'Lỗi kết nối');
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
    plannerNeedScrollNow = false;
    await loadPlannerBlocks();
    checkUpcomingPlannerNotifications();
}

async function plannerInsertSeries(seriesId, startStr, rule, until, fields) {
    const res = await sbClient.from('plan_series').insert([{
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

function plannerParseHM(value) {
    if (!value) return null;
    const [h, m] = value.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
}

function onOutsidePlannerEditorClick(e) {
    const editor = document.getElementById('planner-editor');
    if (!editor || editor.classList.contains('hidden')) return;
    if (editor.contains(e.target)) return;
    savePlannerEditor();
}

function closePlannerEditor() {
    const editor = document.getElementById('planner-editor');
    if (!editor) return;
    editor.classList.add('hidden');
    document.removeEventListener('pointerdown', onOutsidePlannerEditorClick);
    plannerEditingDraft = null;
}

// Tuần cần hiện sau khi tạo chuỗi lặp: nếu tuần của ngày bắt đầu chỉ có 1 lần lặp (vd bắt đầu vào Chủ nhật) thì nhảy sang
// tuần của lần lặp kế tiếp để thấy ngay việc lặp trải ra các ngày, thay vì trông như "không có gì xảy ra".
function plannerWeekTargetForSeries(startStr, dates) {
    const wkStart = plannerGetMonday(parseLocalDateStr(startStr) || new Date());
    const wkEndStr = fmtLocalDate(new Date(wkStart.getFullYear(), wkStart.getMonth(), wkStart.getDate() + 6));
    const inWeek = dates.filter(d => d <= wkEndStr).length;
    return inWeek <= 1 && dates.length > 1 ? dates[1] : startStr;
}

async function savePlannerEditor() {
    if (!plannerEditingDraft) return;
    const titleInput = document.getElementById('planner-editor-title');
    const startInput = document.getElementById('planner-editor-start');
    const endInput = document.getElementById('planner-editor-end');
    const colorsWrap = document.getElementById('planner-editor-colors');
    const priorityWrap = document.getElementById('planner-editor-priority');
    const activeSwatch = colorsWrap.querySelector('.planner-color-swatch.active');
    const activePriorityBtn = priorityWrap ? priorityWrap.querySelector('.priority-btn.active') : null;
    const title = /** @type {HTMLInputElement} */ (titleInput).value.trim();
    const color = activeSwatch ? /** @type {HTMLElement} */ (activeSwatch).dataset.color : plannerEditingDraft.color;
    const priority = activePriorityBtn ? /** @type {HTMLElement} */ (activePriorityBtn).dataset.priority : (plannerEditingDraft.priority || 'normal');
    const draft = plannerEditingDraft;
    const remindVal = /** @type {HTMLSelectElement} */ (document.getElementById('planner-editor-remind')).value;
    const notify_lead_min = remindVal === '' ? null : Number(remindVal); // null = theo cài đặt chung
    const remindChanged = notify_lead_min !== (draft.notify_lead_min ?? null);
    // Đọc trước khi đóng popup; null = chưa đọc được mốc cũ -> không ghi đè
    let extra = draft.extraLoaded ? plannerExtraBoxes().filter((b) => b.checked).map((b) => Number(b.value)) : null;
    const extraChanged = !!extra && String(extra) !== String(draft.extraMins);
    const dateInput = document.getElementById('planner-editor-date');
    const newDate = (dateInput && /^\d{4}-\d{2}-\d{2}$/.test(/** @type {HTMLInputElement} */ (dateInput).value)) ? /** @type {HTMLInputElement} */ (dateInput).value : draft.dateStr;
    const dateChanged = newDate !== draft.dateStr;

    if (dateChanged && plannerIsPastDate(newDate)) {
        // Ngày cũ -> trả ô ngày về giá trị hợp lệ, nháy đỏ, GIỮ popup mở để người dùng chọn lại
        const safeDate = draft.id ? draft.dateStr : fmtLocalDate(new Date());
        if (dateInput) {
            /** @type {HTMLInputElement} */ (dateInput).value = safeDate;
            dateInput.classList.add('is-invalid');
            setTimeout(() => dateInput.classList.remove('is-invalid'), 900);
            dateInput.title = 'Không thể chuyển việc về ngày đã qua';
        }
        return;
    }

    // Đọc giờ người dùng tự gõ — nếu bỏ trống hoặc sai thì giữ nguyên giờ cũ của khối
    let start = plannerParseHM(/** @type {HTMLInputElement} */ (startInput).value);
    let end = plannerParseHM(/** @type {HTMLInputElement} */ (endInput).value);
    if (start === null) start = draft.start_min;
    if (end === null) end = draft.end_min;
    start = Math.max(0, Math.min(1439, start));
    end = Math.max(0, Math.min(1440, end));
    if (end - start < PLANNER_MIN_DURATION) end = Math.min(1440, start + PLANNER_MIN_DURATION);

    // Việc thuộc chuỗi mà người dùng đổi kiểu lặp: chụp lựa chọn TRƯỚC khi đóng popup (ô lặp tính từ ngày của ô này)
    const seriesRepeat = (draft.id && draft.series_id && plannerSeriesRepeatChanged()) ? plannerRepeatDatesFor(newDate) : null;

    // Chụp các ô còn lại TRƯỚC khi đóng popup: trong lúc đang lưu, người dùng có thể mở việc khác và popup bị đặt lại
    const applySeries = /** @type {HTMLInputElement} */ (document.getElementById('planner-apply-series')).checked;
    const convertRepeat = (draft.id && !draft.series_id) ? plannerRepeatDatesFor(newDate) : null;

    closePlannerEditor();

    if (!title && !draft.id) return; // tạo mới nhưng không đặt tên -> bỏ qua, không lưu khối rỗng

    if (draft.id) {
        const local = (plannerBlocksByDate[draft.dateStr] || []).find(b => b.id === draft.id);
        if (local) { local.title = title; local.color = color; local.start_min = start; local.end_min = end; local.priority = priority; local.notify_lead_min = notify_lead_min; }
        if (dateChanged && local) { // đổi sang ngày khác -> dời khối sang mảng của ngày mới (nếu ngày đó đang hiện)
            plannerBlocksByDate[draft.dateStr] = (plannerBlocksByDate[draft.dateStr] || []).filter(b => b.id !== draft.id);
            if (plannerBlocksByDate[newDate]) plannerBlocksByDate[newDate].push(local);
        }
        renderPlannerBlocks();
        const updatePayload = { title, color, start_min: start, end_min: end, priority, notify_lead_min };
        if (dateChanged) updatePayload.plan_date = newDate;
        const { error } = await plannerPlanUpdate(draft.id, updatePayload);
        if (error) {
            console.error('[Planner] Lỗi lưu việc:', error.message);
            if (typeof showAlert === 'function') showAlert('Không lưu được việc này. Đang tải lại dữ liệu.', 'Lỗi kết nối');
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
                if (typeof showAlert === 'function') showAlert('Đã lưu việc này nhưng chưa cập nhật được các lần lặp sau.', 'Lỗi kết nối');
            }
            loadPlannerBlocks();
        }
        if (!draft.series_id) { // việc đơn lẻ được đặt lặp: biến nó thành lần đầu của 1 chuỗi mới + tạo các lần lặp sau
            const { dates: repDates, rule: repRule, until: repUntil } = convertRepeat;
            if (repDates.length > 1 && repRule) {
                const seriesId = plannerNewSeriesId();
                // việc đã có sẵn thành lần đầu của chuỗi (dòng thật, nên giữ nguyên trạng thái xong/báo), các ngày sau do luật tự bung ra
                const { error: headErr } = await sbClient.from('daily_plans').update({ series_id: seriesId }).eq('id', draft.id).eq('user_id', currentUser.id);
                const { error: repErr } = headErr ? { error: headErr } : await plannerInsertSeries(seriesId, newDate, repRule, repUntil, { title, start, end, color, priority, notify_lead_min, extra });
                if (repErr) {
                    console.error('[Planner] Lỗi tạo việc lặp lại:', repErr.message);
                    if (!headErr) await sbClient.from('daily_plans').update({ series_id: null }).eq('id', draft.id).eq('user_id', currentUser.id);
                    if (typeof showAlert === 'function') showAlert('Không tạo được việc lặp lại. Vui lòng thử lại.', 'Lỗi kết nối');
                    loadPlannerBlocks();
                    return;
                }
                plannerNeedScrollNow = false;
                await plannerShowWeekOf(plannerWeekTargetForSeries(newDate, repDates));
                checkUpcomingPlannerNotifications();
                return;
            }
        }
        if (dateChanged || remindChanged || start !== draft.start_min) plannerClearNotifiedFor(draft.dateStr, draft.id); // chỉ khi giờ/ngày đổi mới cho báo lại
        if (dateChanged && !plannerBlocksByDate[newDate]) await plannerShowWeekOf(newDate); // ngày mới ngoài tuần đang xem -> nhảy tới đó
    } else {
        const { dates: repeatDates, rule: repeatRule, until: repeatUntil } = plannerRepeatDatesFor(newDate);
        if (repeatDates.length > 1 && repeatRule) {
            const seriesId = plannerNewSeriesId();
            const { error: repErr } = await plannerInsertSeries(seriesId, newDate, repeatRule, repeatUntil, { title, start, end, color, priority, notify_lead_min, extra });
            if (repErr) {
                console.error('[Planner] Lỗi tạo việc lặp lại:', repErr.message);
                if (typeof showAlert === 'function') showAlert('Không tạo được việc lặp lại. Vui lòng thử lại.', 'Lỗi kết nối');
                return;
            }
            plannerNeedScrollNow = false;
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
            if (typeof showAlert === 'function') showAlert('Không tạo được việc mới. Vui lòng thử lại.', 'Lỗi kết nối');
            return;
        }
        if (!plannerBlocksByDate[newDate]) {
            // Ngày được chọn nằm ngoài tuần đang xem -> chuyển tới đúng tuần đó để thấy việc vừa tạo
            plannerNeedScrollNow = false;
            await plannerShowWeekOf(newDate);
            plannerScrollToMinute(start, { smooth: false });
        } else {
            plannerBlocksByDate[newDate].push({ id: data.id, title: data.title, start_min: data.start_min, end_min: data.end_min, color: data.color, priority: data.priority || 'normal', notify_lead_min: data.notify_lead_min, is_done: !!data.is_done });
            renderPlannerBlocks();
            plannerScrollToMinute(start, { ifHidden: true, smooth: true });
        }
    }
    checkUpcomingPlannerNotifications(); // báo ngay nếu việc vừa lưu đã lọt sẵn khung nhắc 5 phút
}


async function deletePlannerEditorBlock() {
    if (!plannerEditingDraft || !plannerEditingDraft.id) { closePlannerEditor(); return; }
    const id = plannerEditingDraft.id;
    const dateStr = plannerEditingDraft.dateStr;
    const seriesId = plannerEditingDraft.series_id;
    const deleteFollowing = !!seriesId && /** @type {HTMLInputElement} */ (document.getElementById('planner-apply-series')).checked;
    closePlannerEditor();

    if (deleteFollowing) { // xoá việc này + mọi lần lặp sau nó (các lần đã qua giữ nguyên làm lịch sử)
        const { error: seriesErr } = await sbClient.rpc('plan_series_stop', { p_series: seriesId, p_from: dateStr });
        if (seriesErr) {
            console.error('[Planner] Lỗi xóa chuỗi lặp:', seriesErr.message);
            if (typeof showAlert === 'function') showAlert('Không xóa được các lần lặp. Đang tải lại dữ liệu.', 'Lỗi kết nối');
        }
        loadPlannerBlocks();
        return;
    }

    if (plannerBlocksByDate[dateStr]) {
        plannerBlocksByDate[dateStr] = plannerBlocksByDate[dateStr].filter(b => b.id !== id);
    }
    renderPlannerBlocks();
    const { error } = await plannerPlanDelete(id);
    if (error) {
        console.error('[Planner] Lỗi xóa việc:', error.message);
        if (typeof showAlert === 'function') showAlert('Không xóa được việc này. Đang tải lại dữ liệu.', 'Lỗi kết nối');
        loadPlannerBlocks();
    }
}