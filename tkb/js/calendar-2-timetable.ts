// @ts-check
import { weekSlideIn, MAX_SEMESTER_WEEKS, byId, SGU_PERIOD_COUNT, isSubjectActiveInWeek, fmtDM, dayLabelVN, buildSubjectColorMap, getSavedSubjectColors, sguPeriodStartText, baseSubjectKey, escapeHtml, baseSubjectLabel, sguPeriodStartMin, sguPeriodEndMin } from '../../core/shared';
import { tkbState } from './calendar-0-state';
import { initWeekSelector } from './calendar-1b-tabs-week';
// ===== calendar-2-timetable.js (vẽ bảng TKB) — phần popup môn học nằm ở calendar-2b-subject-modal.js =====
// Phần 2 của calendar.js. Nạp SAU calendar-1b-tabs-week.js.
// Nội dung: tô màu tự động thanh sticky và renderTimetable().
// Popup môn học, ghi chú/công việc, thùng rác, priority picker nằm ở calendar-2b-subject-modal.js.

function hexToRgba(hex: string, alpha: number) {
    // alpha 0.1: 0.32 vẫn còn rõ quá theo phản hồi thực tế -> hạ tiếp xuống rất nhẹ, chỉ đủ
    // ánh sắc màu thẻ lên thanh sticky một chút chứ không tạo thành mảng màu rõ rệt.
    hex = (hex || '').trim().replace('#', '');
    if (hex.length === 3) hex = hex.split('').map((c: any) => c + c).join('');
    const num = parseInt(hex, 16);
    // FIX BUG "THANH BLUR MÀU TÍM DÙ NỀN ĐANG ĐEN": trước đây cột nào KHÔNG có thẻ môn học ngay
    // dưới (ô trống) thì rơi vào nhánh fallback "tím nền mặc định app" (rgba(94,23,235,...)) một
    // cách CỨNG, bất kể nền thật của trang đang là màu/ảnh gì. Với tuần có nhiều ô trống (như ảnh
    // thực tế), phần lớn dải gradient của thanh sticky bị áp màu tím giả này, khiến nó nhìn tím rõ
    // rệt dù nền thật đang đen (hoặc trắng ở light mode, hoặc ảnh tuỳ chỉnh). Đổi thành "transparent"
    // — ô trống thì KHÔNG bịa màu, cứ để trong suốt cho nền THẬT phía sau (đen/trắng/ảnh) tự lộ ra
    // qua lớp blur, đúng như yêu cầu "phải lấy theo màu của bg" thay vì luôn ngả tím.
    if (!hex || isNaN(num)) return 'transparent';
    const r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// GIẬT/LAG KHI KÉO NGANG TRÊN MOBILE: updateStickyTint() dùng document.elementFromPoint() để
// "dò" màu thẻ môn đang nằm dưới thanh sticky/cột Tiết — mỗi lần gọi là 1 lần hit-test buộc
// trình duyệt tính lại layout, và trước đây hàm này chạy lại ở MỌI frame lúc kéo (rAF chỉ gộp
// nhiều sự kiện 'scroll' trong CÙNG 1 frame lại, chứ không giới hạn số frame/giây) -> khi kéo
// nhanh liên tục, main thread bị dội hàng chục lần hit-test/giây, gây giật khung hình thấy rõ
// trên máy yếu. Thêm mốc thời gian tối thiểu giữa 2 lần chạy thật sự (~90ms ~ 11 lần/giây) —
// vẫn đủ mượt để mắt thấy màu bám theo cuộn (nhất là đã có transition 0.45s làm mềm), nhưng
// giảm hẳn số lần hit-test. Vẫn đảm bảo có 1 lần chạy CUỐI CÙNG sau khi ngừng kéo (không bị bỏ
// sót vị trí dừng) nhờ set thêm timeout riêng.
let _lastTintRunAt = 0;
const _barTintMemo: any[] = []; // màu tint gần nhất của từng cột Thứ (giữ khi không dò được thẻ)

function updateStickyTint(skipCells?: any) {
    const wrapper = document.getElementById('timetable-wrapper');
    const bar = document.getElementById('sticky-header-bg');
    const table = wrapper && wrapper.querySelector('.timetable-table');
    if (!wrapper || !bar || !table) return;

    const wrapRect = wrapper.getBoundingClientRect();
    if (wrapRect.width === 0 || wrapRect.height === 0) return;

    // elementFromPoint() trả về đúng phần tử TRÊN CÙNG tại toạ độ đó — nếu điểm dò rơi ngay vào
    // vùng chính thanh sticky/th đang che (z-index cao hơn thẻ môn học), nó sẽ trả về CHÍNH thanh
    // sticky đó chứ không "nhìn xuyên" được xuống thẻ môn học phía sau. Tắt tạm pointer-events
    // của các phần tử sticky trong lúc dò, xong bật lại ngay, để elementFromPoint "nhìn xuyên"
    // được đúng xuống thẻ môn học thật sự đang nằm bên dưới.
    const headRow = table.querySelector('thead tr');
    const ths = headRow ? Array.from(headRow.children) : [];
    const firstCells = Array.from(table.querySelectorAll('tbody td:first-child'));
    const toggled = [bar, ...ths, ...firstCells];
    toggled.forEach(el => { (el as HTMLElement).style.pointerEvents = 'none'; });

    try {
        // ---- 1) Thanh "THỨ 2..CN": dò màu từng cột Thứ ----
        // FIX GIẬT MÀU: (a) cột nào đang không có thẻ môn bên dưới thì GIỮ màu lần trước thay vì tụt về
        // "trong suốt" (trước đây điểm dò rơi vào khe hở/ô trống xen kẽ -> màu nhảy qua lại liên tục);
        // (b) màu ghi vào biến --t0..--tN đã khai báo @property <color> trong CSS nên trình duyệt chuyển
        // màu MƯỢT (gradient thuần thì không thể transition, trước đây nó bật/tắt cứng);
        // (c) chỉ ghi khi giá trị thật sự đổi.
        if (ths.length) {
            const sampleY = wrapRect.top + 46; // ngay dưới mép thanh mờ, nơi đỉnh thẻ môn học lộ ra
            // Light mode: lớp trắng nổi hơn lớp đen trên nền tối nên alpha tint thấp hơn dark (0.05 vs 0.1) để nhìn nhẹ tương đương.
            const alpha = document.body.classList.contains('light-mode') ? 0.05 : 0.1;
            const pos: any[] = [];
            ths.forEach((th, i) => {
                const r = th.getBoundingClientRect();
                const cx = Math.min(Math.max(r.left + r.width / 2, wrapRect.left + 1), wrapRect.right - 1);
                const el = (sampleY >= wrapRect.top && sampleY <= wrapRect.bottom) ? document.elementFromPoint(cx, sampleY) : null;
                const cardTd = el ? el.closest('.subject-card-td') : null;
                if (cardTd) {
                    const c1 = (cardTd as HTMLElement).dataset.c1 || getComputedStyle(cardTd).getPropertyValue('--c1');
                    _barTintMemo[i] = hexToRgba(c1, alpha);
                } else if (_barTintMemo[i] === undefined) {
                    _barTintMemo[i] = 'rgba(0, 0, 0, 0)';
                }
                if (bar.style.getPropertyValue('--t' + i) !== _barTintMemo[i]) bar.style.setProperty('--t' + i, _barTintMemo[i]);
                pos.push(`var(--t${i}) ${(((cx - wrapRect.left) / wrapRect.width) * 100).toFixed(1)}%`);
            });
            const grad = `linear-gradient(90deg, ${pos.join(', ')})`;
            if (bar.style.getPropertyValue('--auto-tint') !== grad) bar.style.setProperty('--auto-tint', grad);
        }

        // ---- 2) Cột "Tiết" sticky bên trái (chỉ có tác dụng khi bảng đang cuộn ngang trên mobile) ----
        // FIX nhấp nháy: khi đang cuộn, điểm dò bên phải cột Tiết liên tục rơi vào thẻ/khe hở/ô trống
        // xen kẽ -> màu nhảy 'có màu' <-> 'trong suốt' ~11 lần/giây. Đang cuộn thì GIỮ NGUYÊN màu cũ,
        // chỉ dò lại 1 lần khi cuộn dừng (xem requestTintUpdate).
        if (!skipCells) firstCells.forEach(cell => {
            const r = cell.getBoundingClientRect();
            if (r.bottom < wrapRect.top || r.top > wrapRect.bottom) { (cell as HTMLElement).style.setProperty('--auto-tint-cell', 'rgba(0, 0, 0, 0)'); return; }
            const x = r.right + 8; // nhìn ngay sang nội dung đang cuộn tới ngay sau cột Tiết
            const y = Math.min(Math.max(r.top + r.height / 2, wrapRect.top + 1), wrapRect.bottom - 1);
            const el = document.elementFromPoint(x, y);
            const cardTd = el ? el.closest('.subject-card-td') : null;
            const c1 = cardTd ? ((cardTd as HTMLElement).dataset.c1 || getComputedStyle(cardTd).getPropertyValue('--c1')) : '';
            const next = cardTd ? hexToRgba(c1, document.body.classList.contains('light-mode') ? 0.05 : 0.1) : 'rgba(0, 0, 0, 0)';
            const cellEl = (cell as HTMLElement);
            if (cellEl.style.getPropertyValue('--auto-tint-cell') !== next) cellEl.style.setProperty('--auto-tint-cell', next);
        });
    } finally {
        toggled.forEach(el => { (el as HTMLElement).style.pointerEvents = ''; });
    }
}

let _tintIdleTimer: any = null;
const STICKY_TINT_IDLE_MS = 140;
function requestTintUpdate() {
    // FIX GIẬT MÀU: cả thanh Thứ lẫn cột Tiết chỉ dò lại 1 lần khi cuộn đã dừng ~140ms (mỗi lần cuộn lại
    // thì hẹn lại). Trước đây thanh Thứ dò ~11 lần/giây trong lúc cuộn -> đổi màu liên tục.
    clearTimeout(_tintIdleTimer);
    _tintIdleTimer = setTimeout(() => { _lastTintRunAt = performance.now(); updateStickyTint(false); }, STICKY_TINT_IDLE_MS);
}


// Thẻ môn học của tuần mới trượt vào từ phía bấm tới, lần lượt theo CỘT Thứ (Thứ 2 trước ... Chủ Nhật sau); ngày/tháng
// ở hàng tiêu đề mờ dần. Chỉ animate nội dung bên trong bảng (không đụng thanh Thứ/cột Tiết đang sticky) nên không làm
// lệch hiệu ứng kính mờ. Tuần trống/hết chương trình tự có animation fadeInSlide riêng nên bỏ qua.
export function animateTimetableWeek(dir: any) {
    const container = document.getElementById('timetable-table-container');
    if (!container || !dir) return;
    const cards = container.querySelectorAll('.subject-card-td');
    if (!cards.length) return;
    const heads = Array.from(container.querySelectorAll('thead th')).map(th => {
        const r = th.getBoundingClientRect();
        return r.left + r.width / 2;
    });
    const colOf = (el: Element) => {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        let best = 0;
        heads.forEach((x, i) => { if (Math.abs(x - cx) < Math.abs(heads[best] - cx)) best = i; });
        return Math.max(0, best - 1); // cột 0 là "Tiết"
    };
    const cols = Array.from(cards, colOf); // đo hết TRƯỚC khi animate, tránh trình duyệt tính lại layout sau mỗi thẻ
    weekSlideIn(cards, dir, { dist: 16, stagger: 16, duration: 280, scale: 1, step: (el: Element, i: number) => cols[i] });
    weekSlideIn(container.querySelectorAll('thead .date-sub'), dir, { dist: 0, stagger: 34, duration: 260, step: (el: HTMLElement, i: number) => i });
}

export function renderTimetable() {
    const safeSubjects = tkbState.allLoadedSubjects || [];

    let actualMaxW = 1;
    if (safeSubjects.length > 0) {
        safeSubjects.forEach(sub => {
            if (sub.weeks) {
                for (let i = sub.weeks.length - 1; i >= 0; i--) {
                    if (sub.weeks[i] !== '-' && sub.weeks[i] !== ' ') {
                        if (i + 1 > actualMaxW) actualMaxW = i + 1;
                        break;
                    }
                }
            }
        });
    } else {
        actualMaxW = MAX_SEMESTER_WEEKS; 
    }

    const maxW = actualMaxW < MAX_SEMESTER_WEEKS ? actualMaxW + 1 : actualMaxW;

    // FIX: trước đây chỉ rebuild khi SỐ LƯỢNG tuần (maxW) đổi khác — nếu import TKB mới nhưng
    // tình cờ ra cùng số tuần với TKB cũ (chỉ semesterStartDate đổi), dropdown vẫn giữ nguyên
    // nhãn "Từ dd/mm đến dd/mm" của ngày CŨ dù bảng TKB bên dưới đã hiển thị đúng dữ liệu mới.
    // Nay thêm semesterStartDate vào chữ ký so sánh để rebuild đúng mọi trường hợp.
    const customList = document.getElementById('week-options-list');
    const weekSelectorSig = `${maxW}|${tkbState.semesterStartDate.getTime()}`;
    if (customList && (window._lastWeekSelectorSig !== weekSelectorSig || customList.children.length === 0)) {
        window._lastWeekSelectorSig = weekSelectorSig;
        initWeekSelector(maxW);
    }

    const wrapper = byId('timetable-wrapper'); 
    // FIX: trước đây xoá SẠCH cả wrapper (`wrapper.innerHTML = ''`) mỗi lần render — xoá luôn cả
    // thanh kính mờ cố định (#sticky-header-bg) vừa được tách riêng ra ở trên, làm mất hết tác
    // dụng chống-giật-blur của nó (lại bị tạo mới từ đầu mỗi lần, y hệt bug cũ). Giờ chỉ xoá đúng
    // phần nội dung bảng bên trong #timetable-table-container, không đụng gì đến thanh mờ nữa.
    const tableContainer = byId('timetable-table-container');
    const stickyBarEl = document.getElementById('sticky-header-bg');
    tableContainer.innerHTML = '';

    if (safeSubjects.length === 0) {
        if (stickyBarEl) stickyBarEl.style.display = 'none'; // không có bảng -> ẩn thanh mờ (không có gì để "dính" phía trên)
        tableContainer.innerHTML = '<div class="empty-state">Chưa có TKB. Bấm Nhập Excel để đưa lịch học vào khung giữa.</div>';
        return;
    }

    const selector = document.getElementById('week-selector');
    const selectedWeekNum = selector ? parseInt((selector as HTMLInputElement).value) : 1;
    const weekIndex = selectedWeekNum - 1;

    const prevBtn = document.getElementById('prev-week-btn');
    const nextBtn = document.getElementById('next-week-btn');
    if (prevBtn) {
        prevBtn.style.opacity = selectedWeekNum <= 1 ? '0.2' : '1';
        prevBtn.style.pointerEvents = selectedWeekNum <= 1 ? 'none' : 'auto';
    }
    if (nextBtn) {
        nextBtn.style.opacity = selectedWeekNum >= maxW ? '0.2' : '1';
        nextBtn.style.pointerEvents = selectedWeekNum >= maxW ? 'none' : 'auto';
    }

    if (selectedWeekNum > actualMaxW) {
        if (stickyBarEl) stickyBarEl.style.display = 'none';
        tableContainer.innerHTML = `
            <div style="height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; opacity: 0.95; text-align: center; padding: 20px; animation: fadeInSlide 0.5s ease-out forwards;">
                <div style="width: 100px; height: 100px; border-radius: 50%; background: linear-gradient(135deg, rgba(10, 132, 255, 0.2), rgba(0, 201, 255, 0.05)); display: flex; align-items: center; justify-content: center; margin-bottom: 25px; border: 1px solid rgba(10, 132, 255, 0.3); box-shadow: 0 0 30px rgba(10, 132, 255, 0.15);">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#0A84FF" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><path d="M9 12l2 2 4-4"></path></svg>
                </div>
                <h4 style="font-size: 1.65rem; font-weight: 700; color: var(--text-main); margin-bottom: 12px; letter-spacing: -0.5px;">Hoàn thành chương trình học!</h4>
                <p style="font-size: 1.05rem; color: var(--text-muted); max-width: 450px; line-height: 1.6;">Lịch học chính thức của bạn đã kết thúc. Hãy theo dõi mục <strong style="color: var(--accent);">Lịch Thi</strong> và dành thời gian ôn tập thật tốt nhé!</p>
            </div>
        `;
        return; 
    }

    const matrix: Record<number, any> = {};
    for (let t = 1; t <= SGU_PERIOD_COUNT; t++) {
        matrix[t] = {};
        for (let d = 2; d <= 8; d++) {
            matrix[t][d] = { status: 'empty', duration: 1, data: null };
        }
    }

    const renderedCards = new Set();
    safeSubjects.forEach(sub => {
        // Cùng quy tắc với Dashboard (shared.js). Trước đây chuỗi tuần NGẮN hơn tuần đang xem bị coi là
        // "vẫn học" nên môn đã kết thúc từ lâu vẫn hiện ở mọi tuần sau.
        if (!isSubjectActiveInWeek(sub, weekIndex)) { return; }
        if (!(sub.day >= 2 && sub.day <= 8)) { return; } // dữ liệu thứ lạ -> bỏ qua thay vì làm sập cả bảng

        const match = (sub.time_slot || '').match(/Tiết\s*(\d+)\s*-\s*(\d+)/i);
        if (match) {
            let startTiet = parseInt(match[1]); 
            let endTiet = parseInt(match[2]);
            if (startTiet > endTiet) { const temp = startTiet; startTiet = endTiet; endTiet = temp; }
            if (startTiet < 1 || endTiet > SGU_PERIOD_COUNT) return; // ngoài lưới tiết: matrix[t] không tồn tại -> TypeError làm trắng bảng

            const uniqueKey = `${sub.day}-${startTiet}-${endTiet}-${sub.course_code}`;
            if (renderedCards.has(uniqueKey)) return; 

            // 2 buổi TRÙNG TIẾT cùng ngày (nhập sai / trùng lịch): trước đây buổi sau ghi đè ô 'covered'
            // lên ô 'start' của buổi trước -> số ô mỗi hàng lệch, cả bảng vỡ. Bỏ buổi đến sau thay vì vỡ bảng.
            let overlaps = false;
            for (let t = startTiet; t <= endTiet; t++) { if (matrix[t][sub.day].status !== 'empty') { overlaps = true; break; } }
            if (overlaps) { console.warn('[TKB] Bỏ qua buổi học trùng tiết:', sub.name, sub.day, sub.time_slot); return; }
            renderedCards.add(uniqueKey);

            const duration = endTiet - startTiet + 1;
            matrix[startTiet][sub.day] = { status: 'start', duration: duration, data: sub };
            for (let t = startTiet + 1; t <= endTiet; t++) {
                matrix[t][sub.day] = { status: 'covered' };
            }
        }
    });

    const currentWeekMonday = new Date(tkbState.semesterStartDate);
    currentWeekMonday.setDate(tkbState.semesterStartDate.getDate() + weekIndex * 7);

    // FIX: Tô sáng đúng cột "Thứ" của ngày hôm nay thật (nếu tuần đang xem có chứa hôm nay),
    // để mở TKB lên là thấy ngay hôm nay là thứ mấy, không phải dò từng cột.
    const realToday = new Date();
    realToday.setHours(0, 0, 0, 0);

    let tableHtml = `<table class="timetable-table"><thead><tr>`;
    tableHtml += `<th>Tiết</th>`;
    let todayCol = -1; // cột (2..8) của hôm nay trong tuần đang xem, -1 nếu tuần này không chứa hôm nay
    
    for(let d = 2; d <= 8; d++) {
        const currentDate = new Date(currentWeekMonday);
        currentDate.setDate(currentWeekMonday.getDate() + (d - 2));
        currentDate.setHours(0, 0, 0, 0);
        const dateStr = fmtDM(currentDate);
        
        const dayName = dayLabelVN(d);
        const isToday = currentDate.getTime() === realToday.getTime();
        if (isToday) todayCol = d;
        tableHtml += `<th class="${isToday ? 'current-day-th' : ''}" data-day-col="${d}">${dayName}<br><span class="date-sub">${dateStr}</span></th>`;
    }
    tableHtml += `</tr></thead><tbody>`;

    // Bảng màu + thứ tự gán màu nằm ở shared.js (cùng Dashboard + Lịch Thi): màu môn không còn đổi theo tuần đang xem.
    const subjectColorMap = buildSubjectColorMap(safeSubjects);
    const savedSubjectColors = getSavedSubjectColors();

    for (let t = 1; t <= SGU_PERIOD_COUNT; t++) {
        tableHtml += `<tr><td class="grid-time" data-period="${t}"><span class="tiet-n">Tiết ${t}</span><span class="tiet-time">${sguPeriodStartText(t)}</span></td>`;

        for (let d = 2; d <= 8; d++) {
            const slot = matrix[t][d];

            if (slot.status === 'start') {
                const sub = slot.data;
                const baseName = baseSubjectKey(sub.name);
                
                const [defC1, defC2] = subjectColorMap[baseName];
                const c1 = savedSubjectColors[baseName] || defC1;
                const c2 = savedSubjectColors[baseName] || defC2;
                
                const customColorStyle = `style="--c1: ${escapeHtml(c1)}; --c2: ${escapeHtml(c2)};" data-c1="${escapeHtml(c1)}"`;
                const rawName = baseSubjectLabel(sub.name);
                // FIX: ngưỡng cũ là 70 -> môn như "Phân tích thiết kế hướng đối tượng" + phòng + GV
                // (~46 ký tự) KHÔNG BAO GIỜ được xếp vào .large dù tên đã khá dài. Hạ ngưỡng xuống 45
                // để các môn tên dài tầm trung cũng được áp style .large (chữ nhỏ, gọn hơn).
                const contentLength = rawName.length + (sub.room || '').length + (sub.lecturer || '').length;

                tableHtml += `
                    <td rowspan="${slot.duration}" class="subject-card-td ${contentLength > 45 ? 'large' : 'compact'}" ${customColorStyle} data-on-click="openModalById" data-arg="${escapeHtml(sub.id)}">
                        <div class="card-title-area">
                            <h4 title="${escapeHtml(rawName)}">${escapeHtml(rawName)} <br><span class="course-code">${escapeHtml(sub.course_code || 'N/A')}</span></h4>
                        </div>
                        <p class="info-text">Nhóm: ${escapeHtml(sub.group_id || 'N/A')}</p>
                        <p class="info-text">Phòng: ${escapeHtml(sub.room || 'N/A')}</p>
                        <p class="info-text">GV: ${escapeHtml(sub.lecturer || 'N/A')}</p>
                        <p class="info-text time-text">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                            ${escapeHtml((sub.exact_time ? sub.exact_time : `Tiết ${t}-${t + slot.duration - 1}`).replace(/\s*->\s*/, ' – '))}
                        </p>
                    </td>
                `;
            } else if (slot.status === 'empty') {
                tableHtml += `<td class="empty-td${d === todayCol ? ' today-col' : ''}"></td>`;
            }
        }
        tableHtml += `</tr>`;
    }

    tableHtml += `</tbody></table>`;
    // FIX: chỉ thay nội dung <table> trong container riêng, KHÔNG còn ghi đè lên toàn bộ wrapper
    // nữa (trước đây `wrapper.innerHTML = tableHtml` xoá luôn cả thanh kính mờ cố định ở trên).
    tableContainer.innerHTML = tableHtml;
    if (stickyBarEl) stickyBarEl.style.display = ''; // có bảng thật -> đảm bảo thanh mờ đang hiện (phòng trường hợp tuần trước đó là empty-state/hết chương trình đã ẩn nó đi)

    // FIX BUG "THANH MỜ KHÔNG PHỦ HẾT CÁC THỨ KHI MÀN HÌNH NHỎ":
    // .sticky-glass-bar chỉ là 1 div trang trí nằm TRƯỚC <table>, không tự động rộng bằng
    // <table> thật bên trong khi bảng phải cuộn ngang (mobile). Ở đây đo scrollWidth THẬT của
    // bảng rồi gán thẳng làm width (px) cho thanh mờ, cộng thêm đúng phần "tràn ra ngoài" do
    // margin-left:-20px / margin-right:-28px (bleed ra viền cong 2 bên) để thanh mờ luôn phủ
    // trọn đủ cả 7 cột Thứ 2 -> Chủ Nhật dù đang cuộn ngang tới đâu, không riêng gì phần khung
    // nhìn ban đầu. Dùng ResizeObserver thay vì chỉ nghe "resize" để bắt được cả các trường hợp
    // đổi kích thước không phải do resize cửa sổ (đổi tab, mở/đóng sidebar, xoay màn hình, v.v.).
    const tableEl = tableContainer.querySelector('.timetable-table');
    if (stickyBarEl && tableEl) {
        const syncStickyBarWidth = () => {
            const bleedLeft = 20;  // khớp với margin-left: -20px
            const bleedRight = 28; // khớp với margin-right: -28px
            stickyBarEl.style.width = (tableEl.scrollWidth + bleedLeft + bleedRight) + 'px';
        };
        syncStickyBarWidth();

        if (tkbState._stickyBarResizeObserver) { tkbState._stickyBarResizeObserver.disconnect(); }
        tkbState._stickyBarResizeObserver = new ResizeObserver(() => { syncStickyBarWidth(); requestTintUpdate(); });
        tkbState._stickyBarResizeObserver.observe(wrapper);
        tkbState._stickyBarResizeObserver.observe(tableEl);
    }

    // FIX GIẬT THANH THỨ TRÊN MOBILE: trước đây --scroll-p được ghi lại ở MỌI sự kiện scroll (0→1 trong 48px đầu)
    // -> mỗi lần đổi 1 biến CSS kế thừa trên wrapper là trình duyệt phải tính lại style cho cả cây con (mọi thẻ/ô),
    // lại cộng transition 0.12s bị khởi động lại liên tục + blur filter -> iOS giật, thanh Thứ nhấp nháy.
    // Giờ chỉ là 2 trạng thái (0/1) có độ trễ (hysteresis, tránh dội qua lại ở mép scrollTop≈0 / rubber-band của iOS),
    // chỉ ghi khi thật sự đổi trạng thái; độ mượt do transition theo thời gian trong CSS đảm nhiệm.
    const SCROLL_ON_PX = 8, SCROLL_OFF_PX = 2;
    const applyScrolledState = (/** @type {HTMLElement} */ el: HTMLElement) => {
        const bar = document.getElementById('sticky-header-bg');
        const on = el.dataset.scrolled === '1';
        const top = el.scrollTop;
        let next = on;
        if (!on && top > SCROLL_ON_PX) next = true;
        else if (on && top <= SCROLL_OFF_PX) next = false;
        if (next === on && el.style.getPropertyValue('--scroll-p') !== '') return;
        el.dataset.scrolled = next ? '1' : '0';
        el.style.setProperty('--scroll-p', next ? '1' : '0');
        if (bar) bar.classList.toggle('scrolled', next);
    };
    applyScrolledState(wrapper);

    wrapper.onscroll = function() {
        applyScrolledState((this as HTMLElement));
        requestTintUpdate();
    };

    setTimeout(() => {
        const bar = document.getElementById('sticky-header-bg');
        applyScrolledState(wrapper);
        updateStickyTint();
    }, 50);

    // FIX: Nếu tuần đang xem có chứa "hôm nay" -> tự cuộn ngang wrapper để cột đó lọt vào giữa
    // màn hình ngay khi mở TKB, tránh phải tự vuốt/dò từng cột trên điện thoại.
    markCurrentPeriod();
    const todayTh = wrapper.querySelector('.current-day-th');
    if (todayTh) {
        requestAnimationFrame(() => {
            const targetLeft = (todayTh as HTMLElement).offsetLeft - (wrapper.clientWidth / 2) + ((todayTh as HTMLElement).offsetWidth / 2);
            wrapper.scrollLeft = Math.max(0, targetLeft);
        });
    }

    const uniqueSubjects = [...new Set(safeSubjects.map(s => baseSubjectKey(s.name)))];
    const selectEl = document.getElementById('subject-color-select');
    if(selectEl) {
        let optionsHtml = '<option value="" style="color:#000;">-- Chọn môn học --</option>';
        uniqueSubjects.forEach(sub => {
            const displayName = sub.charAt(0).toUpperCase() + sub.slice(1);
            // FIX BẢO MẬT (XSS): sub/displayName lấy trực tiếp từ subject.name (dữ liệu import từ
            // Excel — do người dùng tự đưa vào, không đáng tin) nhưng trước đây bị nối thẳng vào
            // innerHTML mà KHÔNG escapeHtml() như mọi chỗ khác trong file này. Nếu tên môn học chứa
            // ký tự đặc biệt kiểu `"><img src=x onerror=...>` sẽ thực thi script ngay khi mở tab Cài
            // Đặt. escapeHtml() đã có sẵn ở shared.js, dùng lại cho cả value và text hiển thị.
            optionsHtml += `<option value="${escapeHtml(sub)}" style="color:#000;">${escapeHtml(displayName)}</option>`;
        });
        selectEl.innerHTML = optionsHtml; // gán 1 lần (trước đây += trong vòng lặp -> parse lại cả danh sách mỗi môn)
    }
}

window.addEventListener('themeChanged', requestTintUpdate);

// Tô tiết đang học (giờ ra chơi/nghỉ trưa: tô tiết sắp tới). Chỉ khi tuần đang xem có hôm nay.
function markCurrentPeriod() {
    const now = new Date();
    const min = now.getHours() * 60 + now.getMinutes();
    let period = 0;
    if (document.querySelector('.timetable-table .current-day-th') && min >= sguPeriodStartMin(1)!) {
        for (let p = 1; p <= SGU_PERIOD_COUNT; p++) if (min < sguPeriodEndMin(p)!) { period = p; break; }
    }
    document.querySelectorAll('.timetable-table .grid-time').forEach(td =>
        td.classList.toggle('is-now', Number((td as HTMLElement).dataset.period) === period));
}
setInterval(markCurrentPeriod, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) markCurrentPeriod(); });
