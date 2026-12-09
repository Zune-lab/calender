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
