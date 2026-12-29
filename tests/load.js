// Nạp core/shared.js và core/theme.ts (ES module, gói lại) vào một sandbox để test mà không phải sửa app.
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
    const { outputFiles } = esbuild.buildSync({
        stdin: { contents: "import * as s from './shared'; import * as t from './theme'; Object.assign(window, s, t);", resolveDir: path.join(__dirname, '..', 'core'), loader: 'ts' },
        bundle: true, format: 'iife', charset: 'utf8', write: false,
    });
    vm.runInContext(outputFiles[0].text, ctx);
    return ctx;
}

module.exports = { load, read };
