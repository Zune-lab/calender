const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const s = load();

test('gộp môn: bỏ hậu tố thực hành/nhóm, giữ số học phần', () => {
    for (const n of ['Lập trình Web (TH)', 'Lập trình Web - N1', 'Lập trình Web (Thực hành)', 'Lập trình Web - Nhóm 2 (LT)']) {
        assert.strictEqual(s.baseSubjectKey(n), 'lập trình web', n);
    }
    assert.notStrictEqual(s.baseSubjectKey('Giáo dục thể chất (1)'), s.baseSubjectKey('Giáo dục thể chất (2)'));
    assert.notStrictEqual(s.baseSubjectKey('Giáo dục quốc phòng - an ninh I'), s.baseSubjectKey('Giáo dục quốc phòng - an ninh II'));
});
