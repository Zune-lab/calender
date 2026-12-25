// @ts-check
// ===== calendar-1b-tabs-week.js ===== menu hồ sơ, chuyển tab, chọn tuần, nhập Excel, tải TKB
// Tách ra từ calendar-1-core.js (giữ nguyên thứ tự nạp; xem thẻ <script> trong HTML).

// =========================================
// 1.2. LOGIC CHO DROPDOWN MENU KÍNH MỜ
// =========================================
window.toggleProfileDropdown = function(e) {
    e.stopPropagation();
    const dropdown = document.getElementById('profile-dropdown-list');
    const container = document.getElementById('profile-dropdown-container');
    
    dropdown.classList.toggle('hidden-dropdown');
    
    // Đảo chiều mũi tên khi mở menu
    const arrow = container.querySelector('.select-arrow');
    if (arrow) {
        if (!dropdown.classList.contains('hidden-dropdown')) {
            /** @type {HTMLElement} */ (arrow).style.transform = 'rotate(180deg)';
        } else {
            /** @type {HTMLElement} */ (arrow).style.transform = 'none';
        }
    }
};

// Ẩn menu khi click ra ngoài
document.addEventListener('click', function(e) {
    const container = document.getElementById('profile-dropdown-container');
    const dropdown = document.getElementById('profile-dropdown-list');
    if (container && dropdown && !container.contains(/** @type {Node} */ (e.target))) {
        dropdown.classList.add('hidden-dropdown');
        const arrow = container.querySelector('.select-arrow');
        if (arrow) /** @type {HTMLElement} */ (arrow).style.transform = 'none';
    }
});

window.logout = async function() { 
    // Nhớ Tab hiện tại trước khi Logout
    const activeTabLi = document.querySelector('.nav-links li.active');
    if (activeTabLi) {
        lsSet(STORAGE_KEYS.targetTab, /** @type {HTMLElement} */ (activeTabLi).dataset.tab || 'timetable');
    }

    await signOutAndClear(sbClient);
}

// Tiêu đề header theo từng tab (trước đây khai báo riêng trong applyTargetTabInstant, còn switchTab
// nhận từ onclick của HTML -> 2 nguồn có thể lệch nhau).
const TAB_TITLES = { timetable: 'Thời Khóa Biểu', exams: 'Lịch Thi Học Kỳ', settings: 'Cài Đặt Workspace', planner: 'Kế Hoạch Ngày' };

// Áp trạng thái giao diện của 1 tab (active nav, pane, tiêu đề, nút Nhập, khởi tạo Kế Hoạch).
// Dùng chung cho chuyển tab bằng tay (switchTab) và nhảy tab lúc mở trang (applyTargetTabInstant) —
// trước đây 2 hàm này chép nguyên khối logic giống hệt nhau.
function applyTabState(tabId, titleText) {
    document.querySelectorAll('[data-tab]').forEach(el => el.classList.remove('active'));
    document.querySelectorAll(`[data-tab="${tabId}"]`).forEach(el => el.classList.add('active'));

    document.querySelectorAll('.tab-pane').forEach(pane => pane.classList.remove('active'));
    const pane = document.getElementById(`tab-${tabId}`);
    if (pane) pane.classList.add('active');

    const title = titleText || TAB_TITLES[tabId];
    const topbarTitle = document.getElementById('topbar-title');
    if (topbarTitle && title) topbarTitle.innerText = title;

    // Icon nhỏ kế bên tiêu đề header — chỉ hiện khi đang ở tab Kế Hoạch Ngày
    const topbarIcon = document.getElementById('topbar-title-icon');
    if (topbarIcon) topbarIcon.style.display = (tabId === 'planner') ? 'flex' : 'none';

    const importLabel = document.getElementById('top-import-label');
    const importText = document.getElementById('top-import-text');
    if (importLabel && importText) {
        const importConfig = {
            timetable: { forId: 'excel-file', text: 'Nhập TKB' },
            exams: { forId: 'excel-exam-file', text: 'Nhập Lịch Thi' },
        }[tabId];
        if (importConfig) {
            importLabel.style.display = 'inline-flex';
            importLabel.setAttribute('for', importConfig.forId);
            importText.innerText = importConfig.text;
        } else {
            importLabel.style.display = 'none';
        }
    }

    if (typeof syncCaptureButton === 'function') syncCaptureButton();

    if (tabId === 'planner' && typeof initDayPlanner === 'function') {
        // Vào tab luôn bắt đầu từ TUẦN HIỆN TẠI (trước đây giữ tuần đã xem lần trước / tuần lúc tải trang)
        plannerWeekStart = plannerGetMonday(new Date());
        initDayPlanner();
        loadPlannerBlocks();
    }
}

window.switchTab = function(tabId, element, titleText) {
    if (element.classList.contains('active')) return; 

    // Thanh dưới (điện thoại): đổi tab ngay, không phủ loader -> thấy được viên chọn trượt
    const dock = element.closest('.mobile-bottom-nav');
    if (dock) {
        applyTabState(tabId, titleText);
        dock.classList.remove('jelly');
        void (/** @type {HTMLElement} */ (dock)).offsetWidth; // ép reflow để hiệu ứng chạy lại mỗi lần bấm
        dock.classList.add('jelly');
        return;
    }

    const loader = document.getElementById('global-loader');
    loader.classList.remove('hidden');

    setTimeout(() => {
        applyTabState(tabId, titleText);
        setTimeout(() => { loader.classList.add('hidden'); }, 150); 
    }, 350); 
}

function applyTargetTabInstant() {
    const target = lsGet(STORAGE_KEYS.targetTab);
    lsRemove(STORAGE_KEYS.targetTab); 
    if (!target || !document.querySelector(`[data-tab="${target}"]`)) return;
    applyTabState(target);
}

// navigateWithFade() giờ nằm ở bg-sync.js (dùng chung với index.js, tránh lặp code)

// =========================================
// 1.6b. VÀO PROFILE TỪ TKB — nhớ điểm quay về
// =========================================
window.goToProfileFromTkb = function() {
    lsSet(STORAGE_KEYS.profileReturnTo, appUrl('calendar'));

    // Ghi nhớ luôn tab đang đứng (Thời Khóa Biểu/Lịch Thi/Cài Đặt) để applyTargetTabInstant()
    // tự khôi phục đúng tab đó khi quay lại, không chỉ mặc định về Thời Khóa Biểu
    const activePane = document.querySelector('.tab-pane.active');
    if (activePane && activePane.id) {
        lsSet(STORAGE_KEYS.targetTab, activePane.id.replace('tab-', ''));
    }

    navigateWithFade(appUrl('profile'));
};

// =========================================
// 2. RENDER LƯỚI TKB & IMPORT EXCEL
// =========================================

function initWeekSelector(maxW = MAX_SEMESTER_WEEKS) {
    window.maxSemesterWeek = maxW;
    const selector = document.getElementById('week-selector');
    const customList = document.getElementById('week-options-list');
    if (!selector) return;

    let currentSelected = parseInt(/** @type {HTMLInputElement} */ (selector).value);

    selector.innerHTML = '';
    if(customList) customList.innerHTML = '';

    // Dùng hàm calcCurrentWeekNumber() ở shared.js — CHUNG công thức với index.js (Dashboard),
    // thay vì Math.ceil trực tiếp trên mili-giây (diffTime) như trước, vốn có thể lệch 1 tuần
    // với cách tính Math.floor theo ngày ở nơi khác, đúng vào lúc nửa đêm giao giữa 2 tuần.
    const now = new Date();
    const autoCurrentWeek = calcCurrentWeekNumber(now, semesterStartDate, maxW);

    if (!currentSelected || isNaN(currentSelected)) currentSelected = autoCurrentWeek;
    if (currentSelected > maxW) currentSelected = maxW;

    for(let i = 1; i <= maxW; i++) { 
        const weekStart = new Date(semesterStartDate);
        weekStart.setDate(semesterStartDate.getDate() + (i - 1) * 7);

        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 6);

        const text = `Tuần ${i} (Từ ${fmtDM(weekStart)} đến ${fmtDM(weekEnd)})`;

        const option = document.createElement('option');
        option.value = String(i); option.text = text;
        selector.appendChild(option);

        if(customList) {
            const li = document.createElement('li');
            li.innerText = text; li.dataset.val = String(i);
            if (i === currentSelected) li.classList.add('selected');
            
            li.onclick = (e) => { e.stopPropagation(); selectCustomWeek(i); };
            customList.appendChild(li);
        }
    }

    /** @type {HTMLInputElement} */ (selector).value = String(currentSelected);
    
    const currentTextEl = document.getElementById('current-week-text');
    if(currentTextEl && /** @type {HTMLSelectElement} */ (selector).options[/** @type {HTMLSelectElement} */ (selector).selectedIndex]) {
        currentTextEl.innerText = /** @type {HTMLSelectElement} */ (selector).options[/** @type {HTMLSelectElement} */ (selector).selectedIndex].text;
    }
}

document.getElementById('excel-file').addEventListener('change', async function(e) {
    if (!currentUser) {
        showAlert("Vui lòng đăng nhập trước khi tải lên TKB!", "Yêu cầu đăng nhập");
        /** @type {HTMLInputElement} */ (e.target).value = '';
        return;
    }
    const file = /** @type {HTMLInputElement} */ (e.target).files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async function(event) {
        try {
            await loadScriptOnce(XLSX_CDN_URL, 'XLSX');
            const data = new Uint8Array(/** @type {ArrayBuffer} */ (event.target.result));
            const workbook = XLSX.read(data, { type: 'array' });
            const jsonArray = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
            let pendingSemesterStart = null; // chỉ GHI (biến toàn cục + DB) sau khi chèn TKB mới thành công

            const formattedData = [];
            const skipped = []; // dòng có tên môn nhưng thứ/tiết không đọc được -> phải báo, không bỏ im lặng

            // ============================================================
            // FIX: TỰ ĐỘNG DÒ LẠI "NGÀY BẮT ĐẦU HỌC KỲ" TỪ CHÍNH FILE EXCEL MỚI.
            // Trước đây semesterStartDate là mốc cũ (lưu trong user_settings, hoặc mặc định 18/05/2026).
            // Nhập TKB kỳ mới (vd bắt đầu tháng 9) không hề cập nhật lại mốc này -> "Tuần 1" vẫn bị tính
            // theo mốc tháng 5 cũ -> lịch trống trơn dù đã import đúng file. Giờ quét toàn bộ cột
            // "Thời gian học" để tìm ngày sớm nhất, lùi về đúng thứ Hai của tuần đó làm mốc "Tuần 1" mới,
            // rồi lưu lại vào Supabase để các lần đăng nhập sau vẫn giữ đúng mốc này.
            // parseVNExamDate() (shared.js): cùng 1 bộ phân tích ngày cho TKB + Lịch thi, có kiểm tra ngày
            // thật (trước đây ở đây có 2 bản parse riêng không validate: "31/02" hay chuỗi rác -> Invalid Date).
            let earliestDate = null;
            for (let i = 0; i < jsonArray.length; i++) {
                const rangeStr = String(jsonArray[i]['Thời gian học'] || '').trim();
                if (!rangeStr.includes('đến')) continue;
                const startStr = rangeStr.split('đến')[0].trim();
                const sDate = parseVNExamDate(startStr);
                if (sDate && (!earliestDate || sDate < earliestDate)) earliestDate = sDate;
            }

            if (earliestDate) {
                const dow = earliestDate.getDay(); // 0 = Chủ Nhật, 1 = Thứ 2, ...
                const diffToMonday = dow === 0 ? 6 : dow - 1;
                const newSemesterStart = new Date(earliestDate);
                newSemesterStart.setDate(earliestDate.getDate() - diffToMonday);
                // KHÔNG ghi ngay: trước đây mốc mới được lưu vào DB TRƯỚC khi biết file có hợp lệ/chèn
                // thành công không -> import lỗi vẫn làm lệch toàn bộ số tuần của TKB CŨ còn nguyên.
                pendingSemesterStart = newSemesterStart;
            }
            const effectiveSemesterStart = pendingSemesterStart || semesterStartDate;

            for (let i = 0; i < jsonArray.length; i++) {
                const row = jsonArray[i];
                
                const courseCode = String(row['Mã HP'] || row['Mã MH'] || '').trim();
                const subjectName = String(row['Tên môn'] || row['Tên môn học'] || '').trim();
                const groupId = String(row['Nhóm'] || row['Nhóm tổ'] || '').trim();
                const lecturer = String(row['Giảng viên'] || '').trim();
                const room = String(row['Phòng'] || '').trim();
                const rawDay = String(row['Thứ'] ?? '').trim();
                const day = /^(cn|chủ nhật)$/i.test(rawDay) ? 8 : parseInt(rawDay, 10);

                // Thứ phải là 2..8 (8 = Chủ Nhật) — giá trị khác làm bảng TKB ném lỗi lúc vẽ
                if (isNaN(day) || day < 2 || day > 8 || !subjectName) { if (subjectName) skipped.push(subjectName); continue; }
                
                let timeSlot = String(row['Tiết'] || '').trim();
                let startTiet = 0;
                let endTiet = 0;
                
                if (timeSlot) {
                    const match = timeSlot.match(/Tiết\s*(\d+)\s*-\s*(\d+)/i);
                    if (match) { startTiet = parseInt(match[1], 10); endTiet = parseInt(match[2], 10); }
                } else if (row['Tiết bắt đầu'] !== undefined && row['Số tiết'] !== undefined) {
                    startTiet = parseInt(row['Tiết bắt đầu'], 10);
                    endTiet = startTiet + parseInt(row['Số tiết'], 10) - 1;
                    timeSlot = `Tiết ${startTiet}-${endTiet}`;
                }

                let exactTime = String(row['Thời gian'] || '').trim();
                if (!exactTime && startTiet > 0 && endTiet > 0) {
                    if (sguPeriodStartText(startTiet) && sguPeriodEndText(endTiet)) {
                        exactTime = `${sguPeriodStartText(startTiet)} -> ${sguPeriodEndText(endTiet)}`;
                    }
                }

                let weeks = String(row['Tuần'] || row['Tuần học'] || '').trim();
                let dateRangeStr = String(row['Thời gian học'] || '').trim();
                
                if (!weeks && dateRangeStr.includes('đến')) {
                    const dates = dateRangeStr.split('đến').map(s => s.trim());
                    const sDate = dates.length === 2 ? parseVNExamDate(dates[0]) : null;
                    const eDate = dates.length === 2 ? parseVNExamDate(dates[1]) : null;
                    if (sDate && eDate) {
                        // Số NGÀY LỊCH / 7 (calendarDayDiff) thay vì chênh mili-giây: không lệch khi qua giờ mùa hè.
                        const diffStart = Math.floor(calendarDayDiff(sDate, effectiveSemesterStart) / 7);
                        const diffEnd = Math.floor(calendarDayDiff(eDate, effectiveSemesterStart) / 7);

                        const weekArr = Array(MAX_SEMESTER_WEEKS).fill('-');
                        for (let w = Math.max(0, diffStart); w <= Math.min(MAX_SEMESTER_WEEKS - 1, diffEnd); w++) {
                            weekArr[w] = ((w + 1) % 10).toString(); 
                        }
                        weeks = weekArr.join('');
                    }
                }

                if (startTiet >= 1 && endTiet >= startTiet && endTiet <= SGU_PERIOD_COUNT) { // lưới tiết chỉ có 1..SGU_PERIOD_COUNT
                    formattedData.push({
                        user_id: currentUser.id, 
                        name: subjectName, 
                        day: day,
                        time_slot: timeSlot, 
                        room: room, 
                        course_code: courseCode,
                        group_id: groupId, 
                        lecturer: lecturer, 
                        exact_time: exactTime, 
                        weeks: weeks
                    });
                } else skipped.push(subjectName);
            }

            if (formattedData.length === 0) {
                showAlert("Không tìm thấy dữ liệu TKB nào hợp lệ trong file.", "Lỗi dữ liệu");
                /** @type {HTMLInputElement} */ (e.target).value = '';
                return;
            }

            // ĐỒNG BỘ GIỮ NGUYÊN ID (thay cho "xoá hết rồi tạo lại"): buổi nào trong file khớp với buổi cũ thì
            // GIỮ dòng cũ (chỉ cập nhật nếu phòng/GV/tuần... đổi) nên ghi chú, bài tập, thùng rác gắn vào id đó
            // KHÔNG hề bị đụng tới — nhập lại đúng TKB cũ là không thêm/xoá dòng nào. Thứ tự an toàn:
            // (1) chèn buổi mới, (2) cập nhật buổi giữ lại, (3) chỉ với buổi cũ KHÔNG còn trong file mới:
            // chuyển ghi chú sang buổi cùng môn nếu có, rồi mới xoá; còn ghi chú mà không chuyển được thì GIỮ LẠI.
            const SUBJECT_COLS = 'id, name, course_code, group_id, day, time_slot, room, lecturer, exact_time, weeks';
            const { data: oldRows, error: fetchOldErr } = await sbClient.from('subjects').select(SUBJECT_COLS).eq('user_id', currentUser.id);
            if (fetchOldErr) throw new Error("Không đọc được TKB cũ để chuẩn bị đồng bộ: " + fetchOldErr.message);

            const plan = planSubjectSync(oldRows || [], formattedData);

            // Môn không còn trong file mới sẽ bị xoá VĨNH VIỄN cùng ghi chú/bài tập -> hỏi trước khi ghi bất cứ gì.
            const stillThere = buildSubjectIdRemap(plan.unmatchedOld, formattedData.map((r, i) => ({ ...r, id: i })));
            const droppedNames = [...new Set(plan.unmatchedOld.filter(r => !stillThere.has(r.id)).map(r => baseSubjectLabel(r.name)))];
            const skippedNote = skipped.length
                ? `\n\n${skipped.length} dòng trong file không đọc được thứ/tiết nên bị bỏ qua: ${[...new Set(skipped)].join(', ')}.`
                : '';
            // Có dòng bị bỏ qua mà lại sắp xoá buổi cũ -> có thể xoá nhầm buổi vẫn còn học
            if (droppedNames.length || (skipped.length && plan.unmatchedOld.length)) {
                const gone = droppedNames.length
                    ? `Các môn sau không có trong file mới và sẽ bị XOÁ VĨNH VIỄN cùng toàn bộ ghi chú/bài tập:\n\n• ${droppedNames.join('\n• ')}`
                    : `${plan.unmatchedOld.length} buổi học cũ không khớp với file mới và sẽ bị xoá.`;
                const ok = await showConfirm(`${gone}${skippedNote}\n\nTiếp tục?`, 'Xác nhận thay TKB');
                if (!ok) return;
            }

            let insertedRows = [];
            if (plan.toInsert.length) {
                const ins = await sbClient.from('subjects').insert(plan.toInsert).select('id, name, course_code, group_id, day, time_slot');
                if (ins.error) throw new Error("Supabase từ chối lưu buổi học mới (TKB cũ vẫn còn nguyên, chưa mất gì): " + ins.error.message);
                insertedRows = ins.data || [];
            }

            // Buổi giữ lại: chỉ gửi UPDATE cho dòng thật sự có thay đổi. Lỗi ở đây KHÔNG gây mất dữ liệu (dòng cũ còn nguyên).
            const SYNC_FIELDS = ['name', 'course_code', 'group_id', 'day', 'time_slot', 'room', 'lecturer', 'exact_time', 'weeks'];
            const same = (a, b) => String(a == null ? '' : a) === String(b == null ? '' : b);
            let updatedCount = 0, updateFailed = 0;
            await Promise.all(plan.matches.map(async ({ oldRow, newRow }) => {
                const patch = {};
                SYNC_FIELDS.forEach((f) => { if (!same(oldRow[f], newRow[f])) patch[f] = newRow[f]; });
                if (!Object.keys(patch).length) return;
                const { error: upErr } = await sbClient.from('subjects').update(patch).eq('id', oldRow.id).eq('user_id', currentUser.id);
                if (upErr) { updateFailed++; console.warn('[Import] Không cập nhật được buổi', oldRow.id, upErr.message); }
                else updatedCount++;
            }));

            // Buổi cũ không còn trong file mới: môn vẫn còn (chỉ đổi lịch) -> chuyển ghi chú sang buổi mới;
            // môn không còn -> xoá luôn ghi chú/bài tập. Bước nào lỗi thì giữ buổi đó để nhập lại là dọn được.
            const finalRows = plan.matches.map(({ oldRow, newRow }) => ({ ...newRow, id: oldRow.id })).concat(insertedRows);
            const goneIds = plan.unmatchedOld.map(r => r.id);
            const keepOldIds = new Set();
            if (goneIds.length) {
                const remap = buildSubjectIdRemap(plan.unmatchedOld, finalRows);
                await Promise.all(goneIds.filter(id => remap.has(id)).map(async (oldId) => {
                    const { error: moveErr } = await sbClient.from('subject_details')
                        .update({ subject_id: remap.get(oldId) }).eq('subject_id', oldId).eq('user_id', currentUser.id);
                    if (moveErr) { keepOldIds.add(oldId); console.warn('[Import] Không chuyển được ghi chú của môn', oldId, moveErr.message); }
                }));
                const dropIds = goneIds.filter(id => !remap.has(id));
                if (dropIds.length) {
                    const { error: detailErr } = await sbClient.from('subject_details')
                        .delete().in('subject_id', dropIds).eq('user_id', currentUser.id);
                    if (detailErr) { dropIds.forEach(id => keepOldIds.add(id)); console.warn('[Import] Không xoá được ghi chú môn cũ:', detailErr.message); }
                }
            }

            const idsToDelete = goneIds.filter(id => !keepOldIds.has(id));
            if (idsToDelete.length) {
                const { error: deleteErr } = await sbClient.from('subjects').delete().in('id', idsToDelete).eq('user_id', currentUser.id);
                if (deleteErr) {
                    idsToDelete.forEach(id => keepOldIds.add(id));
                    console.warn('[Import] Chưa xóa được buổi cũ:', deleteErr.message);
                }
            }
            const keptNote = keepOldIds.size
                ? `\n\nLưu ý: ${keepOldIds.size} buổi học cũ chưa xoá được do lỗi máy chủ. Hãy nhập lại file để dọn.`
                : '';
            const summary = `\n\nGiữ nguyên ${plan.matches.length - updatedCount - updateFailed} buổi, cập nhật ${updatedCount}, thêm mới ${insertedRows.length}, bỏ ${idsToDelete.filter(id => !keepOldIds.has(id)).length}.`
                + (updateFailed ? `\n${updateFailed} buổi chưa cập nhật được thông tin mới (dữ liệu cũ vẫn còn, nhập lại để thử lại).` : '');

            // Buổi cũ được GIỮ LẠI (do xoá lỗi) có chuỗi `weeks` tính theo mốc kỳ học CŨ. Dời mốc sang kỳ mới thì phải dịch
            // chuỗi này cùng số tuần, nếu không buổi cũ sẽ hiện lệch tuần.
            if (pendingSemesterStart && keepOldIds.size) {
                const offset = Math.round(calendarDayDiff(pendingSemesterStart, semesterStartDate) / 7);
                if (offset !== 0) {
                    await Promise.all(plan.unmatchedOld.filter(r => keepOldIds.has(r.id) && r.weeks).map(r => {
                        let w = String(r.weeks);
                        w = offset > 0 ? w.slice(offset) : '-'.repeat(-offset) + w;
                        return sbClient.from('subjects').update({ weeks: w.slice(0, MAX_SEMESTER_WEEKS).padEnd(MAX_SEMESTER_WEEKS, '-') }).eq('id', r.id).eq('user_id', currentUser.id);
                    }));
                }
            }

            if (pendingSemesterStart) {
                semesterStartDate = pendingSemesterStart;
                const ymd = fmtLocalDate(semesterStartDate);
                const { error: settingsErr } = await sbClient.from('user_settings')
                    .upsert({ user_id: currentUser.id, semester_start_date: ymd }, { onConflict: 'user_id' });
                if (settingsErr) console.error('[Import] Lỗi lưu mốc học kỳ mới:', settingsErr);
            }

            showAlert("Đã đồng bộ TKB thành công! Ghi chú và bài tập của các môn còn trong TKB được giữ nguyên." + summary + skippedNote + keptNote, "Hoàn tất"); 

            // FIX: TKB mới là 1 lịch học hoàn toàn khác, không được giữ nguyên tuần đang xem dở của TKB cũ
            // (vd đang ở "Tuần 20" thì nhập TKB mới vào vẫn cứ hiện tiếp "Tuần 20" vì loadTimetable() chỉ đọc
            // lại giá trị hiện có trên #week-selector). Nên chủ động đưa selector về Tuần 1 trước khi render lại.
            const weekSelectorEl = document.getElementById('week-selector');
            if (weekSelectorEl) /** @type {HTMLInputElement} */ (weekSelectorEl).value = '1';

            await loadTimetable(); 
            loadExams(); 
            
        } catch (err) { 
            showAlert(`Lỗi xử lý file:\n${err.message || 'Vui lòng kiểm tra lại định dạng file.'}`, "Lỗi hệ thống"); 
            console.error("Chi tiết lỗi:", err);
        } finally {
            /** @type {HTMLInputElement} */ (e.target).value = '';
        }
    };
    reader.onerror = () => { showAlert('Không đọc được file này.', 'Lỗi đọc file'); /** @type {HTMLInputElement} */ (e.target).value = ''; };
    reader.readAsArrayBuffer(file);
});

window.openModalById = function(id) {
    const sub = allLoadedSubjects.find(s => String(s.id) === String(id));
    if (sub) openModal(sub);
};

// Tải dữ liệu TKB từ Supabase — CHỈ gọi khi dữ liệu thật sự có thể đã đổi (mở trang lần đầu,
// vừa import Excel xong). Đổi tuần xem / đổi màu môn học không làm dữ liệu subjects đổi, nên
// các thao tác đó gọi renderTimetable() (không fetch mạng) thay vì gọi lại hàm này.
async function loadTimetable() {
    if (!currentUser) return;
    const { data: subjects, error } = await offlineRead('subjects', () => withRetry(() =>
        sbClient.from('subjects').select('*').eq('user_id', currentUser.id)
    ));
    if (error) {
        console.error('Lỗi tải TKB:', error);
        window.showAlert && window.showAlert(
            "Không thể tải Thời Khóa Biểu do máy chủ đang tạm thời gián đoạn. Vui lòng thử tải lại trang sau ít phút.",
            "Lỗi kết nối"
        );
        return;
    }

    allLoadedSubjects = subjects || [];
    renderTimetable();
}

// Vẽ lại bảng TKB + dropdown tuần + danh sách môn (dùng cho combobox màu) từ dữ liệu ĐÃ CÓ SẴN
// trong allLoadedSubjects — không đụng mạng. Tách riêng khỏi loadTimetable() để đổi tuần/đổi
// màu môn học không phải fetch lại toàn bộ bảng subjects mỗi lần.
// =========================================
// AUTO COLOR-MATCHING CHO THANH/CỘT STICKY (thay cho "blur thuần" không ổn định)
// =========================================
// Lý do đổi cách làm: backdrop-filter blur thuần (không phủ màu) tuy "tự thích ứng" về mặt lý
// thuyết, nhưng blur một mình không đủ che chữ trắng đậm bên dưới (vẫn đọc được xuyên qua), và
// backdrop-filter + position:sticky vốn nổi tiếng render không ổn định giữa các trình duyệt/
// WebView (xem ghi chú ở đầu file CSS). Giải pháp chắc chắn hơn: CHỦ ĐỘNG dò xem ngay dưới
// thanh sticky đang là thẻ môn học nào (bằng elementFromPoint), đọc đúng màu gốc (--c1) của thẻ
// đó, rồi tô màu đó lên thanh sticky (kết hợp blur nhẹ cho mềm cạnh) -> thanh luôn đổi màu khớp
// với đúng thẻ đang bị nó che, dù cuộn dọc hay cuộn ngang.