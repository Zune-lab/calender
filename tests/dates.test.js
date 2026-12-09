const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const s = load();
const ymd = (d) => d && s.fmtLocalDate(d);

test('đọc ngày thi: các định dạng được hỗ trợ', () => {
    for (const str of ['05/01/2027', '05/01/27', '05-01-2027', '2027-01-05']) {
        assert.strictEqual(ymd(s.parseVNExamDate(str)), '2027-01-05', str);
    }
});

test('đọc ngày thi: từ chối ngày không có thật và chuỗi rác', () => {
    for (const str of ['31/02/2027', '00/01/2027', '1/13/2027', 'abc', '', null]) {
        assert.strictEqual(s.parseVNExamDate(str), null, String(str));
    }
});

test('số tuần đổi đúng vào thứ Hai và bị chặn ở tuần tối đa', () => {
    const start = new Date(2027, 0, 4);
    assert.strictEqual(s.calcCurrentWeekNumber(new Date(2027, 0, 10, 23, 59), start), 1);
    assert.strictEqual(s.calcCurrentWeekNumber(new Date(2027, 0, 11), start), 2);
    assert.strictEqual(s.calcCurrentWeekNumber(new Date(2028, 0, 1), start, 20), 20);
});

test('buổi học theo chuỗi tuần', () => {
    assert.ok(s.isSubjectActiveInWeek({ weeks: '1-3' }, 0));
    assert.ok(!s.isSubjectActiveInWeek({ weeks: '1-3' }, 1));
    assert.ok(!s.isSubjectActiveInWeek({ weeks: '1-3' }, 3));
    assert.ok(s.isSubjectActiveInWeek({ weeks: '' }, 5));
    assert.ok(!s.isSubjectActiveInWeek({ weeks: '--------------------' }, 0));
});
