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

    let vy = 0;
    if (clientY < rect.top + PLANNER_EDGE_ZONE) {
        vy = -PLANNER_MAX_SCROLL_SPD * (1 - Math.max(0, clientY - rect.top) / PLANNER_EDGE_ZONE);
    } else if (clientY > rect.bottom - PLANNER_EDGE_ZONE) {
        vy = PLANNER_MAX_SCROLL_SPD * (1 - Math.max(0, rect.bottom - clientY) / PLANNER_EDGE_ZONE);
    }
    let vx = 0;
    if (clientX < rect.left + PLANNER_EDGE_ZONE) {
        vx = -PLANNER_MAX_SCROLL_SPD * (1 - Math.max(0, clientX - rect.left) / PLANNER_EDGE_ZONE);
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

// ---- Tạo khối mới: kéo (hoặc chạm giữ + vuốt) trên 1 cột ngày trống ----
function onPlannerTracksPointerDown(e) {
    if (e.target.closest('.planner-block')) return; // đã có handler riêng cho khối đang tồn tại
    if (e.button !== undefined && e.button !== 0) return;
    const col = e.target.closest('.planner-day-col');
    if (!col) return;
    if (plannerIsPastDate(col.dataset.date)) return; // ngày đã qua: không tạo việc mới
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
    positionPlannerBlockEl(tempEl, startMin, initEnd, layoutSelf.col, layoutSelf.totalCols);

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
    positionPlannerBlockEl(plannerDrag.el, start, end, layoutSelf.col, layoutSelf.totalCols);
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
function onPlannerBlockPointerDown(e, blockId, dateStr, mode) {
    e.stopPropagation();
    e.preventDefault();
    const block = (plannerBlocksByDate[dateStr] || []).find(b => b.id === blockId);
    if (!block) return;
    const col = document.getElementById(`planner-col-${plannerWeekDates().findIndex(d => fmtLocalDate(d) === dateStr)}`);
    if (!col) return;
    const rect = col.getBoundingClientRect();
    const el = col.querySelector(`.planner-block[data-id="${blockId}"]`);
    if (!el) return;

    plannerDrag = {
        mode, col, currentCol: col, el, blockId, dateStr, currentDateStr: dateStr,
        originStart: block.start_min, originEnd: block.end_min,
        pointerStartMin: plannerPxToMin(e.clientY - rect.top),
        moved: false, lastClientX: e.clientX, lastClientY: e.clientY
    };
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
    positionPlannerBlockEl(plannerDrag.el, start, end, layoutSelf.col, layoutSelf.totalCols);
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

    if (!moved) {
        // Không kéo -> xem như bấm vào khối để mở popover chỉnh sửa
        plannerDrag = null;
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

    const { error } = await sbClient.from('daily_plans')
        .update(updatePayload)
        .eq('id', blockId)
        .eq('user_id', currentUser.id);
    if (error) {
        console.error('[Planner] Lỗi cập nhật việc:', error.message);
        if (typeof showAlert === 'function') showAlert('Không lưu được thay đổi giờ/ngày của việc này. Đang tải lại dữ liệu.', 'Lỗi kết nối');
        loadPlannerBlocks(); // đồng bộ lại với dữ liệu thật thay vì để giao diện lệch DB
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

    // Lặp lại: hiện cho việc mới và việc đơn lẻ; việc đã thuộc 1 chuỗi thì hiện ô "áp dụng cho các lần lặp sau"
    const repeatBox = document.getElementById('planner-editor-repeat');
    const seriesApply = document.getElementById('planner-series-apply');
    if (repeatBox) repeatBox.hidden = !!(block.id && block.series_id); // việc đã thuộc 1 chuỗi thì ẩn; việc đơn lẻ (kể cả đã có sẵn) vẫn cho đặt lặp
    if (seriesApply) seriesApply.hidden = !(block.id && block.series_id);
    /** @type {HTMLInputElement} */ (document.getElementById('planner-apply-series')).checked = false;
    document.querySelectorAll('#planner-repeat-mode button').forEach(b => b.classList.toggle('active', /** @type {HTMLElement} */ (b).dataset.mode === 'none'));
    document.querySelectorAll('#planner-repeat-days button').forEach(b => b.classList.remove('active'));
    plannerSyncRepeatUi('none');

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
    const containingEl = document.querySelector('.main-glass-dashboard') || document.body;
    const cRect = containingEl.getBoundingClientRect();

    const pad = 12;
    const popW = /** @type {HTMLElement} */ (inner).offsetWidth || 250;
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

// Danh sách ngày cần tạo theo lựa chọn "Lặp lại" trong popup (chỉ có 1 phần tử = không lặp)
function plannerRepeatDatesFor(startStr) {
    const modeBtn = document.querySelector('#planner-repeat-mode button.active');
    const mode = modeBtn ? /** @type {HTMLElement} */ (modeBtn).dataset.mode : 'none';
    if (mode === 'none') return { dates: [startStr], rule: null };
    const weekdays = [...document.querySelectorAll('#planner-repeat-days button.active')].map(b => Number(/** @type {HTMLElement} */ (b).dataset.dow));
    const weeksVal = /** @type {HTMLSelectElement} */ (document.getElementById('planner-repeat-weeks')).value;
    if (weeksVal === 'forever') { // "Đến khi tôi đổi": tạo trước PLANNER_OPEN_AHEAD_DAYS ngày, phần sau app tự nối thêm
        const start = parseLocalDateStr(startStr);
        const until = start ? fmtLocalDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + PLANNER_OPEN_AHEAD_DAYS)) : startStr;
        const dates = repeatDatesBetween(startStr, until, mode, weekdays);
        return dates.length ? { dates, rule: formatRepeatRule(mode, weekdays) } : { dates: [startStr], rule: null };
    }
    const dates = expandRepeatDates(startStr, mode, weekdays, Number(weeksVal));
    return { dates: dates.length ? dates : [startStr], rule: null };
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

    closePlannerEditor();

    if (!title && !draft.id) return; // tạo mới nhưng không đặt tên -> bỏ qua, không lưu khối rỗng

    if (draft.id) {
        const local = (plannerBlocksByDate[draft.dateStr] || []).find(b => b.id === draft.id);
        if (local) { local.title = title; local.color = color; local.start_min = start; local.end_min = end; local.priority = priority; }
        if (dateChanged && local) { // đổi sang ngày khác -> dời khối sang mảng của ngày mới (nếu ngày đó đang hiện)
            plannerBlocksByDate[draft.dateStr] = (plannerBlocksByDate[draft.dateStr] || []).filter(b => b.id !== draft.id);
            if (plannerBlocksByDate[newDate]) plannerBlocksByDate[newDate].push(local);
        }
        renderPlannerBlocks();
        const updatePayload = { title, color, start_min: start, end_min: end, priority };
        if (dateChanged) updatePayload.plan_date = newDate;
        const { error } = await sbClient.from('daily_plans').update(updatePayload).eq('id', draft.id).eq('user_id', currentUser.id);
        if (error) {
            console.error('[Planner] Lỗi lưu việc:', error.message);
            if (typeof showAlert === 'function') showAlert('Không lưu được việc này. Đang tải lại dữ liệu.', 'Lỗi kết nối');
            loadPlannerBlocks();
            return;
        }
        if (draft.series_id && /** @type {HTMLInputElement} */ (document.getElementById('planner-apply-series')).checked) {
            // Áp thay đổi (tên/màu/giờ/mức ưu tiên — KHÔNG đổi ngày) cho mọi lần lặp SAU việc này; trigger DB tự reset cờ báo nếu giờ đổi
            const { error: seriesErr } = await sbClient.from('daily_plans')
                .update({ title, color, start_min: start, end_min: end, priority })
                .eq('series_id', draft.series_id).eq('user_id', currentUser.id).gt('plan_date', draft.dateStr);
            if (seriesErr) {
                console.error('[Planner] Lỗi cập nhật các lần lặp sau:', seriesErr.message);
                if (typeof showAlert === 'function') showAlert('Đã lưu việc này nhưng chưa cập nhật được các lần lặp sau.', 'Lỗi kết nối');
            }
            loadPlannerBlocks();
        }
        if (!draft.series_id) { // việc đơn lẻ được đặt lặp: biến nó thành lần đầu của 1 chuỗi mới + tạo các lần lặp sau
            const { dates: repDates, rule: repRule } = plannerRepeatDatesFor(newDate);
            if (repDates.length > 1) {
                const seriesId = plannerNewSeriesId();
                const head = { series_id: seriesId };
                if (repRule) head.repeat_rule = repRule;
                const { error: headErr } = await sbClient.from('daily_plans').update(head).eq('id', draft.id).eq('user_id', currentUser.id);
                const rows = repDates.filter(d => d !== newDate).map(d => {
                    const row = { user_id: currentUser.id, plan_date: d, title, start_min: start, end_min: end, color, priority, series_id: seriesId };
                    if (repRule) row.repeat_rule = repRule;
                    return row;
                });
                const { error: repErr } = headErr ? { error: headErr } : await sbClient.from('daily_plans').insert(rows);
                if (repErr) {
                    console.error('[Planner] Lỗi tạo việc lặp lại:', repErr.message);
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
        if (dateChanged || start !== draft.start_min) plannerClearNotifiedFor(draft.dateStr, draft.id); // chỉ khi giờ/ngày đổi mới cho báo lại
        if (dateChanged && !plannerBlocksByDate[newDate]) await plannerShowWeekOf(newDate); // ngày mới ngoài tuần đang xem -> nhảy tới đó
    } else {
        const { dates: repeatDates, rule: repeatRule } = plannerRepeatDatesFor(newDate);
        if (repeatDates.length > 1) {
            const seriesId = plannerNewSeriesId();
            const rows = repeatDates.map(d => {
                const row = { user_id: currentUser.id, plan_date: d, title, start_min: start, end_min: end, color, priority, series_id: seriesId };
                if (repeatRule) row.repeat_rule = repeatRule; // chuỗi "Đến khi tôi đổi" (cần cột repeat_rule, xem supabase/planner_repeat_forever.sql)
                return row;
            });
            const { error: repErr } = await sbClient.from('daily_plans').insert(rows);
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
            start_min: start, end_min: end, color, priority
        }]).select().single();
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
            plannerBlocksByDate[newDate].push({ id: data.id, title: data.title, start_min: data.start_min, end_min: data.end_min, color: data.color, priority: data.priority || 'normal', is_done: !!data.is_done });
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
        const { error: seriesErr } = await sbClient.from('daily_plans').delete()
            .eq('series_id', seriesId).eq('user_id', currentUser.id).gte('plan_date', dateStr);
        if (seriesErr) {
            console.error('[Planner] Lỗi xóa chuỗi lặp:', seriesErr.message);
            if (typeof showAlert === 'function') showAlert('Không xóa được các lần lặp. Đang tải lại dữ liệu.', 'Lỗi kết nối');
        } else {
            // Chuỗi "Đến khi tôi đổi" phải dừng hẳn: bỏ repeat_rule ở các lần đã qua, nếu không app sẽ tự nối thêm lại.
            // (Lỗi ở đây — vd chưa có cột repeat_rule — là bình thường với chuỗi hữu hạn nên bỏ qua.)
            await sbClient.from('daily_plans').update({ repeat_rule: null }).eq('series_id', seriesId).eq('user_id', currentUser.id);
        }
        loadPlannerBlocks();
        return;
    }

    if (plannerBlocksByDate[dateStr]) {
        plannerBlocksByDate[dateStr] = plannerBlocksByDate[dateStr].filter(b => b.id !== id);
    }
    renderPlannerBlocks();
    const { error } = await sbClient.from('daily_plans').delete().eq('id', id).eq('user_id', currentUser.id);
    if (error) {
        console.error('[Planner] Lỗi xóa việc:', error.message);
        if (typeof showAlert === 'function') showAlert('Không xóa được việc này. Đang tải lại dữ liệu.', 'Lỗi kết nối');
        loadPlannerBlocks();
    }
}