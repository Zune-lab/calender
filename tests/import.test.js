// Chạy đúng handler nhập TKB trong tkb/js/calendar-1b-tabs-week.js với Supabase giả.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { load, read } = require('./load');

const core = require('esbuild').transformSync(read('tkb/js/calendar-1b-tabs-week.ts'), { loader: 'ts' }).code;
const handlerSource = core.slice(
    core.indexOf('function onExcelPicked'),
    core.indexOf('window.openModalById'),
).replace(/^export /gm, '');

const ROWS = [{
    'Mã MH': '200', 'Tên môn học': 'Môn mới', 'Nhóm tổ': '1', 'Thứ': '2',
    'Tiết bắt đầu': 1, 'Số tiết': 2, 'Thời gian học': '04/01/27 đến 12/04/27',
}];

const seed = () => ({
    subjects: [{ id: 1, user_id: 'u', name: 'Môn cũ', course_code: '100', day: 3, time_slot: 'Tiết 1-2' }],
    subject_details: [{ id: 1, user_id: 'u', subject_id: 1 }],
    user_settings: [],
});

async function runImport(db, { confirm = true, fail = '', rows = ROWS } = {}) {
    let handler, finished, nextId = 1000;
    const done = new Promise((r) => { finished = r; });
    const from = (table) => {
        let op = 'select', value;
        const filters = [];
        const q = {
            select: () => q,
            insert: (v) => { op = 'insert'; value = v; return q; },
            update: (v) => { op = 'update'; value = v; return q; },
            upsert: (v) => { op = 'upsert'; value = v; return q; },
            delete: () => { op = 'delete'; return q; },
            eq: (k, v) => { filters.push((r) => r[k] === v); return q; },
            in: (k, v) => { filters.push((r) => v.includes(r[k])); return q; },
            then(resolve) {
                if (fail === `${table}.${op}`) return resolve({ data: null, error: { message: 'giả lập' } });
                const match = (r) => filters.every((f) => f(r));
                let data = db[table].filter(match);
                if (op === 'insert') { data = value.map((v) => ({ ...v, id: nextId++ })); db[table].push(...data); }
                if (op === 'update') data.forEach((r) => Object.assign(r, value));
                if (op === 'upsert') db[table] = [value];
                if (op === 'delete') {
                    // Khoá ngoại: không xoá được môn còn ghi chú
                    if (table === 'subjects' && db.subject_details.some((d) => data.some((s) => s.id === d.subject_id))) {
                        return resolve({ error: { message: 'foreign key' } });
                    }
                    db[table] = db[table].filter((r) => !match(r));
                }
                resolve({ data: data.map((r) => ({ ...r })), error: null });
            },
        };
        return q;
    };
    const ctx = load({
        Uint8Array,
        XLSX: { read: () => ({ SheetNames: ['a'], Sheets: { a: {} } }), utils: { sheet_to_json: () => rows } },
        XLSX_CDN_URL: '', loadScriptOnce: async () => {},
        sbClient: { from }, currentUser: { id: 'u' }, tkbState: { semesterStartDate: new Date(2026, 7, 3) },
        showAlert() {}, showConfirm: async () => confirm, loadTimetable: async () => {}, loadExams() {},
        document: {
            getElementById: (id) => (id === 'excel-file' ? { addEventListener: (_, h) => { handler = h; } } : null),
            addEventListener() {},
        },
        FileReader: class {
            readAsArrayBuffer() { Promise.resolve(this.onload({ target: { result: [] } })).then(finished); }
        },
    });
    vm.runInContext(handlerSource, ctx);
    const target = { files: [{}], value: 'x' };
    await handler.call(target, { target });
    await done;
}

const names = (db) => db.subjects.map((s) => s.name);

test('môn không còn trong file bị xoá cùng ghi chú', async () => {
    const db = seed();
    await runImport(db);
    assert.deepStrictEqual(names(db), ['Môn mới']);
    assert.strictEqual(db.subject_details.length, 0);
});

test('huỷ xác nhận thì không đổi gì', async () => {
    const db = seed();
    await runImport(db, { confirm: false });
    assert.deepStrictEqual(db, seed());
});

test('môn đổi lịch thì ghi chú đi theo', async () => {
    const db = seed();
    Object.assign(db.subjects[0], { name: 'Môn mới', course_code: '200', day: 6 });
    await runImport(db);
    assert.strictEqual(db.subjects.length, 1);
    assert.strictEqual(db.subject_details[0].subject_id, db.subjects[0].id);
});

test('chuyển ghi chú lỗi thì giữ buổi cũ', async () => {
    const db = seed();
    Object.assign(db.subjects[0], { name: 'Môn mới', course_code: '200', day: 6 });
    await runImport(db, { fail: 'subject_details.update' });
    assert.ok(db.subjects.some((s) => s.id === 1));
    assert.strictEqual(db.subject_details[0].subject_id, 1);
});

for (const fail of ['subjects.insert', 'subject_details.delete', 'subjects.delete']) {
    test(`lỗi ${fail}: nhập lại thì sạch`, async () => {
        const db = seed();
        await runImport(db, { fail });
        await runImport(db);
        assert.deepStrictEqual(names(db), ['Môn mới']);
        assert.strictEqual(db.subject_details.length, 0);
    });
}

test('file không có dòng hợp lệ thì không xoá gì', async () => {
    const db = seed();
    await runImport(db, { rows: [{ a: 'b' }] });
    assert.deepStrictEqual(db, seed());
});

test('nhập TKB: dòng không đọc được tiết thì hỏi trước khi xoá, huỷ là giữ nguyên', async () => {
    const db = seed();
    db.subjects.push({ id: 2, user_id: 'u', name: 'Môn mới', course_code: '200', day: 5, time_slot: 'Tiết 4-5' });
    const before = JSON.stringify(db);
    const rows = [...ROWS, { ...ROWS[0], 'Thứ': '5', 'Tiết bắt đầu': '', 'Số tiết': '' },
        { 'Mã MH': '100', 'Tên môn học': 'Môn cũ', 'Thứ': '3', 'Tiết bắt đầu': 1, 'Số tiết': 2 }];
    await runImport(db, { confirm: false, rows });
    assert.strictEqual(JSON.stringify(db), before);
});
