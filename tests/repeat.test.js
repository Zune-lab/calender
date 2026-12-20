const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const s = load();

test('lặp hằng ngày: đủ số ngày liên tiếp, bắt đầu đúng ngày chọn', () => {
    const d = s.expandRepeatDates('2026-12-18', 'daily', [], 2);
    assert.strictEqual(d.length, 14);
    assert.strictEqual(d[0], '2026-12-18');
    assert.strictEqual(d[13], '2026-12-31');
});

test('lặp hằng ngày: qua tháng/năm đúng', () => {
    const d = s.expandRepeatDates('2026-12-30', 'daily', [], 1);
    assert.deepStrictEqual(Array.from(d.slice(0, 4)), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
});

test('lặp theo thứ: chỉ các thứ đã chọn (T2=1..CN=7)', () => {
    // 2026-12-21 là Thứ Hai
    const d = s.expandRepeatDates('2026-12-21', 'weekly', [1, 3], 2);
    assert.deepStrictEqual(Array.from(d), ['2026-12-21', '2026-12-23', '2026-12-28', '2026-12-30']);
    const sun = s.expandRepeatDates('2026-12-20', 'weekly', [7], 3); // 20/12/2026 là Chủ nhật
    assert.deepStrictEqual(Array.from(sun), ['2026-12-20', '2026-12-27', '2027-01-03']);
});

test('không lặp / chế độ lạ: chỉ ngày bắt đầu; ngày sai: rỗng', () => {
    assert.deepStrictEqual(Array.from(s.expandRepeatDates('2026-12-18', 'none', [], 4)), ['2026-12-18']);
    assert.deepStrictEqual(Array.from(s.expandRepeatDates('hỏng', 'daily', [], 4)), []);
});

test('giới hạn: tối đa 26 tuần và 200 dòng', () => {
    assert.strictEqual(s.expandRepeatDates('2026-12-18', 'daily', [], 999).length, 182);
    assert.ok(s.expandRepeatDates('2026-12-18', 'daily', [], 26).length <= 200);
    assert.strictEqual(s.expandRepeatDates('2026-12-18', 'weekly', [], 4).length, 0); // không chọn thứ nào
});

test('lặp "đến khi tôi đổi": quy tắc lưu/đọc lại đúng', () => {
    assert.strictEqual(s.formatRepeatRule('daily', []), 'daily');
    assert.strictEqual(s.formatRepeatRule('weekly', [5, 1, 3, 1]), 'weekly:1,3,5');
    assert.strictEqual(s.formatRepeatRule('none', []), null);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(s.parseRepeatRule('daily'))), { mode: 'daily', weekdays: [] });
    assert.deepStrictEqual(JSON.parse(JSON.stringify(s.parseRepeatRule('weekly:1,3,5'))), { mode: 'weekly', weekdays: [1, 3, 5] });
    assert.strictEqual(s.parseRepeatRule('weekly:'), null);
    assert.strictEqual(s.parseRepeatRule(null), null);
});

test('lặp "đến khi tôi đổi": khoảng ngày gồm cả 2 đầu, đúng thứ', () => {
    const daily = s.repeatDatesBetween('2026-12-30', '2027-01-02', 'daily', []);
    assert.deepStrictEqual(Array.from(daily), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    // 2026-12-21 là Thứ Hai: T2 + T4 trong 2 tuần
    const weekly = s.repeatDatesBetween('2026-12-21', '2027-01-03', 'weekly', [1, 3]);
    assert.deepStrictEqual(Array.from(weekly), ['2026-12-21', '2026-12-23', '2026-12-28', '2026-12-30']);
    assert.strictEqual(s.repeatDatesBetween('2026-12-21', '2026-12-20', 'daily', []).length, 0);
    assert.strictEqual(s.repeatDatesBetween('hỏng', '2026-12-20', 'daily', []).length, 0);
});

test('lặp "đến khi tôi đổi": 84 ngày hằng ngày vẫn trong giới hạn dòng', () => {
    assert.strictEqual(s.repeatDatesBetween('2026-12-20', '2027-03-14', 'daily', []).length, 85);
});
