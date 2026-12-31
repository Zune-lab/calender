// Đọc ngày, giờ, độ dài từ câu tiếng Việt: "học toán 7h tối mai 2 tiếng". Không chạm DOM.
export interface QuickAdd { title: string; date?: Date; start?: number; end?: number; duration?: number }

const L = '(?<![\\p{L}\\d])', R = '(?![\\p{L}\\d])';
const PERIOD = '(sáng|trưa|chiều|tối|đêm)';
const clock = '(\\d{1,2})(?:(?:h|g| giờ)(\\d{2})?|:(\\d{2}))';

function toMin(h: string, m: string | undefined, period: string | undefined) {
    let hour = Number(h);
    const min = Number(m || 0), p = period?.toLowerCase();
    if (hour > 23 || min > 59) return null;
    if (hour < 12 && (p === 'chiều' || p === 'tối' || (p === 'đêm' && hour >= 6) || (p === 'trưa' && hour < 5))) hour += 12;
    return hour * 60 + min;
}

export function parseQuickAdd(input: string, now = new Date()): QuickAdd {
    let text = ` ${input.normalize('NFC')} `;
    const out: QuickAdd = { title: '' };
    const take = (source: string, flags = 'iu') => {
        const m = text.match(new RegExp(L + source + R, flags));
        if (m) text = text.slice(0, m.index) + ' ' + text.slice(m.index! + m[0].length);
        return m;
    };
    const day = (add: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + add);

    // Độ dài: chỉ "tiếng" và "phút" ("2 giờ" được hiểu là mốc giờ)
    const long = take('(?:trong )?(\\d+(?:[.,]\\d)?) ?tiếng( rưỡi)?');
    const short = take('(?:trong )?(\\d{1,3}) ?phút');
    const duration = (long ? Number(long[1].replace(',', '.')) * 60 + (long[2] ? 30 : 0) : 0) + (short ? Number(short[1]) : 0);
    if (duration > 0) out.duration = Math.round(duration);

    let period: string | undefined;
    const range = take(`(?:từ )?${clock} ?(?:-|–|đến|tới) ?${clock}(?: ${PERIOD})?`);
    const single = range ? null : take(`(?:lúc )?${clock}( rưỡi)?(?: ${PERIOD})?`);
    if (range) {
        period = range[7];
        const start = toMin(range[1], range[2] || range[3], period), end = toMin(range[4], range[5] || range[6], period);
        if (start !== null && end !== null && end > start) { out.start = start; out.end = end; }
        else text += range[0]; // giờ không hợp lệ -> giữ nguyên chữ
    } else if (single) {
        period = single[5];
        const start = toMin(single[1], single[2] || single[3] || (single[4] ? '30' : undefined), period);
        if (start !== null) out.start = start;
        else text += single[0];
    }

    // "tối mai", "sáng nay": buổi đứng trước ngày
    const rel = take(`${PERIOD} (mai|nay|mốt)`);
    if (rel) {
        out.date = day({ nay: 0, mai: 1, mốt: 2 }[rel[2].toLowerCase() as 'nay' | 'mai' | 'mốt']);
        if (out.start !== undefined && !period && out.start < 720) {
            out.start = toMin(String(Math.floor(out.start / 60)), String(out.start % 60), rel[1])!;
        }
    } else if (take('hôm nay')) out.date = day(0);
    else if (take('ngày mốt') || take('ngày kia')) out.date = day(2);
    // "mai" viết thường; "Mai" viết hoa có thể là tên người
    else if (take('[Nn]gày mai', 'u') || take('mai', 'u')) out.date = day(1);
    else {
        const week = take('(?:thứ ([2-7])|chủ nhật|CN)');
        const dm = week ? null : take('(?:ngày )?(\\d{1,2})/(\\d{1,2})');
        if (week) {
            const target = week[1] ? Number(week[1]) - 1 : 0; // Date.getDay(): 0 = Chủ Nhật
            out.date = day((target - now.getDay() + 7) % 7);
        } else if (dm) {
            const d = Number(dm[1]), m = Number(dm[2]) - 1;
            let date = new Date(now.getFullYear(), m, d);
            if (date < day(0)) date = new Date(now.getFullYear() + 1, m, d);
            if (date.getDate() === d && date.getMonth() === m) out.date = date;
            else text += dm[0];
        }
    }

    out.title = text.replace(/\s+/g, ' ').trim();
    return out;
}
