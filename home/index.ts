// @ts-check
import { defaultSemesterStartDate, baseSubjectLabel, isSubjectActiveInWeek, fmtMinutesHM, SGU_PERIOD_TIMES, sguPeriodStartMin, sguPeriodEndMin } from '../core/shared';
import { fmtHeroDuration } from './index-hero';
// SUPABASE_URL / SUPABASE_KEY nằm ở supabase-config.ts (nạp trước file này trong index.html).

// Không tạo client ngay ở đây nữa — nếu CDN Supabase load lỗi/chậm (mạng yếu, bị chặn), gọi thẳng
// window.supabase.createClient() ở top-level sẽ ném lỗi ngay lúc parse file và làm crash toàn bộ
// index.ts, khiến loader treo mãi mãi mà không có thông báo gì (bug y hệt đã từng xảy ra và được
// sửa ở profile.ts). Giờ khởi tạo có kiểm tra bên trong initDashboard(), đồng bộ cách xử lý.
// Trạng thái dùng chung giữa các file home/: gom vào 1 object vì module không gán lại được biến import.
export const dash = {
    client: null as any,
    subjects: [] as Subject[],
    semesterStartDate: defaultSemesterStartDate(), // local midnight (new Date('YYYY-MM-DD') parse UTC -> lệch 7h ở VN)
    userId: null as any,
};
// FIX: id của MÔN HỌC đang hiển thị ở Hero (nếu có) — dùng để lọc đúng BÀI TẬP/GHI CHÚ của
// riêng môn đó ở widget bên dưới. Trước đây widget lấy thẳng window.allTasks/allNotes (TOÀN
// BỘ ghi chú của MỌI môn học gộp chung), nên hero đang hiện "Cầu Lông 1" mà dưới lại lòi ra
// ghi chú của môn khác (vd "làm code theo HƯỚNG ĐỐI TƯỢNG") — rất dễ gây hiểu lầm. reset về
// null mỗi lần renderHero() chạy lại, chỉ gán khi thực sự có 1 môn học cụ thể đang hiển thị.
export let heroSubjectId: any = null;
// Khi nhiều buổi cùng môn được gộp thành 1 khối ở Hero, mỗi buổi là 1 dòng subjects riêng (id khác
// nhau) -> widget Bài tập/Ghi chú phải lọc theo TẤT CẢ id của khối, không chỉ id đầu tiên.
export let heroSubjectIds: any[] = [];
export function setHeroSubjects(subs: Subject[]) {
    heroSubjectIds = (subs || []).map((s: Subject) => s.id);
    heroSubjectId = heroSubjectIds.length ? heroSubjectIds[0] : null;
}

// escapeHtml(), parseVNExamDate() và toàn bộ logic màu accent (ACCENT_POOL,
// hashStringToIndex, resolveAccentForUser...) giờ nằm ở shared.ts
// (load trước file này trong index.html)

// ==========================================
// LƯỚI GIỜ TIẾT HỌC SGU — nằm ở shared.ts (SGU_PERIOD_TIMES), dùng chung với bảng TKB + import Excel.
// Dùng để biết CHÍNH XÁC một lớp đang diễn ra hay chưa, thay vì chỉ so "cùng ngày"
// ==========================================
function parsePeriodRange(sub: Subject) {
    const match = (sub.time_slot || '').match(/Tiết\s*(\d+)(?:\s*-\s*(\d+))?/i);
    if (!match) return null;
    const startP = parseInt(match[1], 10);
    const endP = match[2] ? parseInt(match[2], 10) : startP;
    const startMin = sguPeriodStartMin(startP);
    const endMin = sguPeriodEndMin(endP);
    if (startMin === undefined || endMin === undefined) return null;
    return { startMin, endMin };
}

// ==========================================
// GIỜ RA CHƠI + GỘP BUỔI HỌC LIỀN NHAU
// Giờ ra chơi KHÔNG hardcode: tự suy ra từ khoảng trống giữa 2 tiết liên tiếp trong lưới giờ ở trên
// (vd tiết 2 hết 08:40, tiết 3 bắt đầu 09:00 -> ra chơi 08:40–09:00; tiết 7 hết 14:40, tiết 8 bắt
// đầu 15:00 -> ra chơi 14:40–15:00). Đổi lưới giờ là giờ ra chơi tự đổi theo.
// Khoảng trống dài hơn MERGE_MAX_BREAK_MIN (nghỉ trưa 11:30–13:00) không tính là ra chơi và không
// gộp 2 buổi học qua nó.
// ==========================================
const MERGE_MAX_BREAK_MIN = 30;

function computeGridGaps() {
    const nums = Object.keys(SGU_PERIOD_TIMES).map(Number).sort((a, b) => a - b);
    const gaps: any[] = [];
    for (let i = 0; i < nums.length - 1; i++) {
        const breakStart = sguPeriodEndMin(nums[i])!;      // hết tiết trước
        const breakEnd = sguPeriodStartMin(nums[i + 1])!;  // vào tiết sau
        if (breakEnd > breakStart) {
            gaps.push({ startMin: breakStart, endMin: breakEnd, len: breakEnd - breakStart,
                        long: breakEnd - breakStart > MERGE_MAX_BREAK_MIN });
        }
    }
    return gaps;
}
const GRID_GAPS = computeGridGaps();
const GRID_BREAKS = GRID_GAPS.filter(g => !g.long);      // ra chơi (nằm trong 1 khối học)
const GRID_LONG_BREAKS = GRID_GAPS.filter(g => g.long);  // nghỉ trưa (11:30–13:00 với lưới hiện tại)

const fmtClock = fmtMinutesHM; // shared.ts

function baseSubjectName(sub: Subject) {
    return baseSubjectLabel(sub.name) || 'Môn Ẩn';
}
// (khoá gộp môn viết thường dùng baseSubjectKey() ở shared.ts — cùng quy tắc với trang TKB)

// Các buổi học của 1 ngày cụ thể (tuần weekIndex 0-indexed, thứ day theo quy ước 2..8), đã sắp theo giờ
export function daySessions(week: number, day: number) {
    return (dash.subjects
        .filter(sub => {
            if (sub.day !== day) return false;
            return isSubjectActiveInWeek(sub, week); // cùng quy tắc với bảng TKB (shared.ts)
        })
        .map(sub => ({ sub, range: parsePeriodRange(sub) }))
        .filter(x => x.range) as DaySession[])
        .sort((a, b) => (a.range?.startMin ?? 0) - (b.range?.startMin ?? 0));
}

function uniqueJoin(values: any[], sep: string) {
    const seen: any[] = [];
    values.forEach((v: unknown) => { const t = String(v || '').trim(); if (t && !seen.includes(t)) seen.push(t); });
    return seen.join(sep);
}

// Gộp các buổi CÙNG MÔN nằm liền nhau (kể cả chồng tiết, vd 1–3 rồi 3–5) thành 1 khối duy nhất.
// Trả về [{ subs, sub, name, startMin, endMin, hoursText, breaks }]
export function buildBlocks(sessions: DaySession[]) {
    const blocks: BlockDraft[] = [];
    sessions.forEach(({ sub, range }: DaySession) => {
        // Tìm khối gần nhất CÙNG MÔN (không chỉ khối cuối, phòng khi 2 môn khác nhau bị nhập chồng giờ)
        const key = baseSubjectName(sub).toLowerCase();
        const last = [...blocks].reverse().find(b => b.key === key);
        if (last && range.startMin - last.endMin <= MERGE_MAX_BREAK_MIN) {
            last.subs.push(sub);
            last.endMin = Math.max(last.endMin, range.endMin);
        } else {
            blocks.push({ key: baseSubjectName(sub).toLowerCase(), subs: [sub], startMin: range.startMin, endMin: range.endMin });
        }
    });
    return blocks.map(finalizeBlock);
}

function finalizeBlock(b: BlockDraft): HeroBlock {
    const merged = b.subs.length > 1;
    return {
        subs: b.subs,
        sub: b.subs[0],
        name: baseSubjectName(b.subs[0]),
        startMin: b.startMin,
        endMin: b.endMin,
        // 1 buổi đơn giữ nguyên chuỗi giờ gốc; nhiều buổi gộp thì dựng lại từ lưới giờ
        hoursText: merged || !(b.subs[0].exact_time || b.subs[0].time_slot)
            ? `${fmtClock(b.startMin)} -> ${fmtClock(b.endMin)}`
            : (b.subs[0].exact_time || b.subs[0].time_slot) as string,
        room: uniqueJoin(b.subs.map((s: Subject) => s.room), ' / '),
        lecturer: uniqueJoin(b.subs.map((s: Subject) => s.lecturer), ' / '),
        breaks: GRID_BREAKS.filter(br => br.startMin >= b.startMin && br.endMin <= b.endMin)
    };
}

// Khối (đã gộp) chứa buổi học `sub` vào tuần/ngày chỉ định; không tìm được thì trả về khối đơn
export function blockForSession(sub: Subject, week: number, day: number) {
    const found = buildBlocks(daySessions(week, day)).find(b => b.subs.includes(sub));
    if (found) return found;
    const range = parsePeriodRange(sub);
    return finalizeBlock({
        subs: [sub],
        startMin: range ? range.startMin : 0,
        endMin: range ? range.endMin : 0
    });
}

// Các chip "Ra chơi" / "Nghỉ trưa" cho khối đang hiển thị.
// - Ra chơi: những khoảng nghỉ nằm TRONG khối (vd 14:40–15:00 với khối 13:00–17:30).
// - Nghỉ trưa: chỉ khi trong ngày CÓ buổi kết thúc đúng lúc bắt đầu nghỉ trưa (sáng học tới tiết 5, hết 11:30)
//   VÀ có buổi bắt đầu đúng lúc hết nghỉ trưa (chiều có tiết 6, vào 13:00). Hiện ở khối buổi sáng, hoặc ở
//   khối buổi chiều khi nó CHƯA bắt đầu (đang trong buổi sáng / đang nghỉ trưa).
export function heroBreakChips(block: HeroBlock, dayBlocks: HeroBlock[], status: string) {
    if (status === 'future') return []; // chip ra chơi chỉ có nghĩa trong ngày hôm nay
    const chips = block.breaks.map((b: MinRange) => ({ label: 'Ra chơi', icon: 'fa-mug-hot', startMin: b.startMin, endMin: b.endMin }));
    GRID_LONG_BREAKS.forEach(lunch => {
        const hasBefore = dayBlocks.some((x: HeroBlock) => x.endMin === lunch.startMin);
        const hasAfter = dayBlocks.some((x: HeroBlock) => x.startMin === lunch.endMin);
        if (!hasBefore || !hasAfter) return;
        const onMorning = block.endMin === lunch.startMin;
        const onAfternoon = block.startMin === lunch.endMin && status === 'today';
        if (onMorning || onAfternoon) chips.push({ label: 'Nghỉ trưa', icon: 'fa-utensils', startMin: lunch.startMin, endMin: lunch.endMin });
    });
    return chips.sort((a: BreakChip, b: BreakChip) => a.startMin - b.startMin);
}

// Chip chỉ hiện khi SẮP tới giờ nghỉ (trong HERO_BREAK_LEAD_MIN phút trước) hoặc đang nghỉ; nghỉ xong là ẩn.
// Nhờ vậy lúc mới vào học không bị chip ra chơi/nghỉ trưa chiếm chỗ khi còn rất lâu mới tới giờ.
const HERO_BREAK_LEAD_MIN = 30;
let heroBreakList: BreakChip[] = [];

export function setHeroBreaks(chips: BreakChip[]) {
    heroBreakList = chips || [];
    paintHeroBreaks(new Date());
}

export function paintHeroBreaks(d: Date) {
    const box = document.getElementById('hero-breaks');
    if (!box) return;
    const cur = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
    box.textContent = '';
    heroBreakList
        .filter(c => cur < c.endMin && cur >= c.startMin - HERO_BREAK_LEAD_MIN)
        .forEach(c => {
            const now = cur >= c.startMin; // đang trong giờ nghỉ
            const el = document.createElement('span');
            el.className = 'hero-break' + (now ? ' now' : '');
            const icon = document.createElement('i');
            icon.className = 'fas ' + (c.icon || 'fa-mug-hot');
            const name = document.createElement('span');
            name.className = 'hb-name';
            name.textContent = now ? (c.label === 'Ra chơi' ? 'Đang ra chơi' : 'Đang nghỉ trưa') : c.label;
            const time = document.createElement('b');
            time.textContent = `${fmtClock(c.startMin)} – ${fmtClock(c.endMin)}`;
            const rel = document.createElement('em');
            rel.textContent = now ? `còn ${fmtHeroDuration(c.endMin - cur)}` : `sau ${fmtHeroDuration(c.startMin - cur)}`;
            el.append(icon, name, time, rel);
            box.appendChild(el);
        });
}

// Tìm buổi học gần nhất trong tương lai, bắt đầu tìm SAU (afterWeek, afterDay) — dùng cho
// cả trường hợp "hết lịch hôm nay" lẫn "lớp đang học xong thì lớp kế tiếp là gì"
export function findNearestFutureSession(afterWeek: number, afterDay: number) {
    const candidates: any[] = [];
    dash.subjects.forEach(sub => {
        // Cùng quy tắc isSubjectActiveInWeek() (shared.ts): buổi KHÔNG có chuỗi tuần = học mọi tuần
        // (trước đây bị bỏ qua hẳn nên không bao giờ được chọn làm "lớp tiếp theo").
        const hasWeeks = !!(sub.weeks && String(sub.weeks).trim());
        const lastW = hasWeeks ? sub.weeks!.length - 1 : afterWeek + 1;
        for (let w = afterWeek; w <= lastW; w++) {
            if (!isSubjectActiveInWeek(sub, w)) continue;
            if (w > afterWeek || sub.day > afterDay) {
                candidates.push({ sub, w, day: sub.day });
                break;
            }
        }
    });
    if (!candidates.length) return null;
    candidates.sort((a, b) => {
        if (a.w !== b.w) return a.w - b.w;
        if (a.day !== b.day) return a.day - b.day;
        const ra = parsePeriodRange(a.sub), rb = parsePeriodRange(b.sub);
        return (ra ? ra.startMin : 0) - (rb ? rb.startMin : 0);
    });
    return candidates[0];
}

// resolveDisplayName() giờ nằm ở shared.ts (dùng chung với calendar.js, tránh mỗi nơi
// tự viết lại logic full_name/hide_email/email riêng)
