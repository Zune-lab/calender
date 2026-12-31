// The source text is English. Vietnamese (default) is applied to the DOM as it appears.
import { VI } from './i18n-vi';

const KEY = 'sgu-lang';
const ATTRS = ['title', 'aria-label', 'placeholder', 'alt', 'data-arg2'];
const SKIP = 'script, style, textarea, [contenteditable]';
const HOLE = /\$\{[^}]*\}?/;

let lang = 'vi';
try { lang = localStorage.getItem(KEY) || 'vi'; } catch (e) { /* storage blocked */ }

const patterns = Object.entries(VI)
    .filter(([en]) => HOLE.test(en) && en.split(new RegExp(HOLE, 'g')).join('').length > 2)
    // Mẫu cụ thể hơn khớp trước, nếu không "Week ${r}" nuốt mất "Week ${i} (${a} to ${b})".
    .sort(([a], [b]) => b.split(new RegExp(HOLE, 'g')).join('').length - a.split(new RegExp(HOLE, 'g')).join('').length)
    .map(([en, vi]) => ({
        re: new RegExp('^' + en.split(new RegExp(HOLE, 'g')).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)') + '$'),
        parts: vi.split(new RegExp(HOLE, 'g')),
    }));

export function translate(text: string): string {
    const key = text.replace(/\s+/g, ' ').trim();
    if (!key) return text;
    let out: string | undefined = Object.prototype.hasOwnProperty.call(VI, key) ? VI[key] : undefined;
    for (const p of patterns) {
        if (out !== undefined) break;
        const m = key.match(p.re);
        if (m) out = p.parts.map((s, i) => s + (i < m.length - 1 ? VI[m[i + 1]] || m[i + 1] : '')).join('');
    }
    if (out === undefined) return text;
    return text.match(/^\s*/)![0] + out + text.match(/\s*$/)![0];
}

function apply(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
        if (node.parentElement?.closest(SKIP)) return;
        const next = translate(node.nodeValue || '');
        if (next !== node.nodeValue) node.nodeValue = next;
    } else if (node instanceof Element) {
        for (const a of ATTRS) {
            const v = node.getAttribute(a);
            if (v && translate(v) !== v) node.setAttribute(a, translate(v));
        }
        if (!node.matches(SKIP)) node.childNodes.forEach(apply);
    }
}

function start() {
    document.querySelectorAll<HTMLSelectElement>('[data-lang-select]').forEach((sel) => {
        sel.value = lang;
        sel.addEventListener('change', () => {
            try { localStorage.setItem(KEY, sel.value); } catch (e) { return; }
            location.reload();
        });
    });
    document.documentElement.lang = lang;
    if (lang !== 'vi') return;
    apply(document.body);
    new MutationObserver((list) => list.forEach((m) => {
        if (m.type === 'childList') m.addedNodes.forEach(apply);
        else apply(m.target);
    })).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();

// Cho chuỗi không đi qua DOM (thông báo hệ thống).
export const t = (text: string): string => (lang === 'vi' ? translate(text) : text);
