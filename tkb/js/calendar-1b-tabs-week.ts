// @ts-check
import { byId, lsSet, STORAGE_KEYS, signOutAndClear, lsGet, lsRemove, appUrl, MAX_SEMESTER_WEEKS, calcCurrentWeekNumber, fmtDM, loadScriptOnce, parseVNExamDate, sguPeriodStartText, sguPeriodEndText, calendarDayDiff, SGU_PERIOD_COUNT, planSubjectSync, buildSubjectIdRemap, baseSubjectLabel, fmtLocalDate, offlineRead, withRetry } from '../../core/shared';
import { sbClient, currentUser, XLSX_CDN_URL } from './calendar-1-core';
import { initDayPlanner } from './calendar-5-planner-ui';
import { tkbState } from './calendar-0-state';
import { plannerGetMonday } from './calendar-4-planner-notify';
import { loadPlannerBlocks } from './calendar-5-planner-blocks';
import { openModal } from './calendar-2b-subject-modal';
import { renderTimetable } from './calendar-2-timetable';
// ===== calendar-1b-tabs-week.ts ===== menu hồ sơ, chuyển tab, chọn tuần, nhập Excel, tải TKB
// Tách ra từ calendar-1-core.ts.

// =========================================
// 1.2. LOGIC CHO DROPDOWN MENU KÍNH MỜ
// =========================================
window.toggleProfileDropdown = function(e) {
    e.stopPropagation();
    const dropdown = byId('profile-dropdown-list');
    const container = byId('profile-dropdown-container');
    
    dropdown.classList.toggle('hidden-dropdown');
    
    // Đảo chiều mũi tên khi mở menu
    const arrow = container.querySelector('.select-arrow');
    if (arrow) {
        if (!dropdown.classList.contains('hidden-dropdown')) {
            (arrow as HTMLElement).style.transform = 'rotate(180deg)';
        } else {
            (arrow as HTMLElement).style.transform = 'none';
        }
    }
};

// Ẩn menu khi click ra ngoài
document.addEventListener('click', function(e) {
    const container = document.getElementById('profile-dropdown-container');
    const dropdown = byId('profile-dropdown-list');
    if (container && dropdown && !container.contains((e.target as Node))) {
        dropdown.classList.add('hidden-dropdown');
        const arrow = container.querySelector('.select-arrow');
        if (arrow) (arrow as HTMLElement).style.transform = 'none';
    }
});

window.logout = async function() { 
    // Nhớ Tab hiện tại trước khi Logout
    const activeTabLi = document.querySelector('.nav-links li.active');
    if (activeTabLi) {
        lsSet(STORAGE_KEYS.targetTab, (activeTabLi as HTMLElement).dataset.tab || 'timetable');
    }

    await signOutAndClear(sbClient);
}

// Tiêu đề header theo từng tab (trước đây khai báo riêng trong applyTargetTabInstant, còn switchTab
// nhận từ onclick của HTML -> 2 nguồn có thể lệch nhau).
const TAB_TITLES = { timetable: 'Timetable', exams: 'Semester Exams', settings: 'Workspace Settings', planner: 'Daily Planner' };

// Áp trạng thái giao diện của 1 tab (active nav, pane, tiêu đề, nút Nhập, khởi tạo Kế Hoạch).
// Dùng chung cho chuyển tab bằng tay (switchTab) và nhảy tab lúc mở trang (applyTargetTabInstant) —
// trước đây 2 hàm này chép nguyên khối logic giống hệt nhau.
export function applyTabState(tabId: string, titleText?: string) {
    document.querySelectorAll('[data-tab]').forEach(el => el.classList.remove('active'));
    document.querySelectorAll(`[data-tab="${tabId}"]`).forEach(el => el.classList.add('active'));

    document.querySelectorAll('.tab-pane').forEach(pane => pane.classList.remove('active'));
    const pane = document.getElementById(`tab-${tabId}`);
    if (pane) pane.classList.add('active');

    const title = titleText || TAB_TITLES[tabId as keyof typeof TAB_TITLES];
    const topbarTitle = document.getElementById('topbar-title');
    if (topbarTitle && title) topbarTitle.innerText = title;

    // Icon nhỏ kế bên tiêu đề header — chỉ hiện khi đang ở tab Kế Hoạch Ngày
    const topbarIcon = document.getElementById('topbar-title-icon');
    if (topbarIcon) topbarIcon.style.display = (tabId === 'planner') ? 'flex' : 'none';

    const importLabel = document.getElementById('top-import-label');
    const importText = document.getElementById('top-import-text');
    if (importLabel && importText) {
        const importConfig = {
            timetable: { forId: 'excel-file', text: 'Import timetable' },
            exams: { forId: 'excel-exam-file', text: 'Import exams' },
        }[tabId as 'timetable' | 'exams'];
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
        tkbState.plannerWeekStart = plannerGetMonday(new Date());
        initDayPlanner();
        loadPlannerBlocks();
    }
}

window.switchTab = function(tabId, element, titleText) {
    if (element.classList.contains('active')) return; 

    // Đổi tab ngay trên mọi cỡ màn hình: dữ liệu nằm sẵn trong trang nên không cần phủ loader
    applyTabState(tabId, titleText);

    const dock = element.closest('.mobile-bottom-nav');
    if (dock) {
        dock.classList.remove('jelly');
        void ((dock as HTMLElement)).offsetWidth; // ép reflow để hiệu ứng chạy lại mỗi lần bấm
        dock.classList.add('jelly');
    }
}

export function applyTargetTabInstant() {
    const target = lsGet(STORAGE_KEYS.targetTab);
    lsRemove(STORAGE_KEYS.targetTab); 
    if (!target || !document.querySelector(`[data-tab="${target}"]`)) return;
    applyTabState(target);
}

// navigateWithFade() giờ nằm ở bg-sync.ts (dùng chung với index.ts, tránh lặp code)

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

export function initWeekSelector(maxW = MAX_SEMESTER_WEEKS) {
    window.maxSemesterWeek = maxW;
    const selector = document.getElementById('week-selector');
    const customList = document.getElementById('week-options-list');
    if (!selector) return;

    let currentSelected = parseInt((selector as HTMLInputElement).value);

    selector.innerHTML = '';
    if(customList) customList.innerHTML = '';

    // Dùng hàm calcCurrentWeekNumber() ở shared.ts — CHUNG công thức với index.ts (Dashboard),
    // thay vì Math.ceil trực tiếp trên mili-giây (diffTime) như trước, vốn có thể lệch 1 tuần
    // với cách tính Math.floor theo ngày ở nơi khác, đúng vào lúc nửa đêm giao giữa 2 tuần.
    const now = new Date();
    const autoCurrentWeek = calcCurrentWeekNumber(now, tkbState.semesterStartDate, maxW);

    if (!currentSelected || isNaN(currentSelected)) currentSelected = autoCurrentWeek;
    if (currentSelected > maxW) currentSelected = maxW;

    for(let i = 1; i <= maxW; i++) { 
        const weekStart = new Date(tkbState.semesterStartDate);
        weekStart.setDate(tkbState.semesterStartDate.getDate() + (i - 1) * 7);

        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 6);

        const text = `Week ${i} (${fmtDM(weekStart)} to ${fmtDM(weekEnd)})`;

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

    (selector as HTMLInputElement).value = String(currentSelected);
    
    const currentTextEl = document.getElementById('current-week-text');
    if(currentTextEl && (selector as HTMLSelectElement).options[(selector as HTMLSelectElement).selectedIndex]) {
        currentTextEl.innerText = (selector as HTMLSelectElement).options[(selector as HTMLSelectElement).selectedIndex].text;
    }
}

// Phần chung của 2 nút nhập Excel (TKB và Lịch thi): kiểm tra đăng nhập, đọc file, báo lỗi,
// và xoá giá trị input để chọn lại cùng file vẫn kích hoạt 'change'.
export function onExcelPicked(inputId: string, loginMessage: string, handle: any) {
    byId(inputId).addEventListener('change', (e) => {
        const input = (e.target as HTMLInputElement);
        if (!currentUser) {
            showAlert(loginMessage, "Login required");
            input.value = '';
            return;
        }
        const file = input.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                await loadScriptOnce(XLSX_CDN_URL, 'XLSX');
                const data = new Uint8Array((event.target?.result as ArrayBuffer));
                await handle(XLSX.read(data, { type: 'array' }));
            } catch (err: any) {
                showAlert(`Could not process the file:\n${err.message || 'Please check the file format.'}`, "System error");
                console.error("Error details:", err);
            } finally {
                input.value = '';
            }
        };
        reader.onerror = () => { showAlert('Could not read this file.', 'File error'); input.value = ''; };
        reader.readAsArrayBuffer(file);
    });
}

onExcelPicked('excel-file', 'Please log in before uploading a timetable!', async (workbook: any) => {
    const jsonArray = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
    let pendingSemesterStart: any = null; // chỉ GHI (biến toàn cục + DB) sau khi chèn TKB mới thành công

    const formattedData: any[] = [];
    const skipped: any[] = []; // dòng có tên môn nhưng thứ/tiết không đọc được -> phải báo, không bỏ im lặng

    // ============================================================
    // FIX: TỰ ĐỘNG DÒ LẠI "NGÀY BẮT ĐẦU HỌC KỲ" TỪ CHÍNH FILE EXCEL MỚI.
    // Trước đây semesterStartDate là mốc cũ (lưu trong user_settings, hoặc mặc định 18/05/2026).
    // Nhập TKB kỳ mới (vd bắt đầu tháng 9) không hề cập nhật lại mốc này -> "Tuần 1" vẫn bị tính
    // theo mốc tháng 5 cũ -> lịch trống trơn dù đã import đúng file. Giờ quét toàn bộ cột
    // "Thời gian học" để tìm ngày sớm nhất, lùi về đúng thứ Hai của tuần đó làm mốc "Tuần 1" mới,
    // rồi lưu lại vào Supabase để các lần đăng nhập sau vẫn giữ đúng mốc này.
    // parseVNExamDate() (shared.ts): cùng 1 bộ phân tích ngày cho TKB + Lịch thi, có kiểm tra ngày
    // thật (trước đây ở đây có 2 bản parse riêng không validate: "31/02" hay chuỗi rác -> Invalid Date).
    let earliestDate: any = null;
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
    const effectiveSemesterStart = pendingSemesterStart || tkbState.semesterStartDate;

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
        showAlert("No valid timetable data found in the file.", "Data error");
        return;
    }

    // ĐỒNG BỘ GIỮ NGUYÊN ID (thay cho "xoá hết rồi tạo lại"): buổi nào trong file khớp với buổi cũ thì
    // GIỮ dòng cũ (chỉ cập nhật nếu phòng/GV/tuần... đổi) nên ghi chú, bài tập, thùng rác gắn vào id đó
    // KHÔNG hề bị đụng tới — nhập lại đúng TKB cũ là không thêm/xoá dòng nào. Thứ tự an toàn:
    // (1) chèn buổi mới, (2) cập nhật buổi giữ lại, (3) chỉ với buổi cũ KHÔNG còn trong file mới:
    // chuyển ghi chú sang buổi cùng môn nếu có, rồi mới xoá; còn ghi chú mà không chuyển được thì GIỮ LẠI.
    const SUBJECT_COLS = 'id, name, course_code, group_id, day, time_slot, room, lecturer, exact_time, weeks';
    const { data: oldRows, error: fetchOldErr } = await sbClient.from('subjects').select(SUBJECT_COLS).eq('user_id', currentUser.id);
    if (fetchOldErr) throw new Error("Could not read the old timetable to prepare the sync: " + fetchOldErr.message);

    const plan = planSubjectSync(oldRows || [], formattedData);

    // Môn không còn trong file mới sẽ bị xoá VĨNH VIỄN cùng ghi chú/bài tập -> hỏi trước khi ghi bất cứ gì.
    const stillThere = buildSubjectIdRemap(plan.unmatchedOld, formattedData.map((r, i) => ({ ...r, id: i })));
    const droppedNames = [...new Set(plan.unmatchedOld.filter(r => !stillThere.has(r.id)).map(r => baseSubjectLabel(r.name)))];
    const skippedNote = skipped.length
        ? `\n\n${skipped.length} rows had an unreadable day or period and were skipped: ${[...new Set(skipped)].join(', ')}.`
        : '';
    // Có dòng bị bỏ qua mà lại sắp xoá buổi cũ -> có thể xoá nhầm buổi vẫn còn học
    if (droppedNames.length || (skipped.length && plan.unmatchedOld.length)) {
        const gone = droppedNames.length
            ? `These subjects are not in the new file and will be PERMANENTLY DELETED with all their notes and tasks:\n\n• ${droppedNames.join('\n• ')}`
            : `${plan.unmatchedOld.length} old classes do not match the new file and will be deleted.`;
        const ok = await showConfirm(`${gone}${skippedNote}\n\nContinue?`, 'Replace timetable');
        if (!ok) return;
    }

    let insertedRows: any[] = [];
    if (plan.toInsert.length) {
        const ins = await sbClient.from('subjects').insert(plan.toInsert).select('id, name, course_code, group_id, day, time_slot');
        if (ins.error) throw new Error("Supabase rejected the new classes (the old timetable is untouched): " + ins.error.message);
        insertedRows = ins.data || [];
    }

    // Buổi giữ lại: chỉ gửi UPDATE cho dòng thật sự có thay đổi. Lỗi ở đây KHÔNG gây mất dữ liệu (dòng cũ còn nguyên).
    const SYNC_FIELDS: (keyof Subject)[] = ['name', 'course_code', 'group_id', 'day', 'time_slot', 'room', 'lecturer', 'exact_time', 'weeks'];
    const same = (a: any, b: any) => String(a == null ? '' : a) === String(b == null ? '' : b);
    let updatedCount = 0, updateFailed = 0;
    await Promise.all(plan.matches.map(async ({ oldRow, newRow }) => {
        const patch: Record<string, any> = {};
        SYNC_FIELDS.forEach((f) => { if (!same(oldRow[f], newRow[f])) patch[f] = newRow[f]; });
        if (!Object.keys(patch).length) return;
        const { error: upErr } = await sbClient.from('subjects').update(patch).eq('id', oldRow.id).eq('user_id', currentUser.id);
        if (upErr) { updateFailed++; console.warn('[Import] Could not update class', oldRow.id, upErr.message); }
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
            if (moveErr) { keepOldIds.add(oldId); console.warn('[Import] Could not move notes of subject', oldId, moveErr.message); }
        }));
        const dropIds = goneIds.filter(id => !remap.has(id));
        if (dropIds.length) {
            const { error: detailErr } = await sbClient.from('subject_details')
                .delete().in('subject_id', dropIds).eq('user_id', currentUser.id);
            if (detailErr) { dropIds.forEach(id => keepOldIds.add(id)); console.warn('[Import] Could not delete old subject notes:', detailErr.message); }
        }
    }

    const idsToDelete = goneIds.filter(id => !keepOldIds.has(id));
    if (idsToDelete.length) {
        const { error: deleteErr } = await sbClient.from('subjects').delete().in('id', idsToDelete).eq('user_id', currentUser.id);
        if (deleteErr) {
            idsToDelete.forEach(id => keepOldIds.add(id));
            console.warn('[Import] Old classes not deleted:', deleteErr.message);
        }
    }
    const keptNote = keepOldIds.size
        ? `\n\nNote: ${keepOldIds.size} old classes could not be deleted because of a server error. Import the file again to clean up.`
        : '';
    const summary = `\n\nKept ${plan.matches.length - updatedCount - updateFailed}, updated ${updatedCount}, added ${insertedRows.length}, removed ${idsToDelete.filter(id => !keepOldIds.has(id)).length}.`
        + (updateFailed ? `\n${updateFailed} classes were not updated (old data is kept; import again to retry).` : '');

    // Buổi cũ được GIỮ LẠI (do xoá lỗi) có chuỗi `weeks` tính theo mốc kỳ học CŨ. Dời mốc sang kỳ mới thì phải dịch
    // chuỗi này cùng số tuần, nếu không buổi cũ sẽ hiện lệch tuần.
    if (pendingSemesterStart && keepOldIds.size) {
        const offset = Math.round(calendarDayDiff(pendingSemesterStart, tkbState.semesterStartDate) / 7);
        if (offset !== 0) {
            await Promise.all(plan.unmatchedOld.filter(r => keepOldIds.has(r.id) && r.weeks).map(r => {
                let w = String(r.weeks);
                w = offset > 0 ? w.slice(offset) : '-'.repeat(-offset) + w;
                return sbClient.from('subjects').update({ weeks: w.slice(0, MAX_SEMESTER_WEEKS).padEnd(MAX_SEMESTER_WEEKS, '-') }).eq('id', r.id).eq('user_id', currentUser.id);
            }));
        }
    }

    if (pendingSemesterStart) {
        tkbState.semesterStartDate = pendingSemesterStart;
        const ymd = fmtLocalDate(tkbState.semesterStartDate);
        const { error: settingsErr } = await sbClient.from('user_settings')
            .upsert({ user_id: currentUser.id, semester_start_date: ymd }, { onConflict: 'user_id' });
        if (settingsErr) console.error('[Import] Failed to save the new semester start:', settingsErr);
    }

    showAlert("Timetable synced! Notes and tasks of subjects still in the timetable were kept." + summary + skippedNote + keptNote, "Done"); 

    // FIX: TKB mới là 1 lịch học hoàn toàn khác, không được giữ nguyên tuần đang xem dở của TKB cũ
    // (vd đang ở "Tuần 20" thì nhập TKB mới vào vẫn cứ hiện tiếp "Tuần 20" vì loadTimetable() chỉ đọc
    // lại giá trị hiện có trên #week-selector). Nên chủ động đưa selector về Tuần 1 trước khi render lại.
    const weekSelectorEl = document.getElementById('week-selector');
    if (weekSelectorEl) (weekSelectorEl as HTMLInputElement).value = '1';

    await loadTimetable(); 
    loadExams();
});

window.openModalById = function(id) {
    const sub = tkbState.allLoadedSubjects.find(s => String(s.id) === String(id));
    if (sub) openModal(sub);
};

// Tải dữ liệu TKB từ Supabase — CHỈ gọi khi dữ liệu thật sự có thể đã đổi (mở trang lần đầu,
// vừa import Excel xong). Đổi tuần xem / đổi màu môn học không làm dữ liệu subjects đổi, nên
// các thao tác đó gọi renderTimetable() (không fetch mạng) thay vì gọi lại hàm này.
export async function loadTimetable() {
    if (!currentUser) return;
    const { data: subjects, error } = await offlineRead('subjects', () => withRetry(() =>
        sbClient.from('subjects').select('*').eq('user_id', currentUser.id)
    ));
    if (error) {
        console.error('Failed to load the timetable:', error);
        window.showAlert && window.showAlert(
            "The server is temporarily unavailable, so the timetable could not be loaded. Please reload in a few minutes.",
            "Connection error"
        );
        return;
    }

    tkbState.allLoadedSubjects = subjects || [];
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