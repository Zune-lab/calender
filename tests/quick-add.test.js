const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const esbuild = require('esbuild');

const mod = { exports: {} };
new Function('module', esbuild.buildSync({ entryPoints: [path.join(__dirname, '../core/quick-add.ts')], format: 'cjs', charset: 'utf8', write: false }).outputFiles[0].text)(mod);
const { parseQuickAdd } = mod.exports;

const now = new Date(2026, 11, 31, 10, 0); // thứ Năm
const read = (s) => {
    const q = parseQuickAdd(s, now);
    return [q.title, q.date ? `${q.date.getDate()}/${q.date.getMonth() + 1}/${q.date.getFullYear()}` : '', q.start ?? '', q.end ?? '', q.duration ?? ''];
};

test('thêm nhanh: đọc câu tiếng Việt', () => {
    for (const [input, ...want] of [
        ['học toán 7h tối mai 2 tiếng', 'học toán', '1/1/2027', 1140, '', 120],
        ['họp nhóm 14:30 thứ 2', 'họp nhóm', '4/1/2027', 870, '', ''],
        ['đá bóng tối nay 7h30', 'đá bóng', '31/12/2026', 1170, '', ''],
        ['ôn thi từ 8h đến 10h 5/1', 'ôn thi', '5/1/2027', 480, 600, ''],
        ['chạy bộ 6 giờ rưỡi sáng chủ nhật 45 phút', 'chạy bộ', '3/1/2027', 390, '', 45],
        ['ăn sáng 7h', 'ăn sáng', '', 420, '', ''],
        ['gặp Mai', 'gặp Mai', '', '', '', ''],
        ['đọc chương 3', 'đọc chương 3', '', '', '', ''],
        ['nộp bài 31/2', 'nộp bài 31/2', '', '', '', ''],
    ]) assert.deepStrictEqual(read(input), want, input);
});
