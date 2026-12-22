// Sinh hình vẽ cho nền từng trang -> assets/doodle/<trang>-light.svg và <trang>-dark.webp
// Nền tối được VẼ SẴN ra WebP (2x) nên trình duyệt không phải tính bộ lọc lem phấn khi chạy. Cần thêm Playwright + Chromium.
// Chạy: npm i --no-save roughjs@4.6.6 playwright && npx playwright install chromium && node scripts/gen-doodles.js  (seed cố định -> kết quả lặp lại được)
const fs = require('node:fs');
const path = require('node:path');
const rough = require('roughjs');

const PALETTE = {
    dark:  { w: '#f4f7f2', y: '#ffe27a', p: '#ff9bb3', b: '#8fd3ff', g: '#a8e6a1', o: '#ffb870' },
    light: { w: '#475569', y: '#d99a00', p: '#e0457b', b: '#2477d4', g: '#2f9e57', o: '#e8711a' },
};

// Lệnh vẽ: ['l'|'c'|'r'|'e'|'p'|'d'|'t', màu, ...tham số, tô?]
const line = (c, ...pts) => ['p', c, pts];
const poly = (c, pts, fill) => ['g', c, pts, fill];
const circle = (c, x, y, d, fill) => ['c', c, x, y, d, fill];
const rect = (c, x, y, w, h, fill) => ['r', c, x, y, w, h, fill];
const svgPath = (c, d, fill) => ['d', c, d, fill];
const text = (c, str, size = 24) => ['t', c, str, size];

const star = (c, fill) => [poly(c, [[30,0],[38,21],[60,22],[43,36],[49,58],[30,45],[11,58],[17,36],[0,22],[22,21]], fill)];
const chalk = (a, b) => [rect(a, 0, 0, 62, 15, true), rect(b, 14, 24, 48, 14, true)];
const heart = (c) => [svgPath(c, 'M30 52C-12 24 6-8 30 14C54-8 72 24 30 52Z', true)];

const SHAPES = {
    // Trang chủ
    sun: [circle('y', 35, 35, 34, true), ...[0,1,2,3,4,5,6,7].map((i) => {
        const a = i * Math.PI / 4;
        return line('y', [35 + 23 * Math.cos(a), 35 + 23 * Math.sin(a)], [35 + 35 * Math.cos(a), 35 + 35 * Math.sin(a)]);
    })],
    cloud: [svgPath('b', 'M15 42C-6 42-4 18 18 20C20-2 54-4 58 16C86 8 92 42 66 42Z')],
    house: [rect('w', 8, 30, 54, 40), poly('p', [[0,32],[35,0],[70,32]], true), rect('b', 28, 46, 15, 24, true)],
    plane: [poly('w', [[0,30],[80,0],[50,52],[34,36]]), line('w', [34,36], [80,0]), line('w', [34,36], [32,52], [43,43])],
    heart: heart('p'),
    star: star('y', true),
    chalks: chalk('y', 'p'),
    hello: [text('w', 'hello!', 30)],
    // Thời khóa biểu
    books: [rect('b', 0, 36, 70, 14, true), rect('p', 6, 20, 62, 15, true), rect('g', 2, 4, 58, 15, true)],
    bell: [svgPath('y', 'M6 50C18 40 10 8 35 8C60 8 52 40 64 50Z', true), circle('o', 35, 58, 11, true), circle('y', 35, 5, 8)],
    clock: [circle('w', 32, 32, 62), line('p', [32,32], [32,12]), line('b', [32,32], [48,40])],
    pencil: [rect('y', 0, 0, 70, 16, true), poly('o', [[70,0],[90,8],[70,16]], true), rect('p', -13, 0, 13, 16, true)],
    ruler: [rect('g', 0, 0, 100, 22), ...[1,2,3,4,5,6,7,8].map((i) => line('g', [i * 11, 0], [i * 11, i % 2 ? 7 : 12]))],
    bag: [rect('b', 6, 20, 52, 54, true), svgPath('b', 'M18 20C16-2 48-2 46 20'), rect('y', 16, 46, 32, 20, true)],
    week: [text('g', 'T2 → T7', 26)],
    // Lịch thi
    grade: [text('p', 'A+', 40), circle('p', 25, -14, 66)],
    trophy: [svgPath('y', 'M14 0H56C56 46 14 46 14 0Z', true), svgPath('y', 'M14 6C-4 4-2 28 20 28'), svgPath('y', 'M56 6C74 4 72 28 50 28'), line('y', [35,34], [35,52]), rect('o', 18, 52, 34, 11, true)],
    bulb: [circle('y', 28, 25, 46, true), rect('w', 17, 48, 22, 16), line('w', [19,69], [37,69]), line('y', [-8,14], [-18,8]), line('y', [64,14], [74,8])],
    hourglass: [line('w', [0,0], [46,0]), line('w', [0,66], [46,66]), poly('b', [[4,0],[42,0],[4,66],[42,66]]), poly('y', [[13,62],[33,62],[23,46]], true)],
    check: [line('g', [0,24], [17,42], [52,0])],
    good: [text('w', 'cố lên!', 28)],
    math: [text('b', 'a² + b² = c²', 23)],
    // Kế hoạch
    checklist: [rect('w', 0, 0, 62, 76), ...[14,36,58].flatMap((y) => [rect('g', 9, y - 7, 13, 13), line('w', [29,y], [52,y])]), line('p', [10,14], [15,19], [26,4])],
    calendar: [rect('b', 0, 10, 68, 58), line('b', [0,26], [68,26]), line('w', [17,2], [17,18]), line('w', [51,2], [51,18]), rect('p', 39, 40, 17, 16, true)],
    pin: [circle('p', 20, 18, 34, true), line('w', [20,36], [26,66])],
    note: [poly('y', [[0,0],[66,4],[62,62],[2,58]], true), line('w', [12,22], [52,24]), line('w', [12,38], [44,39])],
    arrow: [svgPath('o', 'M0 40C22-8 62 62 92 10'), line('o', [76,12], [92,10], [91,27])],
    flag: [line('w', [4,0], [4,70]), poly('g', [[4,2],[54,14],[4,30]], true)],
    todo: [text('p', 'to-do ✓', 26)],
    // Cài đặt
    gear: [circle('b', 35, 35, 42), circle('y', 35, 35, 15, true), ...[0,1,2,3,4,5,6,7].map((i) => {
        const a = i * Math.PI / 4;
        return line('b', [35 + 22 * Math.cos(a), 35 + 22 * Math.sin(a)], [35 + 34 * Math.cos(a), 35 + 34 * Math.sin(a)]);
    })],
    wrench: [svgPath('w', 'M2 58L34 26C28 8 46-4 60 4L48 16L56 26L68 14C74 30 60 44 44 36L12 68Z')],
    sliders: [...[[8,48,'p'],[32,18,'g'],[56,36,'o']].flatMap(([y, x, c]) => [line('w', [0,y], [72,y]), circle(c, x, y, 15, true)])],
    palette: [svgPath('o', 'M36 2C-6 2-10 66 34 66C52 66 34 46 54 44C86 44 80 2 36 2Z'), circle('p', 20, 22, 12, true), circle('b', 40, 17, 12, true), circle('g', 17, 44, 12, true)],
    moon: [svgPath('y', 'M40 2C2 0-4 62 40 64C16 46 16 20 40 2Z', true)],
    code: [text('g', '</ >', 30)],
    // Hồ sơ
    face: [circle('y', 35, 35, 66), circle('w', 24, 27, 7, true), circle('w', 46, 27, 7, true), svgPath('p', 'M19 44Q35 62 51 44')],
    idcard: [rect('b', 0, 0, 92, 58), circle('y', 24, 23, 20, true), svgPath('y', 'M9 48C12 32 36 32 39 48'), line('w', [50,19], [80,19]), line('w', [50,34], [74,34])],
    gradcap: [poly('w', [[0,18],[44,0],[88,18],[44,36]], true), svgPath('b', 'M20 28V46C32 58 56 58 68 46V28'), line('y', [88,18], [88,48]), circle('y', 88, 52, 9, true)],
    crown: [poly('y', [[0,46],[4,6],[22,28],[36,0],[50,28],[68,6],[72,46]], true)],
    cat: [circle('o', 35, 40, 54), poly('o', [[12,25],[10,0],[29,14]]), poly('o', [[58,25],[60,0],[41,14]]), circle('w', 25, 36, 6, true), circle('w', 45, 36, 6, true), line('p', [31,47], [35,51], [39,47]), line('w', [-4,42], [16,46]), line('w', [54,46], [74,42])],
    me: [text('p', "it's me ☆", 25)],
    // Đăng nhập
    lock: [rect('y', 4, 30, 56, 44, true), svgPath('w', 'M16 30V18C16-4 48-4 48 18V30'), circle('w', 32, 50, 11, true)],
    key: [circle('o', 18, 20, 34), circle('o', 18, 20, 11), line('o', [35,20], [88,20]), line('o', [72,20], [72,35]), line('o', [86,20], [86,32])],
    door: [rect('g', 0, 0, 46, 74), circle('y', 35, 40, 8, true), line('w', [-10,74], [58,74])],
    hi: [text('w', 'xin chào!', 28)],
    // Đồ dùng học tập (nền sáng)
    pen: [rect('b', 0, 0, 78, 14, true), poly('w', [[78,0],[96,7],[78,14]]), line('b', [6,-5], [42,-5], [42,0]), rect('w', -10, 2, 10, 10, true)],
    fountain: [poly('w', [[0,9],[24,0],[24,18]]), line('w', [2,9], [16,9]), rect('p', 24, -2, 66, 22, true), rect('y', 58, -2, 8, 22, true)],
    openbook: [svgPath('b', 'M50 12C34 0 14 0 0 6V62C14 56 34 56 50 68C66 56 86 56 100 62V6C86 0 66 0 50 12Z'), line('b', [50,12], [50,68]), ...[22,34,46].flatMap((y) => [line('w', [10,y-4], [40,y]), line('w', [60,y], [90,y-4])])],
    notebook: [rect('g', 0, 0, 56, 74, true), rect('w', 14, 14, 32, 18), ...[10,26,42,58].map((y) => line('w', [-7,y], [8,y]))],
    eraser: [rect('p', 0, 0, 26, 30, true), rect('b', 26, 0, 38, 30, true)],
    sharpener: [poly('o', [[0,8],[46,0],[46,34],[0,28]], true), circle('w', 24, 17, 16), svgPath('y', 'M50 20C70 8 84 30 68 40C58 46 52 34 62 32')],
    setsquare: [poly('g', [[0,0],[0,76],[76,76]]), poly('g', [[16,38],[16,60],[38,60]])],
    compass: [circle('o', 30, 6, 12, true), line('w', [27,11], [6,70]), line('w', [33,11], [54,70]), line('b', [15,44], [45,44])],
    clip: [svgPath('b', 'M24 16V52C24 62 8 62 8 52V10C8-6 34-6 34 10V56C34 78 -2 78 -2 56V20')],
    marker: [rect('y', 0, 0, 60, 24, true), rect('w', 60, 4, 12, 16), poly('y', [[72,6],[86,6],[72,18]], true), line('y', [6,36], [90,34])],
    // Cổng trường (màn đăng nhập)
    gate: [rect('o', 0, 30, 22, 100, true), rect('o', 128, 30, 22, 100, true), rect('b', 4, 2, 142, 28), ['t', 'w', 'SGU', 20, 52, 24], line('w', [22,62], [128,62]), line('w', [22,130], [128,130]), ...[40,57,75,93,110].map((x) => line('w', [x,62], [x,130]))],
    school: [rect('y', 0, 44, 130, 76), poly('p', [[-10,44],[65,0],[140,44]], true), circle('w', 65, 28, 22), rect('b', 52, 78, 26, 42, true), ...[14,96].map((x) => rect('b', x, 62, 22, 22))],
    flagpole: [line('w', [4,0], [4,130]), rect('p', 4, 2, 56, 36, true), circle('y', 32, 20, 13, true)],
    tree: [circle('g', 35, 34, 68, true), rect('o', 28, 66, 14, 40, true)],
    birds: [svgPath('b', 'M0 14Q12 0 22 14Q32 0 44 14'), svgPath('b', 'M52 36Q60 26 68 36Q76 26 86 36')],
    path: [line('w', [0,0], [150,0]), line('w', [30,14], [120,14]), line('w', [52,28], [98,28])],
    // Lấp chỗ trống trên bảng (nền tối): cục phấn đặc, công thức, sao nhỏ, mũi tên
    stickY: [svgPath('y', 'M0 2L64-2Q74 8 66 20L2 18Z', 'solid'), line('w', [15,2], [16,17])],
    stickP: [svgPath('p', 'M0 0L66 3Q74 13 64 21L-2 17Z', 'solid'), line('w', [50,3], [49,19])],
    stickB: [svgPath('b', 'M2 0L62-1Q73 9 63 19L0 17Z', 'solid'), line('w', [16,1], [15,17])],
    mini: [poly('p', [[16,0],[21,11],[33,12],[24,20],[27,32],[16,25],[6,32],[9,20],[0,12],[12,11]])],
    miniB: [poly('b', [[16,0],[21,11],[33,12],[24,20],[27,32],[16,25],[6,32],[9,20],[0,12],[12,11]])],
    swirl: [svgPath('g', 'M0 34C20 18 34 0 48 10C62 22 72 46 96 6'), line('g', [82,8], [97,5], [98,20])],
    loops: [svgPath('p', 'M0 24C30 -8 40 40 20 30C4 14 50 -6 58 18C62 38 34 34 44 14C60 -8 92 12 76 30C62 40 62 6 92 16')],
    tri: [poly('b', [[0,0],[0,50],[88,32]])],
    emc: [text('y', 'E = mc²', 23)],
    sqrt: [text('g', '√x + 1', 22)],
    integral: [text('w', '∫ f(x) dx', 22)],
    abc: [text('w', 'a² + b² = c²', 22)],
    aplus: [text('p', 'A+', 28)],
    pi: [text('b', 'π ≈ 3.14', 22)],
};

// Nền tối: hình phấn theo chủ đề từng trang
const CHALK = {
    home:      ['sun', 'cloud', 'plane', 'house', 'hello', 'heart', 'chalks', 'star'],
    timetable: ['clock', 'chalks', 'week', 'bell', 'star', 'sun', 'ruler', 'cloud'],
    exams:     ['grade', 'trophy', 'good', 'bulb', 'math', 'hourglass', 'check', 'star'],
    planner:   ['checklist', 'arrow', 'note', 'calendar', 'todo', 'flag', 'pin', 'check'],
    settings:  ['gear', 'sliders', 'code', 'palette', 'moon', 'wrench', 'gear', 'star'],
    profile:   ['face', 'gradcap', 'me', 'cat', 'crown', 'idcard', 'heart', 'star'],
};
// Nền sáng: đồ dùng học tập, mỗi trang một tổ hợp và một bố cục
const STATIONERY = {
    home:      ['bag', 'pen', 'openbook', 'pencil', 'notebook', 'eraser', 'fountain', 'clip'],
    timetable: ['books', 'ruler', 'clock', 'notebook', 'marker', 'bell', 'pen', 'setsquare'],
    exams:     ['fountain', 'grade', 'sharpener', 'compass', 'eraser', 'setsquare', 'pencil', 'math'],
    planner:   ['checklist', 'marker', 'clip', 'note', 'pen', 'calendar', 'pin', 'notebook'],
    settings:  ['compass', 'eraser', 'palette', 'sharpener', 'ruler', 'clip', 'marker', 'pencil'],
    profile:   ['openbook', 'idcard', 'gradcap', 'fountain', 'books', 'me', 'notebook', 'pen'],
};
// [x, y, góc xoay] trong ô lặp 400 x 640
const SLOTS = [[30,50,-10],[250,30,8],[150,170,-6],[290,230,10],[35,300,6],[190,390,-9],[45,490,-4],[280,520,12]];
// Đăng nhập: bầu trời ở đỉnh + cổng trường ở đáy (thẻ đăng nhập nằm giữa nên không che mất)
const SKY = [['birds',30,30,0],['cloud',160,45,0],['sun',305,22,0]];
const GATE = [['tree',8,42,0],['flagpole',76,18,0],['gate',130,16,0],['tree',305,42,0],['path',130,152,0]];
const SIZE = { 'auth-sky': [400, 130], 'auth-gate': [400, 185] };

const layout = (names, slots = SLOTS) => names.map((name, i) => [name, ...slots[i]]);
// Nền tối: chen thêm hình phụ vào giữa 8 hình chủ đề cho đầy như bảng đang dùng
const FILL_SLOTS = [[130,22,-7],[22,165,4],[150,295,-4],[318,135,12],[20,590,-12],[145,108,7],[268,430,9],[25,400,0],[305,590,-5],[175,500,14]];
const FILL = {
    home:      ['abc', 'aplus', 'loops', 'mini', 'stickY', 'stickP', 'emc', 'swirl', 'stickB', 'miniB'],
    timetable: ['integral', 'mini', 'swirl', 'miniB', 'stickB', 'stickY', 'pi', 'tri', 'stickP', 'mini'],
    exams:     ['emc', 'sqrt', 'loops', 'mini', 'stickP', 'stickY', 'integral', 'tri', 'stickB', 'miniB'],
    planner:   ['sqrt', 'miniB', 'loops', 'mini', 'stickY', 'stickB', 'abc', 'swirl', 'stickP', 'miniB'],
    settings:  ['pi', 'mini', 'swirl', 'miniB', 'stickB', 'stickP', 'sqrt', 'tri', 'stickY', 'mini'],
    profile:   ['aplus', 'miniB', 'loops', 'mini', 'stickP', 'stickB', 'emc', 'swirl', 'stickY', 'miniB'],
};

const scenes = (page) => {
    const fixed = { 'auth-sky': SKY, 'auth-gate': GATE }[page];
    return fixed ? { dark: fixed, light: fixed } : { dark: [...layout(CHALK[page]), ...layout(FILL[page], FILL_SLOTS)], light: layout(STATIONERY[page]) };
};

// Đổi lệnh tuyệt đối (M/C/L) của rough.js sang tương đối, 1 số lẻ -> SVG nhỏ hơn nhiều.
// Tính trên toạ độ đã nhân 10 (số nguyên) nên sai số không cộng dồn.
function compact(d) {
    let x = 0, y = 0, out = '';
    for (const [, cmd, args] of d.matchAll(/([MCL])([^MCLZ]*)/g)) {
        const n = args.trim().split(/[\s,]+/).map((v) => Math.round(Number(v) * 10));
        const step = cmd === 'C' ? 6 : 2;
        for (let i = 0; i < n.length; i += step) {
            const seg = n.slice(i, i + step).map((v, j) => (v - (j % 2 ? y : x)) / 10);
            out += cmd.toLowerCase() + seg.join(' ').replace(/ -/g, '-').replace(/(^|[ -])0\./g, '$1.');
            x = n[i + step - 2]; y = n[i + step - 1];
        }
    }
    return out.replace(/^m/, 'M') + (d.includes('Z') ? 'z' : '');
}
// Gộp các nét liền nhau cùng màu/độ dày vào một <path>
function merge(paths) {
    const groups = [];
    for (const p of paths) {
        const attrs = `stroke="${p.stroke}" stroke-width="${p.strokeWidth}" fill="${p.fill || 'none'}"`;
        const last = groups[groups.length - 1];
        const d = compact(p.d);
        // path nối thêm phải mở đầu bằng M tuyệt đối, nên chỉ gộp nét viền/gạch (không tô đặc)
        if (last && last.attrs === attrs && !p.fill?.startsWith('#')) last.d += compactAbs(d, p.d);
        else groups.push({ attrs, d });
    }
    return groups.map((g) => `<path d="${g.d}" ${g.attrs}/>`).join('');
}
const compactAbs = (d, raw) => {
    const [, mx, my] = raw.match(/M\s*(-?[\d.e-]+)[\s,]+(-?[\d.e-]+)/);
    return d.replace(/^M[^a-z]*/, `M${Math.round(mx * 10) / 10} ${Math.round(my * 10) / 10}`);
};

const gen = rough.generator();

function draw(cmd, colors, seed) {
    const [type, key] = cmd;
    const color = colors[key];
    if (type === 't') {
        return `<text x="${cmd[4] || 0}" y="${cmd[5] || 0}" font-family="'Segoe Print','Comic Sans MS',cursive" font-size="${cmd[3]}" font-weight="700" fill="${color}">${cmd[2].replace(/</g, '&lt;').replace(/>/g, '&gt;')}</text>`;
    }
    const solid = cmd[cmd.length - 1] === 'solid';
    const fill = solid || cmd[cmd.length - 1] === true;
    const o = { seed, stroke: color, strokeWidth: 2.4, roughness: 1.3, ...(fill ? { fill: color, fillStyle: solid ? 'solid' : 'hachure', hachureGap: 4.5, fillWeight: 1.5 } : {}) };
    const shape = type === 'p' ? gen.linearPath(cmd[2], o)
        : type === 'g' ? gen.polygon(cmd[2], o)
        : type === 'c' ? gen.circle(cmd[2], cmd[3], cmd[4], o)
        : type === 'r' ? gen.rectangle(cmd[2], cmd[3], cmd[4], cmd[5], o)
        : gen.path(cmd[2], o);
    return merge(gen.toPaths(shape));
}

const out = path.join(__dirname, '..', 'assets', 'doodle');
fs.mkdirSync(out, { recursive: true });
const dark = [];
for (const page of [...Object.keys(CHALK), ...Object.keys(SIZE)]) {
    for (const [mode, colors] of Object.entries(PALETTE)) {
        let seed = 7;
        const body = scenes(page)[mode].map(([name, x, y, r]) => {
            const dy = SHAPES[name][0][0] === 't' ? 34 : 0;
            return `<g transform="translate(${x} ${y + dy}) rotate(${r})">${SHAPES[name].map((c) => draw(c, colors, seed++)).join('')}</g>`;
        }).join('');
        // Bản tối thêm nhiễu cho nét lem như phấn
        const filter = mode === 'dark' ? '<filter id="c" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="3"/></filter>' : '';
        const attrs = mode === 'dark' ? 'filter="url(#c)" opacity="0.62"' : 'opacity="0.55"';
        // Lịch thi nền tối dùng nguyên hình gốc trong scripts/art/
        const svg = page === 'exams' && mode === 'dark' ? fs.readFileSync(path.join(__dirname, 'art', 'exams-dark.svg'), 'utf8') : `<svg xmlns="http://www.w3.org/2000/svg" width="${(SIZE[page] || [400, 640])[0]}" height="${(SIZE[page] || [400, 640])[1]}">${filter}<g ${attrs} stroke-linecap="round">${body}</g></svg>\n`;
        if (mode === 'light') fs.writeFileSync(path.join(out, `${page}-light.svg`), svg);
        else dark.push([page, svg]);
    }
}

(async () => {
    const browser = await require('playwright').chromium.launch();
    const tab = await browser.newPage();
    for (const [page, svg] of dark) {
        const url = await tab.evaluate(async (src) => {
            const img = new Image();
            img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src);
            await img.decode();
            const c = document.createElement('canvas');
            c.width = img.naturalWidth * 2;
            c.height = img.naturalHeight * 2;
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            return c.toDataURL('image/webp', 0.8);
        }, svg);
        fs.writeFileSync(path.join(out, `${page}-dark.webp`), Buffer.from(url.split(',')[1], 'base64'));
    }
    await browser.close();
})();
