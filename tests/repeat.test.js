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
