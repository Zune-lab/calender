const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

// Phần tử giả có animate()/getAnimations() để kiểm tra weekSlideIn mà không cần trình duyệt.
function fakeEl(pending = []) {
    const calls = [];
    return {
        calls,
        getAnimations: () => pending,
        animate(frames, opts) { calls.push({ frames, opts }); return {}; },
    };
}
function env(reduceMotion = false) {
    const s = load({ matchMedia: () => ({ matches: reduceMotion }) });
    s.Element = function () {};
    s.Element.prototype.animate = () => {};
    return s;
}

test('weekDirection: sau = +1, trước = -1, cùng tuần = 0', () => {
    const s = env();
    assert.strictEqual(s.weekDirection(3, 4), 1);
    assert.strictEqual(s.weekDirection(9, 2), -1);
    assert.strictEqual(s.weekDirection(5, 5), 0);
});

test('weekSlideIn: tuần sau trượt từ phải, tuần trước trượt từ trái, trễ theo step', () => {
    const s = env();
    const [a, b] = [fakeEl(), fakeEl()];
    s.weekSlideIn([a, b], 1, { dist: 30, stagger: 40, step: (el, i) => i });
    assert.match(a.calls[0].frames[0].transform, /translateX\(30px\)/);
    assert.strictEqual(a.calls[0].opts.delay, 0);
    assert.strictEqual(b.calls[0].opts.delay, 40);
    assert.strictEqual(a.calls[0].opts.fill, 'backwards'); // chờ tới lượt vẫn ẩn, kết thúc không nháy

    const c = fakeEl();
    s.weekSlideIn([c], -1, { dist: 30 });
    assert.match(c.calls[0].frames[0].transform, /translateX\(-30px\)/);
});

test('weekSlideIn: trục dọc, dist 0 chỉ mờ dần, bước trễ bị chặn bởi maxSteps', () => {
    const s = env();
    const y = fakeEl(), f = fakeEl(), far = fakeEl();
    s.weekSlideIn([y], 1, { axis: 'y', dist: 20 });
    assert.match(y.calls[0].frames[0].transform, /translateY\(20px\)/);
    s.weekSlideIn([f], 1, { dist: 0 });
    assert.strictEqual(f.calls[0].frames[0].transform, undefined);
    s.weekSlideIn([far], 1, { stagger: 10, maxSteps: 3, step: () => 99 });
    assert.strictEqual(far.calls[0].opts.delay, 30);
});

test('weekSlideIn: không animate khi dir = 0 hoặc người dùng bật giảm chuyển động', () => {
    const s = env();
    const a = fakeEl();
    s.weekSlideIn([a], 0);
    assert.strictEqual(a.calls.length, 0);
    const r = env(true), b = fakeEl();
    r.weekSlideIn([b], 1);
    assert.strictEqual(b.calls.length, 0);
});

test('weekSlideIn: huỷ lượt trượt cũ khi bấm đổi tuần liên tiếp, không đụng animation khác', () => {
    const s = env();
    let cancelled = 0, other = 0;
    const el = fakeEl([
        { id: 'week-slide', cancel: () => cancelled++ },
        { id: 'something-else', cancel: () => other++ },
    ]);
    s.weekSlideIn([el], 1);
    assert.strictEqual(cancelled, 1);
    assert.strictEqual(other, 0);
});
