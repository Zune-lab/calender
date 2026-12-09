// @ts-check
// ===== calendar-2b-subject-modal.js ===== popup môn học, ghi chú/công việc, thùng rác
// Tách ra từ calendar-2-timetable-modal.js (giữ nguyên thứ tự nạp; xem thẻ <script> trong HTML).

// =========================================
// 3. POPUP, ĐỒNG BỘ DỮ LIỆU & LOGIC THÙNG RÁC
// =========================================
// FIX BUG "DỌN RÁC/XÓA HẾT/KHÔI PHỤC TẤT CẢ KHÔNG XÓA HẾT": 1 môn học thường có NHIỀU dòng
// trong bảng subjects (mỗi buổi học/thứ trong tuần là 1 dòng riêng, id khác nhau, cùng tên môn).
// loadSubjectDetails() gom hết dữ liệu theo TẤT CẢ id liên quan (relatedSubjectIds) để hiển thị
// đủ dù ghi chú được thêm lúc mở modal từ buổi nào — nhưng trước đây các hàm xử lý HÀNG LOẠT
// (emptyTrashBin/clearAllActiveItems/restoreAllTrashItems) lại chỉ lọc đúng 1 subject_id đang mở
// (currentSubjectId). Hệ quả: ghi chú/công việc được thêm lúc mở modal từ 1 buổi khác của CÙNG
// môn sẽ không bị xóa/khôi phục dù người dùng bấm "Dọn rác"/"Xóa hết"/"Khôi phục tất cả" — số đếm
// không về 0, dữ liệu "ma" cứ quay lại ở lần mở sau. Lưu lại đủ danh sách id liên quan mỗi lần mở/
// tải lại modal để các hàm bulk-action dùng `.in()` thay vì `.eq()` với 1 id duy nhất.
let currentRelatedSubjectIds = [];

async function openModal(subject) {
    currentSubjectId = subject.id; 
    document.getElementById('modal-subject-name').innerText = subject.name;

    let dateRangeText = 'Chưa xác định';
    if (subject.weeks && typeof semesterStartDate !== 'undefined') {
        let startWeekIndex = -1; let endWeekIndex = -1;
        for (let i = 0; i < subject.weeks.length; i++) {
            if (subject.weeks[i] !== '-' && subject.weeks[i] !== ' ') {
                if (startWeekIndex === -1) startWeekIndex = i; 
                endWeekIndex = i; 
            }
        }
        if (startWeekIndex !== -1 && endWeekIndex !== -1) {
            const subjectStartDate = new Date(semesterStartDate);
            subjectStartDate.setDate(semesterStartDate.getDate() + (startWeekIndex * 7) + (subject.day - 2));
            const subjectEndDate = new Date(semesterStartDate);
            subjectEndDate.setDate(semesterStartDate.getDate() + (endWeekIndex * 7) + (subject.day - 2));
            dateRangeText = `${fmtDMY(subjectStartDate)} đến ${fmtDMY(subjectEndDate)}`;
        }
    }

    document.getElementById('modal-subject-meta').innerHTML = `
        <div class="meta-badge"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg> <strong>Mã HP:</strong> ${escapeHtml(subject.course_code || 'N/A')}</div>
        <div class="meta-badge"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg> <strong>Nhóm:</strong> ${escapeHtml(subject.group_id || 'N/A')}</div>
        <div class="meta-badge"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg> <strong>GV:</strong> ${escapeHtml(subject.lecturer || 'N/A')}</div>
        <div class="meta-badge"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg> <strong>Giờ học:</strong> ${escapeHtml(subject.exact_time || 'N/A')}</div>
        <div class="meta-badge" style="width: 100%;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg> <strong>Thời hạn:</strong> ${escapeHtml(dateRangeText)}</div>
        <div class="meta-badge" style="width: 100%;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg> <strong>Phòng:</strong> ${escapeHtml(subject.room || 'N/A')}</div>
    `;

    document.getElementById('notes-list').innerHTML = '<li style="opacity: 0.4; justify-content: center; font-style: italic;">Đang đồng bộ...</li>';
    document.getElementById('notes-trash').innerHTML = ''; document.getElementById('tasks-upcoming').innerHTML = ''; document.getElementById('tasks-done').innerHTML = ''; document.getElementById('tasks-trash').innerHTML = '';
    
    document.getElementById('subject-modal').classList.remove('hidden');

    const relatedSubjectIds = getRelatedSubjectIds(subject);
    currentRelatedSubjectIds = relatedSubjectIds;
    await loadSubjectDetails(relatedSubjectIds);
}

// Mọi dòng subjects cùng 1 môn (mỗi buổi/thứ là 1 dòng riêng) — ghi chú/công việc được gom theo tất cả id này
function getRelatedSubjectIds(subject) {
    const key = baseSubjectKey(subject.name);
    return allLoadedSubjects.filter(s => baseSubjectKey(s.name) === key).map(s => s.id);
}

const closeModal = () => { document.getElementById('subject-modal').classList.add('hidden'); currentSubjectId = null; currentRelatedSubjectIds = []; };
document.getElementById('close-modal-btn').addEventListener('click', closeModal);
document.getElementById('subject-modal').addEventListener('click', function(e) { if (e.target === this) closeModal(); });

let _detailsLoadSeq = 0;
async function loadSubjectDetails(relatedSubjectIds) {
    const seq = ++_detailsLoadSeq;
    const { data, error } = await offlineRead('details:' + [...relatedSubjectIds].sort().join(','), () =>
        sbClient.from('subject_details').select('*').in('subject_id', relatedSubjectIds).eq('user_id', currentUser.id));
    // Đã mở/đóng môn khác trong lúc chờ -> bỏ kết quả cũ, kẻo ghi chú của môn A hiện dưới môn B
    if (seq !== _detailsLoadSeq) return;
    if (error) {
        console.error(error);
        const box = document.getElementById('notes-list');
        if (box) box.innerHTML = '<li style="opacity:.6; justify-content:center;">Không tải được dữ liệu. Đóng và mở lại để thử lại.</li>';
        return;
    }

    const lists = { notes: document.getElementById('notes-list'), notesTrash: document.getElementById('notes-trash'), tasksUp: document.getElementById('tasks-upcoming'), tasksDone: document.getElementById('tasks-done'), tasksTrash: document.getElementById('tasks-trash') };
    Object.values(lists).forEach(el => el.innerHTML = '');
    
    let counts = { notesActive: 0, notesTrash: 0, tasksActive: 0, tasksTrash: 0 }; 

    // MỤC 3: sắp xếp Quan trọng lên trước, rồi tới Bình thường, Không quan trọng lắm — trong cùng
    // 1 mức thì việc có Hạn gần nhất lên trước (để "nhận biết cái nào cần làm trước" đúng yêu cầu).
    const sortedData = [...data].sort((a, b) => {
        const pa = getPriorityInfo(a.priority).order, pb = getPriorityInfo(b.priority).order;
        if (pa !== pb) return pa - pb;
        if (a.due_date && b.due_date) return a.due_date.localeCompare(b.due_date);
        if (a.due_date) return -1;
        if (b.due_date) return 1;
        return 0;
    });

    sortedData.forEach(item => {
        const li = document.createElement('li');
        const originSub = allLoadedSubjects.find(s => s.id === item.subject_id);
        // FIX: trước đây in thẳng "Thứ ${originSub.day}" -> lớp học Chủ Nhật (day = 8) bị hiện sai thành "Thứ 8".
        const originDayLabel = originSub ? dayLabelVN(originSub.day) : '';
        let originHtml = originSub ? `<span class="origin-tag"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg> Ghi tại: ${escapeHtml(originDayLabel)}, ${escapeHtml(originSub.time_slot)}</span>` : '';

        // MỤC 3: chấm màu + nhãn ưu tiên, và badge Hạn (đỏ nếu đã quá hạn)
        const pInfo = getPriorityInfo(item.priority);
        const priorityHtml = `<span class="priority-dot" style="background:${pInfo.color}" title="${pInfo.label}"></span>`;
        let dueHtml = '';
        if (item.due_date) {
            const todayStr = fmtLocalDate(new Date());
            const isOverdue = item.due_date < todayStr && item.status === 'upcoming';
            const [, m, d] = item.due_date.split('-');
            dueHtml = `<span class="due-date-badge${isOverdue ? ' overdue' : ''}">Hạn: ${d}/${m}${isOverdue ? ' (quá hạn)' : ''}</span>`;
        }

        const isDeleted = item.status === 'deleted';
        const actionBtn = isDeleted 
            ? `<button class="action-btn restore" onclick="restoreDetail('${item.id}')" title="Khôi phục"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 109-9 9.75 9.75 0 00-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path></svg></button>
               <button class="action-btn delete" onclick="hardDeleteDetail('${item.id}')" title="Xóa vĩnh viễn"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg></button>`
            : `<button class="action-btn delete" onclick="deleteDetail('${item.id}')" title="Chuyển vào thùng rác"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path></svg></button>`;
        const innerContent = `
            <div class="item-content"><span class="text">${priorityHtml}${escapeHtml(item.content)}</span>${dueHtml}${originHtml}</div>
            <div class="item-actions">${actionBtn}</div>
        `;

        if (item.type === 'note' || item.type === 'notification') {
            li.innerHTML = innerContent;
            if (isDeleted) { 
                lists.notesTrash.appendChild(li); counts.notesTrash++; 
            } else { 
                lists.notes.appendChild(li); counts.notesActive++; 
            }
        } else if (item.type === 'task') {
            if (isDeleted) {
                li.innerHTML = innerContent; lists.tasksTrash.appendChild(li); counts.tasksTrash++;
            } else if (item.status === 'upcoming') {
                li.innerHTML = `
                    <div class="item-content"><span class="text">${priorityHtml}${escapeHtml(item.content)}</span>${dueHtml}${originHtml}</div>
                    <div class="item-actions" style="opacity: 1;">
                        ${actionBtn}
                        <input type="checkbox" class="mac-checkbox" onchange="markTaskDone('${item.id}')">
                    </div>`;
                lists.tasksUp.appendChild(li); counts.tasksActive++;
            } else {
                li.innerHTML = `
                    <div class="item-content"><span class="text" style="text-decoration: line-through; opacity: 0.5;">${priorityHtml}${escapeHtml(item.content)}</span>${dueHtml}${originHtml}</div>
                    <div class="item-actions" style="opacity: 1;">
                        ${actionBtn}
                        <input type="checkbox" class="mac-checkbox" checked onchange="unmarkTask('${item.id}')">
                    </div>`;
                lists.tasksDone.appendChild(li); counts.tasksActive++;
            }
        }
    });

    document.getElementById('notes-trash-count').innerText = `(${counts.notesTrash})`;
    document.getElementById('tasks-trash-count').innerText = `(${counts.tasksTrash})`;

    syncTrashToggle('notes', counts.notesTrash);
    syncTrashToggle('tasks', counts.tasksTrash);

    const notesClearAllBtn = document.getElementById('notes-clear-all-btn');
    if (notesClearAllBtn) {
        if (counts.notesActive === 0) {
            notesClearAllBtn.classList.add('hidden-trash');
        } else {
            notesClearAllBtn.classList.remove('hidden-trash');
        }
    }

    // FIX "1 BÊN RỖNG VẪN CHIẾM NỬA KHUNG": trên mobile 2 khối Ghi chú/Tiến độ chia đều
    // 1fr 1fr chiều cao popup — nếu 1 bên không có dữ liệu gì (VD "Tiến độ công việc" rỗng)
    // nó vẫn choán nửa khung trong khi bên còn lại có nội dung lại bị ép nhỏ lại. Gắn class
    // "section-empty" khi bên đó không có mục active nào (không tính thùng rác, vì thùng rác
    // mặc định đang ẩn) để CSS (xem calendar-3-desktop-settings-dialog.css, khối
    // @media max-width:760px) tự chuyển hàng đó về "auto" (co khít nội dung) và nhường phần
    // còn lại cho bên có dữ liệu.
    const noteSection = document.getElementById('note-section');
    const taskSection = document.getElementById('task-section');
    if (noteSection) noteSection.classList.toggle('section-empty', counts.notesActive === 0);
    if (taskSection) taskSection.classList.toggle('section-empty', counts.tasksActive === 0);
}

// Bật/tắt nút mở thùng rác của 1 khối ('notes' | 'tasks'): không có mục nào trong rác -> mờ + ẩn khối.
// Trước đây đoạn này được chép nguyên văn 2 lần (ghi chú / công việc).
function syncTrashToggle(prefix, trashCount) {
    const toggle = document.getElementById(`${prefix}-trash-toggle`);
    const wrapper = document.getElementById(`${prefix}-trash-wrapper`);
    const list = document.getElementById(`${prefix}-trash`);
    const actions = document.getElementById(`${prefix}-trash-actions`);
    if (!toggle || !wrapper) return;
    if (list) list.classList.remove('hidden-trash');
    const empty = trashCount === 0;
    toggle.style.opacity = empty ? '0.3' : '1';
    toggle.style.pointerEvents = empty ? 'none' : 'auto';
    if (empty) {
        wrapper.classList.add('hidden-trash');
        if (actions) actions.classList.add('hidden-trash');
    }
}

window.handleEnter = function(e, type) {
    if (e.key === 'Enter') {
        e.preventDefault(); 
        addDetail(type);
    }
}

window.emptyTrashBin = async function(btnElement, type) {
    if (btnElement.classList.contains('delete')) return; 
    
    const isConfirmed = await showConfirm(`Bạn có chắc chắn muốn dọn sạch thùng rác ${type === 'note' ? 'ghi chú' : 'công việc'}? Hành động này không thể hoàn tác!`, 'Xác nhận dọn rác');
    if (!isConfirmed) return;

    btnElement.classList.add('delete');
    // Chụp id NGAY bây giờ: sau 2,8s animation, người dùng có thể đã đóng popup (mảng bị xoá -> không xoá gì
    // dù đã xác nhận) hoặc mở môn khác (-> xoá nhầm thùng rác của môn KHÁC).
    const targetIds = [...currentRelatedSubjectIds];
    
    setTimeout(async () => {
        const { error } = await sbClient
            .from('subject_details')
            .delete()
            .in('subject_id', targetIds)
            .eq('user_id', currentUser.id)
            .eq('type', type)
            .eq('status', 'deleted');
        
        if (error) {
            showAlert("Lỗi khi dọn thùng rác: " + error.message, "Lỗi kết nối");
        } else {
            reloadCurrentModal();
        }
        // FIX BUG "NÚT DỌN RÁC BỊ KẸT VĨNH VIỄN SAU LẦN BẤM ĐẦU TIÊN": trước đây class 'delete'
        // (điều khiển animation thùng rác + dấu tick của nút) chỉ được gỡ ở nhánh LỖI — nếu xóa
        // THÀNH CÔNG (nhánh else) thì class này không bao giờ được gỡ. Vì #notes-empty-btn /
        // #tasks-empty-btn là 2 nút TĨNH DUY NHẤT dùng chung cho MỌI popup môn học (không được
        // tạo lại mỗi lần mở modal), hậu quả là: (1) nút bị kẹt vĩnh viễn ở khung hình "đã xong"
        // (dấu tick) thay vì trở lại icon thùng rác bình thường, và (2) guard
        // `if (btnElement.classList.contains('delete')) return;` ở đầu hàm chặn đứng MỌI lần bấm
        // "Dọn rác" tiếp theo (ở BẤT KỲ môn học nào) trong suốt phiên làm việc, cho tới khi tải
        // lại toàn bộ trang. Gỡ 'delete' ở CẢ 2 nhánh (giống đúng cách clearAllActiveItems() /
        // restoreAllTrashItems() đang làm với class 'animating' của chúng) để nút luôn reset lại
        // đúng trạng thái sau mỗi lần dùng, dùng được nhiều lần liên tiếp.
        btnElement.classList.remove('delete');
    }, 2800);
}

window.toggleTrash = function(wrapperId, btnId) { 
    document.getElementById(wrapperId).classList.toggle('hidden-trash'); 
    if (btnId) document.getElementById(btnId).classList.toggle('hidden-trash');
}

window.clearAllActiveItems = async function(btnElement, type) {
    if (btnElement.classList.contains('animating')) return; 

    const typeName = type === 'note' ? 'ghi chú' : 'công việc';
    const isConfirmed = await showConfirm(`Bạn có muốn chuyển TẤT CẢ ${typeName} đang hiển thị vào thùng rác không?`, 'Xác nhận xóa');
    if (!isConfirmed) return;

    btnElement.classList.add('animating');
    const targetIds = [...currentRelatedSubjectIds]; // xem chú thích ở emptyTrashBin

    setTimeout(async () => {
        const { error } = await sbClient
            .from('subject_details')
            .update({ status: 'deleted' }) 
            .in('subject_id', targetIds)
            .eq('user_id', currentUser.id)
            .eq('type', type)
            .eq('status', 'upcoming');
        
        if (error) showAlert("Lỗi khi dọn dẹp: " + error.message, "Lỗi kết nối");
        btnElement.classList.remove('animating'); 
        reloadCurrentModal(); 
    }, 1200);
}

window.restoreAllTrashItems = async function(btnElement, type) {
    if (btnElement.classList.contains('animating')) return;

    const typeName = type === 'note' ? 'ghi chú' : 'công việc';
    const isConfirmed = await showConfirm(`Bạn có muốn khôi phục TẤT CẢ ${typeName} từ thùng rác không?`, 'Khôi phục hàng loạt');
    if (!isConfirmed) return;

    btnElement.classList.add('animating');
    const targetIds = [...currentRelatedSubjectIds]; // xem chú thích ở emptyTrashBin

    setTimeout(async () => {
        const { error } = await sbClient
            .from('subject_details')
            .update({ status: 'upcoming' }) 
            .in('subject_id', targetIds)
            .eq('user_id', currentUser.id)
            .eq('type', type)
            .eq('status', 'deleted'); 
        
        if (error) showAlert("Lỗi khi khôi phục: " + error.message, "Lỗi kết nối");
        btnElement.classList.remove('animating'); 
        reloadCurrentModal(); 
    }, 600);
}

// Đọc mức ưu tiên đang được chọn (nút .active) trong 1 bộ .priority-selector theo id container
function getSelectedPriority(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return 'normal';
    const activeBtn = container.querySelector('.priority-btn.active');
    return (activeBtn && /** @type {HTMLElement} */ (activeBtn).dataset.priority) || 'normal';
}

// Chọn 1 mức ưu tiên trong bộ chọn — dùng chung cho note/task/planner (gọi qua onclick trực tiếp
// trên từng nút, xem event delegation gắn ở initPriorityPickers() bên dưới)
function selectPriorityBtn(container, btn) {
    container.querySelectorAll('.priority-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
}

function initPriorityPickers() {
    document.querySelectorAll('.priority-selector').forEach(container => {
        if (/** @type {HTMLElement} */ (container).dataset.wired) return; // tránh gắn listener trùng nếu hàm này lỡ được gọi lại
        /** @type {HTMLElement} */ (container).dataset.wired = '1';
        container.addEventListener('click', (e) => {
            const btn = /** @type {Element} */ (e.target).closest('.priority-btn');
            if (!btn || !container.contains(btn)) return;
            selectPriorityBtn(container, btn);
        });
    });
}

window.addDetail = async function(type) {
    const inputId = type === 'note' ? 'new-note' : 'new-task';
    const input = document.getElementById(inputId);
    const content = /** @type {HTMLInputElement} */ (input).value.trim();
    if (!content || !currentSubjectId) return;

    const priority = getSelectedPriority(type === 'note' ? 'note-priority-selector' : 'task-priority-selector');
    const dueDateInput = document.getElementById(type === 'note' ? 'note-due-date' : 'task-due-date');
    const dueDate = (dueDateInput && /** @type {HTMLInputElement} */ (dueDateInput).value) ? /** @type {HTMLInputElement} */ (dueDateInput).value : null;

    // FIX: chặn thêm ở đây (không chỉ dựa vào min= trên input) để phòng trường hợp trình duyệt
    // cũ/WebView không hỗ trợ thuộc tính min trên input[type=date] -> vẫn có thể gõ tay/dán
    // ngày quá khứ vào. Ngày hạn không được sớm hơn hôm nay.
    if (dueDate && dueDate < fmtLocalDate(new Date())) {
        showAlert("Hạn không được chọn ngày trong quá khứ.", "Ngày không hợp lệ");
        return;
    }

    if (window._addDetailBusy) return; // Enter giữ phím / bấm đúp -> không chèn 2 bản
    window._addDetailBusy = true;
    let error;
    try {
        ({ error } = await sbClient.from('subject_details').insert([{
            subject_id: currentSubjectId, user_id: currentUser.id, type: type, content: content,
            status: 'upcoming', priority: priority, due_date: dueDate
        }]));
    } catch (e) {
        error = e; // mất mạng... -> trước đây cờ busy kẹt true mãi và không thêm được gì nữa tới khi tải lại trang
    } finally {
        window._addDetailBusy = false;
    }
    if (!error) {
        /** @type {HTMLInputElement} */ (input).value = '';
        if (dueDateInput) { /** @type {HTMLInputElement} */ (dueDateInput).value = ''; dueDateInput.dispatchEvent(new Event('change', { bubbles: true })); }
        // Reset về "Bình thường" sau khi thêm xong, cho lần thêm tiếp theo
        const selCont = document.getElementById(type === 'note' ? 'note-priority-selector' : 'task-priority-selector');
        if (selCont) {
            const normalBtn = selCont.querySelector('.priority-btn[data-priority="normal"]');
            if (normalBtn) selectPriorityBtn(selCont, normalBtn);
        }
        reloadCurrentModal();
    } else {
        showAlert("Lỗi khi thêm: " + error.message, "Lỗi kết nối");
        console.error(error);
    }
}

// FIX HARDENING (phòng thủ theo chiều sâu): các hàm update/delete theo id bên dưới trước đây
// chỉ lọc `.eq('id', id)`, hoàn toàn phó mặc việc "id đó có đúng của user đang đăng nhập không"
// cho Row Level Security phía Supabase tự lo. Nếu RLS lỡ cấu hình thiếu ở bảng subject_details
// (hoặc tắt nhầm khi debug), bất kỳ ai đăng nhập cũng có thể sửa/xóa dữ liệu của tài khoản khác
// chỉ cần đoán/biết đúng UUID. Thêm `.eq('user_id', currentUser.id)` vào mọi câu lệnh — không
// đổi hành vi bình thường (id hiển thị luôn đã thuộc đúng user rồi), chỉ chặn thêm 1 lớp an toàn.
// Cập nhật 1 dòng subject_details của user hiện tại rồi vẽ lại popup (5 hàm bên dưới trước đây chép nguyên khối này).
async function updateDetailStatus(id, status, errPrefix) {
    const { error } = await sbClient.from('subject_details').update({ status }).eq('id', id).eq('user_id', currentUser.id);
    if (error) { showAlert(`${errPrefix}: ${error.message}`, "Lỗi kết nối"); console.error(error); }
    else reloadCurrentModal();
}
window.deleteDetail = (id) => updateDetailStatus(id, 'deleted', "Lỗi khi xóa");
window.restoreDetail = (id) => updateDetailStatus(id, 'upcoming', "Lỗi khôi phục");
window.markTaskDone = (id) => updateDetailStatus(id, 'done', "Lỗi cập nhật task");
window.unmarkTask = (id) => updateDetailStatus(id, 'upcoming', "Lỗi cập nhật task");

window.hardDeleteDetail = async function(id) {
    const isConfirmed = await showConfirm('Bạn có chắc chắn muốn xóa vĩnh viễn mục này không? Dữ liệu sẽ mất hoàn toàn và không thể khôi phục.', 'Cảnh báo xóa vĩnh viễn');
    if (!isConfirmed) return;
    
    const { error } = await sbClient.from('subject_details').delete().eq('id', id).eq('user_id', currentUser.id);
    if (error) { 
        showAlert("Lỗi khi xóa vĩnh viễn: " + error.message, "Lỗi kết nối"); 
        console.error(error); 
    } else {
        reloadCurrentModal();
    }
}

async function reloadCurrentModal() { 
    const subject = allLoadedSubjects.find(s => s.id === currentSubjectId);
    if (!subject) return;

    const relatedSubjectIds = getRelatedSubjectIds(subject);
    currentRelatedSubjectIds = relatedSubjectIds;

    await loadSubjectDetails(relatedSubjectIds); 
}

// =========================================