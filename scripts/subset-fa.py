#!/usr/bin/env python3
"""Cắt gọn Font Awesome: chỉ giữ icon mà app thật sự dùng (CSS ~100 KB -> vài KB, font ~300 KB -> vài chục KB).

Chạy lại MỖI KHI thêm một icon `fa-...` mới vào HTML/JS/CSS của app:

    npm pack @fortawesome/fontawesome-free@6.5.0 && tar xzf fortawesome-fontawesome-free-6.5.0.tgz
    pip install fonttools brotli
    python3 scripts/subset-fa.py --src package            # package/ là thư mục vừa giải nén

`--src` phải là bản Font Awesome ĐẦY ĐỦ (có css/all.min.css và webfonts/*.woff2), KHÔNG phải vendor/fa đã cắt.
Kết quả ghi đè vendor/fa/ (css/all.min.css + webfonts/fa-*.woff2). Build/deploy chỉ cần Node, không cần Python.
"""
import argparse, glob, os, re, sys
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SCAN = ['index.html', 'core', 'home', 'tkb', 'profile']          # nơi có thể dùng icon
SCAN_EXT = ('.html', '.ts', '.js', '.css')
FAMILY_TOKENS = {
    'fas': 'solid', 'fa-solid': 'solid', 'fa': 'solid',
    'fab': 'brands', 'fa-brands': 'brands',
    'far': 'regular', 'fa-regular': 'regular',
}
FONT_FILES = {'solid': 'fa-solid-900', 'brands': 'fa-brands-400', 'regular': 'fa-regular-400'}


def app_files():
    for p in SCAN:
        full = os.path.join(ROOT, p)
        if os.path.isfile(full):
            yield full
        for dp, _, fs in os.walk(full):
            for f in fs:
                if f.endswith(SCAN_EXT) and f != 'globals.d.ts':
                    yield os.path.join(dp, f)


def used_icons():
    """-> {tên icon: {họ font}}; họ font suy ra từ chuỗi class chứa icon (fas/fab/far/...)."""
    icons = {}
    token = re.compile(r'fa-[a-z0-9-]+')
    for path in app_files():
        text = open(path, encoding='utf8').read()
        # mọi chuỗi trong dấu nháy có chứa 1 token fa-...; trong chuỗi đó tìm tiền tố họ font
        for s in re.findall(r'''["'`]([^"'`]*\bfa-[a-z0-9-]+[^"'`]*)["'`]''', text):
            words = s.split()
            fams = {FAMILY_TOKENS[w] for w in words if w in FAMILY_TOKENS} or {'solid'}
            for w in words:
                if token.fullmatch(w) and w not in FAMILY_TOKENS:
                    icons.setdefault(w[3:], set()).update(fams)
        # lưới an toàn: token xuất hiện ngoài chuỗi (vd selector CSS) -> giữ lại, mặc định solid
        for w in token.findall(text):
            icons.setdefault(w[3:], set()).add('solid') if w[3:] not in icons else None
    return icons


def split_top_level(css):
    """Tách CSS thành các khối cấp cao nhất: (prelude, body)."""
    i, n, out = 0, len(css), []
    while i < n:
        j = css.find('{', i)
        if j < 0:
            break
        depth, k = 1, j + 1
        while k < n and depth:
            depth += {'{': 1, '}': -1}.get(css[k], 0)
            k += 1
        out.append((css[i:j].strip(), css[j + 1:k - 1]))
        i = k
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', required=True, help='thư mục Font Awesome đầy đủ (chứa css/ và webfonts/)')
    ap.add_argument('--out', default=os.path.join(ROOT, 'vendor', 'fa'))
    a = ap.parse_args()

    css = open(os.path.join(a.src, 'css', 'all.min.css'), encoding='utf8').read()
    header = re.match(r'/\*!.*?\*/', css, re.S)
    used = used_icons()

    keep, codepoints, icon_rule = [], {}, re.compile(r'^content:"\\([0-9a-f]+)"$')
    for prelude, body in split_top_level(css[header.end():] if header else css):
        if prelude.startswith('@font-face'):
            continue                      # font-face dựng lại bên dưới (bỏ bản FA5 + v4 compat)
        m = icon_rule.match(body)
        if m and not prelude.startswith('@'):
            sels = [s for s in prelude.split(',') if re.fullmatch(r'\.fa-[a-z0-9-]+:(?:before|after)', s.strip())]
            hit = [s for s in sels if s.strip()[1:].split(':')[0][3:] in used]
            if not hit:
                continue
            for s in hit:
                codepoints[s.strip()[1:].split(':')[0][3:]] = int(m.group(1), 16)
            keep.append(f'{",".join(x.strip() for x in hit)}{{{body}}}')
        else:
            keep.append(f'{prelude}{{{body}}}')

    # họ font thật sự cần = họ của các icon đã giữ
    fam_cps = {k: set() for k in FONT_FILES}
    for name, cp in codepoints.items():
        for fam in used[name]:
            fam_cps[fam].add(cp)
    missing = sorted(set(used) - set(codepoints))
    # tên fa-... không phải icon (fa-spin, fa-fw...) hoặc tên file (fa-solid-900) sẽ nằm ở đây: chỉ in ra để kiểm tra
    print('token không phải icon / không có trong FA:', ', '.join(missing) or '(không)')

    faces = []
    for fam, cps in fam_cps.items():
        if not cps:
            continue
        name = 'Font Awesome 6 Brands' if fam == 'brands' else 'Font Awesome 6 Free'
        weight = 900 if fam == 'solid' else 400
        faces.append(f'@font-face{{font-family:"{name}";font-style:normal;font-weight:{weight};font-display:block;'
                     f'src:url(../webfonts/{FONT_FILES[fam]}.woff2) format("woff2")}}')
        opts = subset.Options()
        opts.flavor = 'woff2'
        opts.layout_features = []
        opts.glyph_names = False
        opts.notdef_outline = True
        opts.name_IDs = [1, 2, 3, 4, 6]
        font = TTFont(os.path.join(a.src, 'webfonts', FONT_FILES[fam] + '.woff2'))
        sub = subset.Subsetter(opts)
        sub.populate(unicodes=sorted(cps))
        sub.subset(font)
        os.makedirs(os.path.join(a.out, 'webfonts'), exist_ok=True)
        dst = os.path.join(a.out, 'webfonts', FONT_FILES[fam] + '.woff2')
        font.flavor = 'woff2'
        font.save(dst)
        print(f'{FONT_FILES[fam]}.woff2: {len(cps)} icon -> {os.path.getsize(dst)} B')

    # xoá font không còn dùng
    for f in glob.glob(os.path.join(a.out, 'webfonts', '*.woff2')):
        if os.path.basename(f)[:-6] not in [FONT_FILES[k] for k, v in fam_cps.items() if v]:
            os.remove(f)
            print('xoá', os.path.basename(f))

    out = (header.group(0) + '\n' if header else '') + ''.join(keep) + ''.join(faces) + '\n'
    os.makedirs(os.path.join(a.out, 'css'), exist_ok=True)
    open(os.path.join(a.out, 'css', 'all.min.css'), 'w', encoding='utf8').write(out)
    print(f'all.min.css: {len(css)} B -> {len(out.encode())} B, giữ {len(codepoints)} icon')


if __name__ == '__main__':
    sys.exit(main())
