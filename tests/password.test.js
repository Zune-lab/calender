const test = require('node:test');
const assert = require('node:assert');
const { webcrypto } = require('node:crypto');
const { load } = require('./load');

// SHA-1("password") = 5BAA6 1E4C9B93F3F0682250B6CF8331B7EE68FD8
const SUFFIX = '1E4C9B93F3F0682250B6CF8331B7EE68FD8';
const env = (fetch) => load({ fetch, crypto: webcrypto, TextEncoder, AbortController });
const reply = (body) => async () => ({ ok: true, text: async () => body });

test('mật khẩu lộ bị phát hiện, chỉ gửi 5 ký tự đầu của mã băm', async () => {
    let asked;
    const s = env(async (url) => { asked = url; return reply(`AAAA:1\r\n${SUFFIX}:99\r\n`)(); });
    assert.strictEqual(await s.isPasswordLeaked('password'), true);
    assert.ok(asked.endsWith('/range/5BAA6'), asked);
});

test('dòng đệm (số lần 0) và lỗi mạng không chặn đăng ký', async () => {
    assert.strictEqual(await env(reply(`${SUFFIX}:0`)).isPasswordLeaked('password'), false);
    assert.strictEqual(await env(async () => { throw new Error('offline'); }).isPasswordLeaked('password'), false);
});
