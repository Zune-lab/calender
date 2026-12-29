// Nạp core/shared.js (script toàn cục, không có export) vào một sandbox để test mà không phải sửa app.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require('esbuild');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function load(extra = {}) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {}, addEventListener() {},
        navigator: {}, location: { pathname: '/', protocol: 'https:' },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        document: { getElementById: () => null, addEventListener() {} },
        ...extra,
    };
    ctx.window = ctx.self = ctx;
    vm.createContext(ctx);
    for (const f of ['core/shared.ts', 'core/theme.ts']) vm.runInContext(esbuild.transformSync(read(f), { loader: 'ts' }).code, ctx);
    return ctx;
}

module.exports = { load, read };
