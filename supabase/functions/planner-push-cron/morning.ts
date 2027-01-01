// Nội dung thông báo tóm tắt buổi sáng: lịch học, lịch thi, việc trong ngày. Hàm thuần, không đụng DB.

// Giờ bắt đầu từng tiết, giống SGU_PERIOD_TIMES trong core/shared.ts (đổi ở đâu thì đổi cả 2 nơi)
const PERIOD_START = ["", "07:00", "07:50", "09:00", "09:50", "10:40", "13:00", "13:50", "15:00", "15:50", "16:40", "17:40", "18:30", "19:20", "20:10"];
// Giống SUBJECT_SUFFIX_RE / baseSubjectKey trong core/shared.ts: khoá môn của bảng class_absences
const SUFFIX_RE = /\s*(?:\(\s*(?:thực hành|lý thuyết|th|lt|nhóm[^)]*|tổ[^)]*)\s*\)|-\s*(?:thực hành|lý thuyết|th|lt|n\d+|nhóm\s*\d+|tổ\s*\d+))\s*$/i;
function subjectKey(name: unknown) {
    let label = String(name || "").normalize("NFC").trim();
    while (SUFFIX_RE.test(label)) label = label.replace(SUFFIX_RE, "").trim();
    return label.toLowerCase();
}

const pad = (n: string | number) => String(n).padStart(2, "0");
// "DD/MM/YYYY", "DD-MM-YY" hoặc "YYYY-MM-DD" -> "YYYY-MM-DD"
function isoDate(s: unknown) {
    const p = String(s || "").trim().split(/[-/]/);
    if (p.length !== 3) return "";
    const [y, m, d] = p[0].length === 4 ? p : [p[2].length === 2 ? "20" + p[2] : p[2], p[1], p[0]];
    return `${y}-${pad(m)}-${pad(d)}`;
}
// "7:00", "7g30", "07h00" -> "07:00"; không đọc được thì giữ nguyên
function clock(s: unknown) {
    const m = /(\d{1,2})\s*[:hg]\s*(\d{2})?/i.exec(String(s || ""));
    return m ? `${pad(m[1])}:${m[2] ?? "00"}` : String(s || "").trim();
}

export type MorningData = { semesterStart?: string; subjects: any[]; marks: any[]; exams: any[]; plans: any[] };

export function buildMorning(today: string, data: MorningData): { title: string; body: string } | null {
    const t = Date.parse(today + "T00:00:00Z");
    const days = data.semesterStart ? Math.round((t - Date.parse(data.semesterStart.slice(0, 10) + "T00:00:00Z")) / 86400000) : -1;
    const day = (new Date(t).getUTCDay() + 6) % 7 + 2; // TKB: 2 = Thứ Hai ... 8 = Chủ Nhật
    const week = Math.floor(days / 7);

    const classes = days < 0 ? [] : data.subjects.flatMap((s) => {
        const m = /Tiết\s*(\d+)\s*-\s*(\d+)/i.exec(s.time_slot || "");
        const weeks = String(s.weeks || "");
        const active = !weeks.trim() || (week < weeks.length && !"- ".includes(weeks.charAt(week)));
        if (!m || Number(s.day) !== day || !active) return [];
        const first = Math.min(+m[1], +m[2]);
        const exact = /\d{1,2}:\d{2}/.exec(s.exact_time || "");
        const time = exact ? clock(exact[0]) : PERIOD_START[first] ?? "";
        const mark = data.marks.find((x) => x.subject_key === subjectKey(s.name) && x.class_date === today && x.start_period === first);
        const note = mark?.kind === "off" ? " — thầy cho nghỉ" : mark ? " — bạn đã báo cúp" : s.room ? ` · ${s.room}` : "";
        return [{ time, going: !mark, line: `${time} ${s.name}${note}` }];
    }).sort((a, b) => a.time.localeCompare(b.time));

    const exams = data.exams.filter((e) => isoDate(e.exam_date) === today)
        .map((e) => `Thi ${clock(e.exam_time)} ${e.subject_name}${e.room ? ` · ${e.room}` : ""}`);
    const plans = [...data.plans].sort((a, b) => a.start_min - b.start_min);
    if (!classes.length && !exams.length && !plans.length) return null;

    const going = classes.filter((c) => c.going).length;
    const head = [
        exams.length && `${exams.length} môn thi`,
        classes.length && (going ? `${going} ca học` : "nghỉ học"),
        plans.length && `${plans.length} việc`,
    ].filter(Boolean).join(" · ");
    const names = plans.slice(0, 3).map((p) => p.title || "Việc chưa đặt tên").join(", ");
    const more = plans.length > 3 ? ` (+${plans.length - 3})` : "";
    return {
        title: `Hôm nay: ${head}`,
        body: [...exams, ...classes.map((c) => c.line), ...(plans.length ? [`Việc: ${names}${more}`] : [])].join("\n"),
    };
}
