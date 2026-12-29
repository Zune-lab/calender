// Bản supabase-js rút gọn: chỉ auth, from, rpc, functions (app không dùng Realtime/Storage).
// Sinh lại: npm run vendor:supabase  -> vendor/supabase.js
import { AuthClient } from '@supabase/auth-js';
import { PostgrestClient } from '@supabase/postgrest-js';
import { FunctionsClient } from '@supabase/functions-js';

export function createClient(url, key) {
    const base = url.replace(/\/+$/, '');
    const keyHeaders = { apikey: key, Authorization: `Bearer ${key}` };
    const info = { 'X-Client-Info': 'supabase-js-slim/2.118.0' };
    const auth = new AuthClient({
        url: `${base}/auth/v1`,
        headers: { ...keyHeaders, ...info },
        // Phải trùng tên khoá của supabase-js để người dùng không bị đăng xuất sau khi cập nhật
        storageKey: `sb-${new URL(base).hostname.split('.')[0]}-auth-token`,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        flowType: 'implicit',
    });
    const authFetch = async (input, init) => {
        const { data } = await auth.getSession();
        const headers = new Headers(init?.headers);
        if (!headers.has('apikey')) headers.set('apikey', key);
        if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${data.session?.access_token ?? key}`);
        return fetch(input, { ...init, headers });
    };
    const rest = new PostgrestClient(`${base}/rest/v1`, { headers: info, fetch: authFetch });
    const functions = new FunctionsClient(`${base}/functions/v1`, { headers: info, customFetch: authFetch });
    return {
        auth,
        functions,
        from: (table) => rest.from(table),
        rpc: (fn, args, options) => rest.rpc(fn, args, options),
    };
}
