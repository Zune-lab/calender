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

test('bản deploy có đủ file các trang HTML tham chiếu', () => {
    const missing = [];
    for (const page of ['index.html', 'tkb/calendar.html', 'profile/profile.html']) {
        const html = fs.readFileSync(path.join(site, page), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
        for (const [, ref] of html.matchAll(/<(?:script|link|img)\b[^>]*?\s(?:src|href)="([^"#?]+)/g)) {
            if (/^(https?:|data:|\/\/)/.test(ref)) continue;
            if (!fs.existsSync(path.join(site, path.dirname(page), ref))) missing.push(`${page}: ${ref}`);
        }
    }
    assert.deepStrictEqual(missing, []);
});

const jsFiles = (dir) => fs.readdirSync(path.join(site, dir)).filter((f) => f.endsWith('.js')).map((f) => `${dir}/${f}`);

test('bản deploy: sw.js có version theo hash và precache đủ file mà các trang dùng', () => {
    const sw = fs.readFileSync(path.join(site, 'sw.js'), 'utf8');
    assert.match(sw, /sgu-workspace-[0-9a-f]{10}/);
    const entries = JSON.parse(sw.match(/APP_SHELL_RELATIVE\s*=\s*(\[[^\]]*\])/)[1]);
    const list = entries.map((e) => e.split('?')[0]); // JS/CSS có hậu tố ?v=<hash nội dung>
    for (const f of ['index.html', 'tkb/calendar.html', 'profile/profile.html', 'core/tkb.bundle.js', 'core/tkb.bundle.css', 'assets/icon-192.png', 'vendor/supabase.js']) {
        assert.ok(list.includes(f), `thiếu ${f} trong precache`);
    }
    assert.ok(!list.includes('sw.js') && !list.includes('vendor/xlsx.full.min.js'), 'sw.js và thư viện nạp lười không được precache');
});

test('bản deploy: JS/CSS của app được minify nhưng giữ tên hàm toàn cục cho onclick trong HTML', () => {
    const min = fs.readFileSync(path.join(site, 'core/tkb.bundle.js'), 'utf8');
    const sources = ['core/supabase-config.ts', 'core/shared.ts', 'core/theme.ts', 'core/bg-sync.ts', ...fs.readdirSync(path.join(root, 'tkb/js')).map((f) => `tkb/js/${f}`)];
    assert.ok(min.length < sources.reduce((n, f) => n + read(f).length, 0) * 0.8, 'core/tkb.bundle.js chưa được minify');
    const names = new Set();
    for (const page of ['index.html', 'tkb/calendar.html', 'profile/profile.html']) {
        for (const [, h] of read(page).matchAll(/\son[a-z]+="([^"]*)"/g)) {
            for (const [, n] of h.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) names.add(n);
        }
    }
    const all = [...jsFiles('home'), ...jsFiles('core'), ...jsFiles('tkb/js')]
        .map((f) => fs.readFileSync(path.join(site, f), 'utf8')).join('\n');
    const builtin = new Set(['if', 'alert', 'confirm', 'return', 'function']);
    const missing = [...names].filter((n) => !builtin.has(n) && !new RegExp(`(function\\s+${n}\\b|\\b${n}\\s*=|window\\.${n}\\b)`).test(all));
    assert.deepStrictEqual(missing, []);
});

test('bản deploy: mọi trang có CSP và script inline đều được cấp hash', () => {
    for (const page of ['index.html', 'tkb/calendar.html', 'profile/profile.html']) {
        const html = fs.readFileSync(path.join(site, page), 'utf8');
        const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
        for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
            assert.ok(csp.includes(require('node:crypto').createHash('sha256').update(code).digest('base64')), `${page}: thiếu hash`);
        }
    }
});

test('bản deploy: manifest, icon thông báo và url() trong CSS đều trỏ tới file có thật', () => {
    const missing = [];
    const manifest = JSON.parse(fs.readFileSync(path.join(site, 'manifest.json'), 'utf8'));
    for (const i of manifest.icons) if (!fs.existsSync(path.join(site, i.src.split('?')[0]))) missing.push(`manifest: ${i.src}`);
    const sw = fs.readFileSync(path.join(site, 'sw.js'), 'utf8');
    for (const [, ref] of sw.matchAll(/scopedUrl\(["']([^"']+\.(?:png|html))["']\)/g)) {
        if (!fs.existsSync(path.join(site, ref))) missing.push(`sw.js: ${ref}`);
    }
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const file of walk(site).filter((f) => f.endsWith('.css') && !f.includes(`${path.sep}vendor${path.sep}`))) {
        const css = fs.readFileSync(file, 'utf8');
        for (const [, ref] of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
            if (/^(data:|https?:|#)/.test(ref)) continue;
            if (!fs.existsSync(path.join(path.dirname(file), ref.split(/[?#]/)[0]))) missing.push(`${path.relative(site, file)}: ${ref}`);
        }
    }
    assert.deepStrictEqual(missing, []);
});
