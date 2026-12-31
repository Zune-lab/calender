const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const s = load();
const rows = [{ day: 2, time_slot: 'Tiết 1 - 3', weeks: '12-4' }];
const sessions = s.subjectSessions(rows, new Date(2026, 8, 7));

test('subjectSessions: chỉ sinh buổi ở tuần có học, không trùng dòng', () => {
    const dates = s.subjectSessions([...rows, ...rows], new Date(2026, 8, 7)).map((x) => x.date);
    assert.deepStrictEqual(Array.from(dates), ['2026-09-07', '2026-09-14', '2026-09-28']);
});

test('attendanceSummary: cúp một phần, lớp nghỉ, buổi chưa tới', () => {
    const marks = [
        { class_date: '2026-09-07', start_period: 1, kind: 'skip', periods: 2 },
        { class_date: '2026-09-14', start_period: 1, kind: 'off', periods: 3 },
    ];
    const sum = s.attendanceSummary(sessions, marks, new Date(2026, 8, 20, 12, 0));
    assert.deepStrictEqual({ ...sum }, { attended: 1, skipped: 2, remaining: 3, total: 6 });
});
