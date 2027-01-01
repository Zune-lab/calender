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

test('attendanceDays: gộp ca cùng buổi, tách sáng/chiều, cúp và thầy cho nghỉ', () => {
    const at = (date, startPeriod, startMin, endMin) => ({ date, startPeriod, periods: 2, startMin, endMin });
    const list = [at('2026-09-07', 1, 420, 520), at('2026-09-07', 3, 540, 700), at('2026-09-07', 6, 780, 880), at('2026-09-14', 1, 420, 520)];
    const marks = [
        { class_date: '2026-09-07', start_period: 3, kind: 'skip', periods: 2 },
        { class_date: '2026-09-14', start_period: 1, kind: 'off', periods: 2 },
    ];
    const days = s.attendanceDays(list, marks, new Date(2026, 8, 10, 12, 0));
    assert.deepStrictEqual([...days.map((d) => `${d.part}:${d.blocks.length}:${d.status}`)], ['Morning:2:skip', 'Afternoon:1:', 'Morning:1:off']);
});

test('classAbsence: đi học, cúp một phần, cúp quá số tiết, lớp nghỉ', () => {
    assert.deepStrictEqual({ ...s.classAbsence(3) }, { off: false, missed: 0 });
    assert.deepStrictEqual({ ...s.classAbsence(3, { kind: 'skip', periods: 2 }) }, { off: false, missed: 2 });
    assert.deepStrictEqual({ ...s.classAbsence(3, { kind: 'skip', periods: 5 }) }, { off: false, missed: 3 });
    assert.deepStrictEqual({ ...s.classAbsence(3, { kind: 'off', periods: 3 }) }, { off: true, missed: 3 });
});
