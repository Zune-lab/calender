// Gom đúng các file web cần vào _site/ để deploy lên GitHub Pages (không kèm test, SQL, mã native...).
// Ngoài việc copy, bản deploy còn được: (1) minify JS/CSS của app (file nguồn giữ nguyên để đọc/sửa),
// (2) tự sinh danh sách precache + số version cache cho service worker (khỏi phải tăng tay).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const out = path.join(root, '_site');
const ENTRIES = [
    'index.html', 'sw.js', 'manifest.json', 'LICENSE',
    'assets', 'core', 'home', 'profile', 'tkb', 'vendor',
];
// Thư viện nặng chỉ nạp khi cần (loadScriptOnce) -> không precache để lần cài app đầu không tải thêm ~1 MB.
// Font latin-ext chỉ cần khi có ký tự hiếm (không phải tiếng Việt) -> cũng tải khi cần.
const LAZY_VENDOR = new Set(['vendor/xlsx.full.min.js', 'vendor/html2canvas-pro.min.js', 'vendor/fonts/inter-latin-ext-wght-normal.woff2']);

function walk(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}
const rel = (f) => path.relative(out, f).split(path.sep).join('/');

fs.rmSync(out, { recursive: true, force: true });
for (const entry of ENTRIES) {
    // .d.ts (khai báo kiểu chỉ để kiểm tra lúc dev) không đưa vào bản deploy
    fs.cpSync(path.join(root, entry), path.join(out, entry), { recursive: true, filter: (src) => !src.endsWith('.d.ts') });
}

// 0a) core/ là ES module: gói theo import thành 1 script thường core/core.js, rồi bỏ các file nguồn khỏi bản deploy.
esbuild.buildSync({ entryPoints: [path.join(root, 'core/index.ts')], bundle: true, format: 'iife', target: 'es2022', charset: 'utf8', outfile: path.join(out, 'core/core.js') });
// profile/ cũng là module: gói kèm core/ thành profile/profile.js (trang này không cần core.js riêng).
esbuild.buildSync({ entryPoints: [path.join(root, 'profile/profile.ts')], bundle: true, format: 'iife', target: 'es2022', charset: 'utf8', outfile: path.join(out, 'profile/profile.js') });
fs.rmSync(path.join(out, 'profile/profile.ts'));
// home/ cũng vậy: gói từ main.ts thành home/main.js.
esbuild.buildSync({ entryPoints: [path.join(root, 'home/main.ts')], bundle: true, format: 'iife', target: 'es2022', charset: 'utf8', outfile: path.join(out, 'home/main.js') });
for (const file of walk(path.join(out, 'home'))) if (file.endsWith('.ts')) fs.rmSync(file);
for (const file of walk(path.join(out, 'core'))) if (file.endsWith('.ts')) fs.rmSync(file);

// 0) File .ts -> .js cùng tên (chỉ bỏ kiểu; kiểm tra kiểu là việc của `npm run typecheck`). HTML vẫn trỏ tới .js.
for (const file of walk(out)) {
    if (!file.endsWith('.ts')) continue;
    fs.writeFileSync(file.replace(/\.ts$/, '.js'), esbuild.transformSync(fs.readFileSync(file, 'utf8'), { loader: 'ts', target: 'es2022' }).code);
    fs.rmSync(file);
}

// 0b) Gộp các file JS của trang lịch thành 1 (giữ đúng thứ tự thẻ <script> trong HTML) -> bớt ~15 lượt tải.
//     Được vì đây là script thường dùng chung global scope. Mã nguồn vẫn chia file như cũ.
{
    const page = path.join(out, 'tkb/calendar.html');
    const html = fs.readFileSync(page, 'utf8');
    const run = /(?:<script src="js\/[^"]+\.js"><\/script>\s*)+/;
    const block = html.match(run);
    if (!block) throw new Error('calendar.html: không tìm thấy các thẻ <script src="js/..."> để gộp');
    const files = [...block[0].matchAll(/src="(js\/[^"]+)"/g)].map((m) => path.join(out, 'tkb', m[1]));
    fs.writeFileSync(path.join(out, 'tkb/js/calendar.bundle.js'), files.map((f) => fs.readFileSync(f, 'utf8')).join('\n;\n'));
    files.forEach((f) => fs.rmSync(f));
    fs.writeFileSync(page, html.replace(run, () => '<script src="js/calendar.bundle.js"></script>\n'));
}

// 0c) Gộp CSS và JS của mỗi trang (giữ đúng thứ tự thẻ, không đụng vendor/*.js) -> bớt lượt tải lúc mở lần đầu.
//     File gộp đặt trong core/ vì shared.js suy ra gốc app từ vị trí của chính nó; url() trong CSS được tính lại theo core/.
{
    const merged = new Set();
    for (const [page, name] of [['index.html', 'home'], ['tkb/calendar.html', 'tkb'], ['profile/profile.html', 'profile']]) {
        const file = path.join(out, page);
        const dir = path.posix.dirname(page);
        let html = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
        const bundle = (tag, ext, join, make) => {
            const parts = [];
            let at = -1;
            html = html.replace(tag, (m, ref) => {
                if (/^(https?:|data:|\/\/)/.test(ref) || /(^|\/)vendor\/.*\.js$/.test(ref)) return m;
                const src = path.posix.join(dir, ref);
                merged.add(src);
                let code = fs.readFileSync(path.join(out, src), 'utf8');
                if (ext === 'css') {
                    code = code.replace(/url\(\s*(["']?)(?![a-z]+:|\/|#)([^"')]+)\1\s*\)/gi,
                        (_, q, u) => `url(${q}${path.posix.relative('core', path.posix.join(path.posix.dirname(src), u))}${q})`);
                }
                parts.push(code);
                if (at >= 0) return '';
                at = 0;
                return '\u0000';
            });
            const target = `core/${name}.bundle.${ext}`;
            fs.writeFileSync(path.join(out, target), parts.join(join));
            html = html.replace('\u0000', () => make(path.posix.relative(dir, target)));
        };
        bundle(/<link rel="stylesheet" href="([^"]+)">/g, 'css', '\n', (u) => `<link rel="stylesheet" href="${u}">`);
        bundle(/<script src="([^"]+)"><\/script>/g, 'js', '\n;\n', (u) => `<script src="${u}"></script>`);
        fs.writeFileSync(file, html);
    }
    merged.forEach((f) => fs.rmSync(path.join(out, f)));
}

// 1) Minify JS/CSS của app. Không đụng vendor/ (đã .min). Script thường (không module) nên esbuild
//    KHÔNG đổi tên biến/hàm cấp cao nhất -> các file dùng chung global scope và onclick="..." trong HTML vẫn chạy.
let before = 0;
let after = 0;
for (const file of walk(out)) {
    const r = rel(file);
    if (r === 'sw.js' || r.startsWith('vendor/') || !/\.(js|css)$/.test(r)) continue; // sw.js minify ở bước 2, sau khi chèn danh sách
    const src = fs.readFileSync(file, 'utf8');
    const res = esbuild.transformSync(src, {
        loader: r.endsWith('.css') ? 'css' : 'js',
        minify: true,
        target: 'es2022',
        legalComments: 'none',
    });
    fs.writeFileSync(file, res.code);
    before += Buffer.byteLength(src);
    after += Buffer.byteLength(res.code);
}

// 1b) Minify HTML (bỏ comment + thụt lề; KHÔNG gộp khoảng trắng giữa các thẻ nên không đổi hiển thị) và gắn ?v=<hash nội dung>
//     vào <script src> / <link rel=stylesheet> cục bộ. HTML luôn lấy mới từ mạng (network-first) còn JS/CSS đã có ?v thì service worker
//     phục vụ THẲNG từ cache (cache-first) -> mở lại app không phải hỏi mạng ~30 file nữa, và vì URL đổi theo nội dung nên không bao giờ
//     bị lệch phiên bản giữa HTML mới và JS/CSS cũ.
const PAGES = ['index.html', 'tkb/calendar.html', 'profile/profile.html'];
const shortHash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 8);
const versioned = new Set(); // đường dẫn (tương đối _site) của file được gắn ?v=
let htmlBefore = 0;
let htmlAfter = 0;
for (const page of PAGES) {
    const file = path.join(out, page);
    const src = fs.readFileSync(file, 'utf8');
    let html = src
        .replace(/<!--(?!\[if)[\s\S]*?-->/g, '')
        .replace(/[ \t]+$/gm, '')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/\n{2,}/g, '\n');
    html = html.replace(/(<script\b[^>]*?\ssrc="|<link\b[^>]*?\srel="(?:stylesheet|icon|apple-touch-icon)"[^>]*?\shref=")([^"?#]+\.(?:js|css|png|svg|ico))"/g, (m, head, ref) => {
        if (/^(https?:|data:|\/\/)/.test(ref)) return m;
        const target = path.join(path.dirname(file), ref);
        if (!fs.existsSync(target)) return m;
        versioned.add(rel(target));
        return `${head}${ref}?v=${shortHash(target)}"`;
    });
    fs.writeFileSync(file, html);
    htmlBefore += Buffer.byteLength(src);
    htmlAfter += Buffer.byteLength(html);
}

// 1c) Icon trong manifest.json cũng gắn ?v=<hash nội dung>: đổi icon là URL đổi theo, nên trình duyệt/Android
//     (WebAPK) nhận ra manifest đã đổi và tải icon mới, thay vì giữ icon cũ theo URL cũ. Cùng lý do với favicon ở trên.
{
    const mf = path.join(out, 'manifest.json');
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
    for (const icon of m.icons || []) {
        const target = path.join(out, icon.src);
        if (!fs.existsSync(target)) continue;
        versioned.add(rel(target));
        icon.src = `${icon.src}?v=${shortHash(target)}`;
    }
    fs.writeFileSync(mf, JSON.stringify(m));
}

// 2) Service worker: precache = mọi file trong bản deploy (trừ chính sw.js, LICENSE, thư viện nạp lười);
//    version cache = hash nội dung -> đổi bất kỳ file nào là cache cũ tự bị dọn, không phải nhớ tăng số.
const shell = walk(out).map(rel)
    .filter((r) => r !== 'sw.js' && !/(^|\/)LICENSE(\.txt)?$/.test(r) && !LAZY_VENDOR.has(r))
    .sort();
const hash = crypto.createHash('sha256');
for (const r of shell) hash.update(r).update(fs.readFileSync(path.join(out, r)));
const version = hash.digest('hex').slice(0, 10);
// Mục precache của file có ?v phải KHỚP TỪNG KÝ TỰ URL mà trang yêu cầu thì cache-first mới trúng
const shellUrls = shell.map((r) => (versioned.has(r) ? `${r}?v=${shortHash(path.join(out, r))}` : r));

const swPath = path.join(out, 'sw.js');
let sw = fs.readFileSync(swPath, 'utf8');
const listRe = /APP_SHELL_RELATIVE\s*=\s*\[[\s\S]*?\];/;
const nameRe = /CACHE_NAME\s*=\s*'[^']*';/;
if (!listRe.test(sw) || !nameRe.test(sw)) throw new Error('sw.js: không tìm thấy APP_SHELL_RELATIVE / CACHE_NAME để tự sinh');
sw = sw.replace(listRe, () => `APP_SHELL_RELATIVE = ${JSON.stringify(shellUrls)};`)
    .replace(nameRe, `CACHE_NAME = 'sgu-workspace-${version}';`);
const swMin = esbuild.transformSync(sw, { loader: 'js', minify: true, target: 'es2022', legalComments: 'none' }).code;
fs.writeFileSync(swPath, swMin);
before += Buffer.byteLength(sw);
after += Buffer.byteLength(swMin);

console.log(`Đã tạo _site/ (JS/CSS ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB, HTML ${(htmlBefore / 1024).toFixed(0)} KB -> ${(htmlAfter / 1024).toFixed(0)} KB, precache ${shell.length} file, cache ${version})`);
