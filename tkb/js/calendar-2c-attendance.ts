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

// Danh sách nổi: bấm ra ngoài hoặc nhấn Esc thì đóng
const closeBox = (target?: Node) => {
    const box = byId('attendance-box') as HTMLDetailsElement;
    if (box.open && !(target && box.contains(target))) box.open = false;
};
document.addEventListener('pointerdown', e => closeBox(e.target as Node));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeBox(); });

export async function loadAttendance(subject: Subject) {
    const seq = ++_seq;
    (byId('attendance-box') as HTMLDetailsElement).open = false; // mở môn khác thì danh sách đóng sẵn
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
    const keep = list.childElementCount ? list.scrollTop : null; // vẽ lại sau khi bấm chọn thì đứng yên tại chỗ
    list.innerHTML = '';
    // Theo đúng thứ tự ngày. Buổi sắp tới gần nhất được tô viền.
    const next = days.find(d => !d.started);
    days.forEach(day => {
        const d = parseLocalDateStr(day.date)!;
        const li = document.createElement('li');
        li.className = day === next ? 'is-next' : day.started ? 'is-past' : '';
        const label = document.createElement('span');
        // Mỗi chữ là một đoạn riêng để phần dịch nhận ra được
        const date = document.createElement('b'), weekday = document.createElement('span'), time = document.createElement('small');
        date.textContent = fmtDM(d);
        weekday.append(dayLabelVN((d.getDay() + 6) % 7 + 2));
        time.append(day.part, ` · ${hhmm(day.startMin)} – ${hhmm(day.endMin)}`);
        label.append(date, weekday, time);

        // Không chọn gì = đi học bình thường / sắp tới, nên chỉ cần 2 nút; bấm lại nút đang chọn để bỏ
        const choices = document.createElement('div');
        choices.className = 'att-seg';
        choices.setAttribute('role', 'group');
        ([['skip', day.started ? 'Skipped' : 'Will skip'], ['off', 'Class cancelled']]).forEach(([value, text]) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.dataset.kind = value;
            btn.textContent = text;
            btn.setAttribute('aria-pressed', String(day.status === value));
            btn.addEventListener('click', () => save(key, sessions, marks, day, day.status === value ? '' : value, choices, seq));
            choices.appendChild(btn);
        });

        li.append(label, choices);
        list.appendChild(li);
    });

    if (keep !== null) { list.scrollTop = keep; return; }
    // Mở ra là thấy buổi vừa học ở trên cùng, ngay dưới là buổi sắp tới. Mục đang đóng thì cuộn lúc mở.
    const box = byId('attendance-box') as HTMLDetailsElement;
    const rows = list.children as HTMLCollectionOf<HTMLElement>;
    const first = Math.max(0, days.filter(d => d.started).length - 1);
    const jump = () => { if (box.open && rows[first]) list.scrollTop = rows[first].offsetTop; };
    box.ontoggle = () => { jump(); if (box.open) deal(rows, first); };
    requestAnimationFrame(jump);
}

// Bấm mở mục: các buổi đang nhìn thấy trải ra lần lượt từ trên xuống
function deal(rows: HTMLCollectionOf<HTMLElement>, first: number) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    Array.from(rows).slice(first, first + 7).forEach((row, i) =>
        row.animate([{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }],
            { duration: 240, delay: i * 45, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'backwards' }));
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
