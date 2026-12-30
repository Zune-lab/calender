const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

test('authErrorVN: đổi các lỗi Supabase hay gặp sang tiếng Việt nói rõ nguyên nhân', () => {
    const s = load();
    assert.match(s.authErrorVN({ message: 'email rate limit exceeded', status: 429 }), /confirmation email limit|Too many/);
    assert.match(s.authErrorVN({ message: 'Email address not authorized' }), /custom SMTP/);
    assert.match(s.authErrorVN({ message: 'Signups not allowed for this instance' }), /sign-ups are currently disabled/);
    assert.match(s.authErrorVN({ message: 'User already registered' }), /already registered/);
    assert.match(s.authErrorVN({ message: 'Database error saving new user' }), /database error/);
    assert.match(s.authErrorVN({ message: 'Password should be at least 6 characters.' }), /at least 6 characters/);
    assert.match(s.authErrorVN({ message: 'Unable to validate email address: invalid format' }), /Invalid email/);
});

test('authErrorVN: lỗi lạ giữ nguyên câu gốc, không lỗi thì trả rỗng', () => {
    const s = load();
    assert.strictEqual(s.authErrorVN({ message: 'Something else' }), 'Something else');
    assert.strictEqual(s.authErrorVN(null), '');
});

test('signUpEmailAlreadyExists: user có identities rỗng = email đã tồn tại', () => {
    const s = load();
    assert.strictEqual(s.signUpEmailAlreadyExists({ data: { user: { identities: [] } } }), true);
    assert.strictEqual(s.signUpEmailAlreadyExists({ data: { user: { identities: [{ id: 'x' }] } } }), false);
    assert.strictEqual(s.signUpEmailAlreadyExists({ data: { user: null, session: null } }), false);
    assert.strictEqual(s.signUpEmailAlreadyExists(null), false);
});
