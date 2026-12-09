// Gom đúng các file web cần vào _site/ để deploy lên GitHub Pages (không kèm test, SQL, mã native...).
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const out = path.join(root, '_site');
const ENTRIES = [
    'index.html', 'index.css', 'index.js', 'shared.js', 'bg-sync.js', 'supabase-config.js', 'sw.js',
    'fonts.css', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'LICENSE',
    'profile', 'tkb', 'vendor',
];

fs.rmSync(out, { recursive: true, force: true });
for (const entry of ENTRIES) {
    fs.cpSync(path.join(root, entry), path.join(out, entry), { recursive: true });
}
console.log('Đã tạo _site/');
