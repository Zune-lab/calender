// Kiểm tra chiến lược cache của sw.js bằng môi trường giả lập (không cần trình duyệt):
//  - JS/CSS có ?v= : cache-first theo ĐÚNG url, khác ?v thì KHÔNG được trả bản cũ
//  - HTML          : network-first, mất mạng mới dùng cache
//  - font/ảnh      : cache-first (bỏ qua query)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ORIGIN = 'https://example.com';
const code = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

function makeSw({ online = true } = {}) {
    const store = new Map(); // url -> Response
    const fetched = [];
    const handlers = {};
    const cache = {
        match: async (req, opts = {}) => {
            const url = typeof req === 'string' ? req : req.url;
            const key = opts.ignoreSearch ? url.split('?')[0] : url;
            for (const [k, v] of store) if ((opts.ignoreSearch ? k.split('?')[0] : k) === key) return v.clone();
            return undefined;
        },
        put: async (req, res) => { store.set(typeof req === 'string' ? req : req.url, res); },
        add: async () => {},
    };
    const ctx = {
        URL, Request, Response, Promise, setTimeout, clearTimeout, console,
        self: {
            location: { hostname: 'example.com', origin: ORIGIN },
            registration: { scope: ORIGIN + '/' },
            addEventListener: (t, fn) => { handlers[t] = fn; },
            skipWaiting() {},
        },
        caches: { open: async () => cache, match: (r, o) => cache.match(r, o), keys: async () => [], delete: async () => true },
        fetch: async (req) => {
            fetched.push(req.url);
            if (!online) throw new TypeError('offline');
            return new Response('NET:' + req.url, { status: 200 });
        },
    };
    vm.createContext(ctx);
    vm.runInContext(code, ctx);
    const request = (url, init = {}) => new Request(url, init);
    const run = async (req) => {
        let p;
        handlers.fetch({ request: req, respondWith: (x) => { p = x; } });
        return p ? (await p).text() : null;
    };
    return { store, fetched, run, request, ctx, handlers };
}

const put = (sw, url, body) => sw.store.set(url, new Response(body, { status: 200 }));

test('JS/CSS có ?v: trúng cache thì không gọi mạng', async () => {
    const sw = makeSw();
    put(sw, `${ORIGIN}/core/shared.js?v=aaaa1111`, 'CACHED');
    assert.strictEqual(await sw.run(sw.request(`${ORIGIN}/core/shared.js?v=aaaa1111`)), 'CACHED');
    assert.deepStrictEqual(sw.fetched, []);
});

test('JS/CSS có ?v khác (HTML mới, cache cũ): phải lấy từ mạng, không trả bản cũ', async () => {
    const sw = makeSw();
    put(sw, `${ORIGIN}/core/shared.js?v=aaaa1111`, 'OLD');
    assert.strictEqual(await sw.run(sw.request(`${ORIGIN}/core/shared.js?v=bbbb2222`)), `NET:${ORIGIN}/core/shared.js?v=bbbb2222`);
    assert.strictEqual(sw.fetched.length, 1);
});

test('icon/favicon có ?v khác (đổi icon): phải lấy từ mạng, không trả icon cũ', async () => {
    const sw = makeSw();
    put(sw, `${ORIGIN}/assets/icon-192.png?v=aaaa1111`, 'OLD-ICON');
    assert.strictEqual(await sw.run(sw.request(`${ORIGIN}/assets/icon-192.png?v=aaaa1111`)), 'OLD-ICON');
    assert.deepStrictEqual(sw.fetched, []);
    assert.strictEqual(await sw.run(sw.request(`${ORIGIN}/assets/icon-192.png?v=bbbb2222`)), `NET:${ORIGIN}/assets/icon-192.png?v=bbbb2222`);
    assert.strictEqual(sw.fetched.length, 1);
});

test('HTML: network-first, mất mạng mới dùng cache', async () => {
    const online = makeSw();
    put(online, `${ORIGIN}/index.html`, 'OLD-HTML');
    assert.strictEqual(await online.run(online.request(`${ORIGIN}/index.html`, { headers: { accept: 'text/html' } })), `NET:${ORIGIN}/index.html`);

    const offline = makeSw({ online: false });
    put(offline, `${ORIGIN}/index.html`, 'OLD-HTML');
    assert.strictEqual(await offline.run(offline.request(`${ORIGIN}/index.html`, { headers: { accept: 'text/html' } })), 'OLD-HTML');
});

test('font/ảnh không có ?v: cache-first, không gọi mạng', async () => {
    const sw = makeSw();
    put(sw, `${ORIGIN}/vendor/fonts/inter-latin-wght-normal.woff2`, 'FONT');
    assert.strictEqual(await sw.run(sw.request(`${ORIGIN}/vendor/fonts/inter-latin-wght-normal.woff2`)), 'FONT');
    assert.deepStrictEqual(sw.fetched, []);
});

test('request tới domain khác (Supabase) không bị service worker can thiệp', async () => {
    const sw = makeSw();
    assert.strictEqual(await sw.run(sw.request('https://abc.supabase.co/rest/v1/subjects')), null);
});

test('bấm thông báo: ghi lại đích trước khi mở app (iOS hay làm mất query/postMessage)', async () => {
    const sw = makeSw();
    let opened;
    sw.ctx.self.clients = { matchAll: async () => [], openWindow: async (u) => { opened = u; } };
    let done;
    sw.handlers.notificationclick({
        action: '', waitUntil: (p) => { done = p; },
        notification: { close() {}, data: { snooze: { id: 'a', date: '2026-12-29' }, url: `${ORIGIN}/tkb/calendar.html?snooze=a&date=2026-12-29` } },
    });
    await done;
    const saved = await sw.store.get(`${ORIGIN}/__notif-click`).json();
    assert.strictEqual(saved.url, opened);
});
