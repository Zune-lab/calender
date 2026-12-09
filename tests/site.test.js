// Mọi file mà service worker và các trang HTML tham chiếu phải có trong bản deploy.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { read } = require('./load');

const root = path.join(__dirname, '..');
const site = path.join(root, '_site');
execFileSync(process.execPath, [path.join(root, 'scripts/build-site.js')]);

test('bản deploy có đủ file service worker precache', () => {
    const list = read('sw.js').match(/APP_SHELL_RELATIVE = \[([\s\S]*?)\];/)[1].replace(/\/\/.*$/gm, '');
    const files = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).concat('tkb/calendar.html');
    assert.ok(files.length > 20);
    assert.deepStrictEqual(files.filter((f) => !fs.existsSync(path.join(site, f))), []);
});

test('bản deploy có đủ file các trang HTML tham chiếu', () => {
    const missing = [];
    for (const page of ['index.html', 'tkb/calendar.html', 'profile/profile.html']) {
        const html = read(page).replace(/<!--[\s\S]*?-->/g, '');
        for (const [, ref] of html.matchAll(/<(?:script|link|img)\b[^>]*?\s(?:src|href)="([^"#?]+)/g)) {
            if (/^(https?:|data:|\/\/)/.test(ref)) continue;
            if (!fs.existsSync(path.join(site, path.dirname(page), ref))) missing.push(`${page}: ${ref}`);
        }
    }
    assert.deepStrictEqual(missing, []);
});

test('bản deploy: sw.js có version theo hash và precache đủ file mà các trang dùng', () => {
    const sw = fs.readFileSync(path.join(site, 'sw.js'), 'utf8');
    assert.match(sw, /sgu-workspace-[0-9a-f]{10}/);
    const list = JSON.parse(sw.match(/APP_SHELL_RELATIVE\s*=\s*(\[[^\]]*\])/)[1]);
    for (const f of ['index.html', 'tkb/calendar.html', 'profile/profile.html', 'tkb/calendar-1-core.js', 'icon-192.png', 'vendor/supabase.js']) {
        assert.ok(list.includes(f), `thiếu ${f} trong precache`);
    }
    assert.ok(!list.includes('sw.js') && !list.includes('vendor/xlsx.full.min.js'), 'sw.js và thư viện nạp lười không được precache');
});

test('bản deploy: JS/CSS của app được minify nhưng giữ tên hàm toàn cục cho onclick trong HTML', () => {
    const min = fs.readFileSync(path.join(site, 'shared.js'), 'utf8');
    assert.ok(min.length < read('shared.js').length * 0.8, 'shared.js chưa được minify');
    const names = new Set();
    for (const page of ['index.html', 'tkb/calendar.html', 'profile/profile.html']) {
        for (const [, h] of read(page).matchAll(/\son[a-z]+="([^"]*)"/g)) {
            for (const [, n] of h.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) names.add(n);
        }
    }
    const all = ['index.js', 'shared.js', 'bg-sync.js', 'profile/profile.js', ...fs.readdirSync(path.join(site, 'tkb')).filter((f) => f.endsWith('.js')).map((f) => 'tkb/' + f)]
        .map((f) => fs.readFileSync(path.join(site, f), 'utf8')).join('\n');
    const builtin = new Set(['if', 'alert', 'confirm', 'return', 'function']);
    const missing = [...names].filter((n) => !builtin.has(n) && !new RegExp(`(function\\s+${n}\\b|\\b${n}\\s*=|window\\.${n}\\b)`).test(all));
    assert.deepStrictEqual(missing, []);
});
