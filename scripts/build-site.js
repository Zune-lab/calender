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
    'index.html', 'index.css', 'index.js', 'shared.js', 'bg-sync.js', 'supabase-config.js', 'sw.js',
    'fonts.css', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'LICENSE',
    'profile', 'tkb', 'vendor',
];
// Thư viện nặng chỉ nạp khi cần (loadScriptOnce) -> không precache để lần cài app đầu không tải thêm ~1 MB.
const LAZY_VENDOR = new Set(['vendor/xlsx.full.min.js', 'vendor/html2canvas-pro.min.js']);

function walk(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}
const rel = (f) => path.relative(out, f).split(path.sep).join('/');

fs.rmSync(out, { recursive: true, force: true });
for (const entry of ENTRIES) {
    fs.cpSync(path.join(root, entry), path.join(out, entry), { recursive: true });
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

// 2) Service worker: precache = mọi file trong bản deploy (trừ chính sw.js, LICENSE, thư viện nạp lười);
//    version cache = hash nội dung -> đổi bất kỳ file nào là cache cũ tự bị dọn, không phải nhớ tăng số.
const shell = walk(out).map(rel)
    .filter((r) => r !== 'sw.js' && !/(^|\/)LICENSE(\.txt)?$/.test(r) && !LAZY_VENDOR.has(r))
    .sort();
const hash = crypto.createHash('sha256');
for (const r of shell) hash.update(r).update(fs.readFileSync(path.join(out, r)));
const version = hash.digest('hex').slice(0, 10);

const swPath = path.join(out, 'sw.js');
let sw = fs.readFileSync(swPath, 'utf8');
const listRe = /APP_SHELL_RELATIVE\s*=\s*\[[\s\S]*?\];/;
const nameRe = /CACHE_NAME\s*=\s*'[^']*';/;
if (!listRe.test(sw) || !nameRe.test(sw)) throw new Error('sw.js: không tìm thấy APP_SHELL_RELATIVE / CACHE_NAME để tự sinh');
sw = sw.replace(listRe, () => `APP_SHELL_RELATIVE = ${JSON.stringify(shell)};`)
    .replace(nameRe, `CACHE_NAME = 'sgu-workspace-${version}';`);
const swMin = esbuild.transformSync(sw, { loader: 'js', minify: true, target: 'es2022', legalComments: 'none' }).code;
fs.writeFileSync(swPath, swMin);
before += Buffer.byteLength(sw);
after += Buffer.byteLength(swMin);

console.log(`Đã tạo _site/ (JS/CSS ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB, precache ${shell.length} file, cache ${version})`);
