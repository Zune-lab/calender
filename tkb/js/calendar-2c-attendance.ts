// @ts-check
import { byId, fmtDM, dayLabelVN, baseSubjectKey, offlineRead, OfflineStore, parseLocalDateStr, fmtLocalDate, subjectSessions, attendanceDays } from '../../core/shared';
import type { ClassMark, ClassSession } from '../../core/shared';
import { loadClassMarks } from './calendar-5-planner-blocks';
import { tkbState } from './calendar-0-state';
import { sbClient, currentUser } from './calendar-1-core';
// ===== calendar-2c-attendance.ts ===== đánh dấu cúp tiết / lớp nghỉ trong popup môn học.
// Bảng class_absences (supabase/attendance_setup.sql) khoá theo TÊN MÔN GỐC + ngày + tiết bắt đầu,
// nên nhập lại TKB (dòng subjects đổi id) không làm mất đánh dấu.

let _seq = 0;

export async function loadAttendance(subject: Subject) {
    const seq = ++_seq;
    const key = baseSubjectKey(subject.name);
    const summary = byId('attendance-summary');
    const list = byId('attendance-list');
    list.innerHTML = '';
    summary.textContent = 'Attendance: loading...';

    const sessions = subjectSessions(tkbState.allLoadedSubjects.filter(s => baseSubjectKey(s.name) === key), tkbState.semesterStartDate);
    const { data, error } = await offlineRead('absences:' + key, () =>
        sbClient.from('class_absences').select('class_date, start_period, kind, periods').eq('user_id', currentUser.id).eq('subject_key', key));
    if (seq !== _seq) return; // đã mở môn khác
    if (error) {
        console.error('[Attendance] Failed to load:', error.message);
        summary.textContent = 'Attendance: could not load';
        return;
    }
    render(key, sessions, data as ClassMark[], seq);
}

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
type Day = ReturnType<typeof attendanceDays>[number];

function render(key: string, sessions: ClassSession[], marks: ClassMark[], seq: number) {
    const days = attendanceDays(sessions, marks, new Date());
    const held = days.filter(d => d.status !== 'off'); // thầy cho nghỉ thì không tính vào tổng
    const skipped = held.filter(d => d.status === 'skip').length;
    const attended = held.filter(d => !d.status && d.ended).length;
    byId('attendance-summary').textContent =
        `Attended ${attended} · Skipped ${skipped} · Left ${held.length - skipped - attended} (of ${held.length} sessions)`;

    const list = byId('attendance-list');
    list.innerHTML = '';
    // Buổi đã bắt đầu (mới nhất trước), rồi tới các buổi sắp tới (báo trước: sẽ cúp hoặc thầy cho nghỉ).
    const ordered = [...days.filter(d => d.started).reverse(), ...days.filter(d => !d.started)];
    ordered.forEach(day => {
        const d = parseLocalDateStr(day.date)!;
        const li = document.createElement('li');
        const label = document.createElement('span');
        // Mỗi chữ là một đoạn riêng để phần dịch nhận ra được
        label.append(dayLabelVN((d.getDay() + 6) % 7 + 2), ` ${fmtDM(d)} · `, day.part, ` · ${hhmm(day.startMin)} – ${hhmm(day.endMin)}`);

        // Nút chọn liền nhau thay cho <select>: menu của trình duyệt trắng lạc lõng trên nền tối
        const choices = document.createElement('div');
        choices.className = 'att-seg';
        choices.setAttribute('role', 'group');
        ([['', day.started ? 'Attended' : 'Upcoming'], ['skip', day.started ? 'Skipped' : 'Will skip'], ['off', 'Class cancelled']]).forEach(([value, text]) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.dataset.kind = value;
            btn.textContent = text;
            btn.setAttribute('aria-pressed', String(day.status === value));
            btn.addEventListener('click', () => { if (day.status !== value) save(key, sessions, marks, day, value, choices, seq); });
            choices.appendChild(btn);
        });

        li.append(label, choices);
        list.appendChild(li);
    });
}

// Một lựa chọn áp dụng cho mọi ca trong buổi
async function save(key: string, sessions: ClassSession[], marks: ClassMark[], day: Day, value: string, choices: HTMLElement, seq: number) {
    const rows: ClassMark[] = day.blocks.map(b => ({ class_date: b.date, start_period: b.startPeriod, kind: value, periods: b.periods }));
    const starts = rows.map(r => r.start_period);
    choices.querySelectorAll('button').forEach(b => { b.disabled = true; });
    const { error } = value
        ? await sbClient.from('class_absences').upsert(rows.map(r => ({ user_id: currentUser.id, subject_key: key, ...r })), { onConflict: 'user_id,subject_key,class_date,start_period' })
        : await sbClient.from('class_absences').delete().eq('user_id', currentUser.id).eq('subject_key', key).eq('class_date', day.date).in('start_period', starts);
    if (seq !== _seq) return;
    if (error) {
        console.error('[Attendance] Failed to save:', error.message);
        showAlert('Could not save. Check your connection and try again.', 'Connection error');
    } else {
        const kept = marks.filter(m => !(m.class_date === day.date && starts.includes(m.start_period)));
        marks.splice(0, marks.length, ...kept, ...(value ? rows : []));
        OfflineStore.set('absences:' + key, marks);
        loadClassMarks(true); // lịch tuần + thống kê theo ngay
    }
    render(key, sessions, marks, seq); // lỗi thì nút chọn quay về giá trị cũ
}
