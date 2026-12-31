// @ts-check
import { byId, fmtDM, dayLabelVN, baseSubjectKey, offlineRead, OfflineStore, parseLocalDateStr, fmtLocalDate, subjectSessions, attendanceSummary } from '../../core/shared';
import type { ClassMark, ClassSession } from '../../core/shared';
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

function render(key: string, sessions: ClassSession[], marks: ClassMark[], seq: number) {
    const now = new Date();
    const today = fmtLocalDate(now), minute = now.getHours() * 60 + now.getMinutes();
    const sum = attendanceSummary(sessions, marks, now);
    byId('attendance-summary').textContent =
        `Attended ${sum.attended} · Skipped ${sum.skipped} · Left ${sum.remaining} (of ${sum.total} periods)`;

    const list = byId('attendance-list');
    list.innerHTML = '';
    const started = (s: ClassSession) => s.date < today || (s.date === today && minute >= s.startMin);
    // Buổi đã bắt đầu (mới nhất trước), rồi tới các buổi sắp tới (chỉ để báo lớp nghỉ).
    const ordered = [...sessions.filter(started).reverse(), ...sessions.filter(s => !started(s))];
    ordered.forEach(s => {
        const mark = marks.find(m => m.class_date === s.date && m.start_period === s.startPeriod);
        const d = parseLocalDateStr(s.date)!;
        const li = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = `${dayLabelVN((d.getDay() + 6) % 7 + 2)} ${fmtDM(d)} · period ${s.startPeriod}-${s.startPeriod + s.periods - 1}`;

        const select = document.createElement('select');
        select.add(new Option(started(s) ? 'Attended' : 'Upcoming', ''));
        if (started(s)) {
            for (let n = s.periods; n >= 1; n--) select.add(new Option(n === s.periods ? 'Skipped' : `Skipped ${n} period${n > 1 ? 's' : ''}`, String(n)));
        }
        select.add(new Option('Class cancelled', 'off'));
        select.value = !mark ? '' : mark.kind === 'off' ? 'off' : String(Math.min(s.periods, mark.periods));
        select.addEventListener('change', () => save(key, sessions, marks, s, select, seq));

        li.append(label, select);
        list.appendChild(li);
    });
}

async function save(key: string, sessions: ClassSession[], marks: ClassMark[], s: ClassSession, select: HTMLSelectElement, seq: number) {
    const value = select.value;
    const row: ClassMark = { class_date: s.date, start_period: s.startPeriod, kind: value === 'off' ? 'off' : 'skip', periods: value === 'off' ? s.periods : Number(value) };
    select.disabled = true;
    const { error } = value
        ? await sbClient.from('class_absences').upsert({ user_id: currentUser.id, subject_key: key, ...row }, { onConflict: 'user_id,subject_key,class_date,start_period' })
        : await sbClient.from('class_absences').delete().eq('user_id', currentUser.id).eq('subject_key', key).eq('class_date', s.date).eq('start_period', s.startPeriod);
    if (seq !== _seq) return;
    if (error) {
        console.error('[Attendance] Failed to save:', error.message);
        showAlert('Could not save. Check your connection and try again.', 'Connection error');
    } else {
        const i = marks.findIndex(m => m.class_date === s.date && m.start_period === s.startPeriod);
        if (i >= 0) marks.splice(i, 1);
        if (value) marks.push(row);
        OfflineStore.set('absences:' + key, marks);
    }
    render(key, sessions, marks, seq); // lỗi thì ô chọn quay về giá trị cũ
}
