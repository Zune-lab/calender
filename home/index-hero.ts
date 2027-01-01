// @ts-check
import { escapeHtml, parseVNExamDate, fmtLocalDate, baseSubjectKey, isSubjectActiveInWeek, calendarDayDiff, calcCurrentWeekNumber, getSavedSubjectColors, examStartDate, getPriorityInfo, SUBJECT_GRADIENTS, buildSubjectColorMap, dayLabelVN, daysBetweenDateStrings, byId } from '../core/shared';
import { resolveAccentForUser } from '../core/theme';
import { dash, heroSubjectId, heroSubjectIds, setHeroSubjects, daySessions, buildBlocks, blockForSession, heroBreakChips, setHeroBreaks, paintHeroBreaks, findNearestFutureSession } from './index';
import { applyAmbientTint } from './index-shell';
// ===== index-hero.js ===== hero: lịch thi hôm nay, đếm ngược, vẽ hero
// Tách ra từ index.ts.

// ==========================================
// LỊCH THI HÔM NAY -> ƯU TIÊN HIỆN Ở HERO DASHBOARD
// ==========================================
function findTodayExam(examsData: Exam[], now: Date) {
    if (!examsData || !examsData.length) return null;

    // FIX BUG "LỊCH THI HÔM NAY KHÔNG BAO GIỜ HIỆN VỚI NGÀY DẠNG DD/MM/YY (năm 2 số)":
    // trước đây ở đây có 1 bản parseExamDate() TỰ VIẾT RIÊNG, khác bản dùng chung
    // parseVNExamDate() ở shared.ts — bản riêng này chỉ nhận diện được năm khi p[0] HOẶC p[2]
    // dài đúng 4 ký tự, nên với "05/09/26" (DD/MM/YY, năm 2 số) cả 2 điều kiện đều sai ->
    // luôn trả về null -> exam hôm nay không bao giờ được phát hiện, dù đúng ngày, không có lỗi
    // hay cảnh báo gì để nhận ra. Dùng lại đúng parseVNExamDate() dùng chung (đã xử lý đúng cả
    // DD/MM/YYYY, YYYY-MM-DD, DD-MM-YYYY, DD/MM/YY) để không còn 2 bản logic lệch nhau nữa.
    const todayStr = now.toDateString();
    const todays = examsData.filter((exam: Exam) => {
        const d = parseVNExamDate(exam.exam_date);
        return d && d.toDateString() === todayStr;
    });
    if (!todays.length) return null;
    // NHIỀU MÔN THI CÙNG NGÀY: trước đây luôn lấy môn đầu tiên (kể cả đã thi xong). Giờ lấy môn SẮP thi gần nhất;
    // hết môn sắp thi thì lấy môn thi muộn nhất trong ngày. Môn không đọc được giờ xếp cuối.
    const withStart = todays.map((exam: Exam) => ({ exam, start: examStartDate(exam) }));
    const timed = withStart.filter((x: any) => x.start).sort((a: any, b: any) => a.start - b.start);
    const upcoming = timed.find((x: any) => x.start > now);
    if (upcoming) return upcoming.exam;
    if (timed.length) return timed[timed.length - 1].exam;
    return todays[0];
}

// ==========================================
// HERO: GIỜ HỌC LỚN + ĐẾM NGƯỢC (cập nhật mỗi 30s, tự render lại khi tới mốc)
// ==========================================
let heroTickTimer: any = null;
let heroTickFn: any = null; // hàm tick hiện tại, để vẽ bù ngay khi tab hiện lại
let heroLastArgs: any = null;

export function fmtHeroDuration(mins: number) {
    mins = Math.max(0, Math.ceil(mins));
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60), m = mins % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
}

// "07:00 -> 09:50" => "07:00 – 09:50" (không để mũi tên làm xuống dòng)
function fmtHeroHours(raw: any) {
    return String(raw || '').replace(/\s*(?:->|→|=>)\s*/, ' – ').trim();
}

function stopHeroTick() {
    if (heroTickTimer) { clearInterval(heroTickTimer); heroTickTimer = null; }
    heroTickFn = null;
}

// Trả hero về dạng chữ thường (các trạng thái "trống lịch", "kỳ học kết thúc"... tự gán innerText)
function resetHeroTimeRow() {
    stopHeroTick();
    const p = document.getElementById('mini-tkb-time');
    if (p) p.classList.remove('hero-time-row');
    setHeroBreaks([]);
}

// Dựng dòng: [NHÃN NGÀY] [GIỜ LỚN] [chip đếm ngược] — dùng textContent nên an toàn với dữ liệu từ DB
function setHeroTime(dayLabel: string, hoursText: string, chip: any) {
    const p = document.getElementById('mini-tkb-time');
    if (!p) return;
    p.textContent = '';
    p.classList.add('hero-time-row');
    const day = document.createElement('span');
    day.className = 'hero-day';
    day.textContent = dayLabel;
    p.appendChild(day);
    if (hoursText) {
        const hrs = document.createElement('span');
        hrs.className = 'hero-hours';
        hrs.textContent = fmtHeroHours(hoursText);
        p.appendChild(hrs);
    }
    if (chip && chip.text) {
        const c = document.createElement('span');
        c.id = 'hero-countdown';
        c.className = 'hero-countdown' + (chip.kind ? ' ' + chip.kind : '');
        c.textContent = chip.text;
        p.appendChild(c);
    }
}

// buildChip(now) -> {text, kind} | null. Khi trả null (tới mốc) => render lại hero để chuyển trạng thái.
function startHeroTick(buildChip: any) {
    stopHeroTick();
    const tick = () => {
        paintHeroBreaks(new Date());
        const el = document.getElementById('hero-countdown');
        const chip = el ? buildChip(new Date()) : null;
        if (!chip) {
            stopHeroTick();
            if (heroLastArgs) {
                const before = heroSubjectId;
                renderHero(new Date(), heroLastArgs.weekIndex, heroLastArgs.examsData);
                if (heroSubjectId !== before) refreshActiveWidget();
            }
            return;
        }
        if (!el) return;
        el.textContent = chip.text;
        el.className = 'hero-countdown' + (chip.kind ? ' ' + chip.kind : '');
    };
    heroTickFn = tick;
    // Tab ẩn thì không cần vẽ lại (đỡ tốn pin); khi hiện lại sẽ vẽ bù ngay ở listener bên dưới.
    heroTickTimer = setInterval(() => { if (!document.hidden) tick(); }, 30000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && heroTickFn) heroTickFn(); });

function classCountdownChip(status: string, range: any, d: any) {
    const cur = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
    if (status === 'ongoing') {
        const left = range.endMin - cur;
        if (left <= 0) return null;
        return { text: `Ends in ${fmtHeroDuration(left)}`, kind: 'live' };
    }
    if (status === 'today') {
        const until = range.startMin - cur;
        return until > 0 ? { text: `Starts in ${fmtHeroDuration(until)}`, kind: until <= 15 ? 'soon' : '' } : null;
    }
    return null;
}

// Nhãn ngày: HÔM NAY / NGÀY MAI / THỨ X (· TUẦN N nếu không phải tuần này)
function heroDayLabel(sessionDay: number, curDay: number, status: string, sessionWeek: number, weekIndex: number) {
    if (status === 'ongoing' || status === 'today') return 'TODAY';
    const dayName = dayLabelVN(sessionDay, true);
    const sameWeek = sessionWeek === weekIndex;
    const tomorrow = (sameWeek && sessionDay === curDay + 1) ||
                     (sessionWeek === weekIndex + 1 && curDay === 8 && sessionDay === 2);
    if (tomorrow) return 'TOMORROW';
    return sameWeek ? dayName : `${dayName} · WEEK ${sessionWeek + 1}`;
}

function renderExamDayHero(exam: Exam, now: Date) {
    const rawName = (exam.subject_name || 'Exam subject').trim();

    // Tính còn bao nhiêu phút tới giờ thi để quyết định mức độ khẩn cấp hiển thị
    const examStart = examStartDate(exam); // null nếu không đọc được giờ thi
    const minutesUntilExam = examStart ? (examStart.getTime() - now.getTime()) / 60000 : null;

    const isUrgent = minutesUntilExam !== null && minutesUntilExam > 0 && minutesUntilExam <= 30;
    const isPast = minutesUntilExam !== null && minutesUntilExam <= 0;

    byId('mini-tkb-name').innerText = rawName;
    const examChipFor = (d: any) => {
        if (!examStart) return null;
        const m = (examStart.getTime() - d.getTime()) / 60000;
        return m > 0 ? { text: `Thi sau ${fmtHeroDuration(m)}`, kind: m <= 30 ? 'soon' : '' } : null;
    };
    setHeroTime(isPast ? 'EXAM DONE' : 'TODAY', exam.exam_time || '', isPast ? null : examChipFor(now));
    if (!isPast && examStart) startHeroTick(examChipFor);
    byId('mini-tkb-room').innerText = exam.room || "N/A";
    byId('mini-tkb-gv').innerText = exam.course_code || "—";
    byId('val-bg-text').innerText = exam.course_code || "THI";
    byId('hero-status').innerText = isUrgent
        ? `⚠ ${Math.ceil(minutesUntilExam)} MINUTES LEFT!`
        : (isPast ? "TODAY'S EXAM IS DONE" : "EXAM TODAY");

    // Nhãn "Giảng viên" vốn dùng cho lớp học thường -> đổi nhãn cho đúng ngữ cảnh thi
    const gvLabel = document.getElementById('mini-tkb-gv-label');
    if (gvLabel) gvLabel.innerText = 'Code:';

    const finalColor = isUrgent ? '#ff1744' : '#FF3366';
    document.documentElement.style.setProperty('--accent', finalColor);
    applyAmbientTint(finalColor);
}

// Tuần học hiện tại (0-indexed, -1 = kỳ chưa bắt đầu) TÍNH LẠI từ `now` mỗi lần — trước đây tính 1 lần lúc khởi tạo rồi đóng băng
// trong heroLastArgs, nên để tab mở qua nửa đêm Chủ nhật -> Thứ Hai thì hero + ô "buổi học tuần này" vẫn của tuần cũ.
// (calcCurrentWeekNumber là 1-indexed nên trừ 1 — cùng công thức với trang TKB.)
export function currentWeekIndex(now: Date) {
    return calendarDayDiff(now, dash.semesterStartDate) >= 0 ? calcCurrentWeekNumber(now, dash.semesterStartDate) - 1 : -1;
}

function paintStats(weekIndex: number, examsData: Exam[]) {
    const active = weekIndex >= 0 ? dash.subjects.filter(sub => isSubjectActiveInWeek(sub, weekIndex)).length : 0;
    // Bài tập + ghi chú có hạn từ hôm nay đến 7 ngày tới (cùng nguồn với tab "Sắp tới hạn")
    const dueSoon = [...(window.allTasks || []), ...(window.allNotes || [])].filter(item => {
        if (!item.due_date) return false;
        const days = daysBetweenDateStrings(fmtLocalDate(new Date()), item.due_date);
        return days >= 0 && days <= 7;
    });
    byId('stat-due-count').innerText = String(dueSoon.length);
    byId('stat-tkb-count').innerText = String(active);
    // Chỉ đếm kỳ thi từ hôm nay trở đi (ngày không đọc được thì vẫn đếm, tránh giấu mất môn)
    const today = fmtLocalDate(new Date());
    byId('stat-exam-count').innerText = String((examsData || []).filter(exam => {
        const d = parseVNExamDate(exam.exam_date);
        return !d || fmtLocalDate(d) >= today;
    }).length);
}

export function renderHero(now: Date, _ignoredWeekIndex: unknown, examsData: Exam[]) {
    const weekIndex = currentWeekIndex(now);
    paintStats(weekIndex, examsData);
    const nextLineEl = document.getElementById('tkb-next-line');
    const nextTextEl = document.getElementById('tkb-next-text');
    if (nextLineEl) nextLineEl.style.display = 'none'; // mặc định ẩn, chỉ bật khi có dữ liệu thật
    heroLastArgs = { examsData };
    resetHeroTimeRow(); // dừng đếm ngược cũ + bỏ kiểu "giờ lớn" cho các trạng thái chỉ có chữ

    // Reset nhãn về mặc định "Giảng viên:" trước, tránh dính chữ "Mã MH:" từ lần render lịch thi trước đó
    const gvLabelReset = document.getElementById('mini-tkb-gv-label');
    if (gvLabelReset) gvLabelReset.innerText = 'Lecturer:';

    // ƯU TIÊN HÀNG ĐẦU: nếu HÔM NAY có lịch thi, hiện ngay thông tin đó ở hero,
    // bất kể lịch học bình thường còn hay đã hết (thi quan trọng hơn lớp học thường)
    const todayExam = findTodayExam(examsData, now);
    if (todayExam) {
        setHeroSubjects([]); // ngày thi không gắn với 1 "subject_details.subject_id" cụ thể
        renderExamDayHero(todayExam, now);
        return;
    }

    if (!dash.subjects.length) {
        setHeroSubjects([]);
        byId('mini-tkb-name').innerText = "NO CLASSES";
        byId('mini-tkb-time').innerText = "Click the Timetable icon to load your data";
        byId('val-bg-text').innerText = "SGU";
        byId('hero-status').innerText = "NO DATA YET";
        
        // Màu accent khi chưa nhập TKB — ưu tiên màu người dùng tự chọn ở Cài Đặt,
        // nếu chưa có thì rơi về hash ổn định theo tài khoản (xem shared.ts)
        const randomColor = resolveAccentForUser(dash.userId);
        document.documentElement.style.setProperty('--accent', randomColor);
        applyAmbientTint(randomColor);
        return;
    }

    const curDay = now.getDay() === 0 ? 8 : now.getDay() + 1;
    const curMins = now.getHours() * 60 + now.getMinutes();

    let upcoming: any = null;   // buổi học đầu tiên của khối đang hiển thị
    let block: HeroBlock | null = null;      // khối đã gộp các buổi cùng môn liền nhau (giờ, ra chơi, phòng, GV)
    let status = 'future'; // 'ongoing' (đang học) | 'today' (chưa tới giờ, học hôm nay) | 'future' (ngày khác)
    let dayBlocks: HeroBlock[] = [];    // các khối của ngày đang hiển thị (để biết có nghỉ trưa không)
    let nextAfter: any = null;  // khối học kế tiếp { block, day }, để hiển thị khi lớp hiện tại kết thúc
    let upcomingWeek = weekIndex; // tuần (0-indexed) của buổi học đang hiển thị

    // Khối học kế tiếp ở ngày/tuần khác (đã gộp), hoặc null
    const nextFutureAfter = () => {
        const f = findNearestFutureSession(weekIndex, curDay);
        return f ? { block: blockForSession(f.sub, f.w, f.day), day: f.day } : null;
    };

    if (weekIndex >= 0) {
        // Gộp các tiết cùng môn nằm liền nhau (vd C# 13:00–15:50 rồi 15:50–17:30 -> 13:00–17:30)
        const activeToday = buildBlocks(daySessions(weekIndex, curDay));
        dayBlocks = activeToday;

        // 1. Có lớp nào ĐANG diễn ra đúng lúc này không? (so theo giờ thật, không chỉ theo ngày)
        // Giờ ra chơi nằm trong khối nên vẫn tính là đang học, không nhảy sang "lớp tiếp theo".
        const ongoingIdx = activeToday.findIndex(x => curMins >= x.startMin && curMins < x.endMin);
        if (ongoingIdx !== -1) {
            block = activeToday[ongoingIdx];
            status = 'ongoing';
            const nextToday = activeToday[ongoingIdx + 1];
            nextAfter = nextToday ? { block: nextToday, day: curDay } : nextFutureAfter();
        } else {
            // 2. Chưa tới giờ nhưng vẫn còn lớp hôm nay phía trước
            const todayUpcoming = activeToday.find(x => x.startMin > curMins);
            if (todayUpcoming) {
                block = todayUpcoming;
                status = 'today';
            }
        }

        // 3. Hôm nay hết lịch (hoặc chưa có lịch hôm nay) -> tìm buổi gần nhất trong tương lai
        if (!block) {
            const found = findNearestFutureSession(weekIndex, curDay);
            if (found) {
                dayBlocks = buildBlocks(daySessions(found.w, found.day));
                block = dayBlocks.find(b => b.subs.includes(found.sub)) || blockForSession(found.sub, found.w, found.day);
                upcomingWeek = found.w;
                status = 'future';
            }
        }
        upcoming = block ? block.sub : null;
    }

    // ĐÃ SỬA: Khi lịch học kết thúc, background cũng sẽ random thay vì chỉ là màu Đỏ mặc định
    if (!upcoming) {
        setHeroSubjects([]);
        if (weekIndex < 0) {
            // weekIndex = -1 nghĩa là semesterStartDate còn nằm trong TƯƠNG LAI -> kỳ CHƯA bắt đầu,
            // không phải đã kết thúc. Tách nhánh riêng để không hiển thị nhầm "SEMESTER OVER".
            // diffDays được tính riêng trong initDashboard() nên KHÔNG tồn tại ở đây -> phải tự
            // tính lại từ (now, semesterStartDate) là 2 biến sẵn có trong phạm vi renderHero.
            const diffDaysLocal = calendarDayDiff(now, dash.semesterStartDate);
            const daysLeft = Math.abs(diffDaysLocal);
            byId('mini-tkb-name').innerText = "SEMESTER NOT STARTED";
            byId('mini-tkb-time').innerText = `${daysLeft} days until the semester starts`;
            byId('mini-tkb-room').innerText = "—";
            byId('mini-tkb-gv').innerText = "—";
            byId('val-bg-text').innerText = "SOON";
            byId('hero-status').innerText = "STARTING SOON";
        } else {
            // weekIndex >= 0 nhưng vẫn không tìm được buổi học nào trong toàn bộ chuỗi weeks
            // -> đây mới là trường hợp thực sự đã học hết lịch (SEMESTER OVER).
            byId('mini-tkb-name').innerText = "SEMESTER OVER";
            byId('mini-tkb-time').innerText = "All scheduled classes are done!";
            byId('mini-tkb-room').innerText = "At home";
            byId('mini-tkb-gv').innerText = "Self-study";
            byId('val-bg-text').innerText = "FINISH";
            byId('hero-status').innerText = "GOOD LUCK ON EXAMS";
        }

        // Màu accent khi chưa/đã hết kỳ học — ưu tiên màu người dùng tự chọn ở Cài Đặt,
        // nếu chưa có thì rơi về hash ổn định theo tài khoản (xem shared.ts)
        const randomColor = resolveAccentForUser(dash.userId);
        document.documentElement.style.setProperty('--accent', randomColor);
        applyAmbientTint(randomColor);
        return;
    }

    // FIX: lưu lại đúng id môn học đang hiển thị ở Hero, để widget BÀI TẬP/GHI CHÚ bên dưới lọc
    // đúng theo môn này (xem switchWidget) thay vì gộp chung ghi chú của mọi môn học lại.
    if (!block) return;
    setHeroSubjects(block.subs);

    const rawName = block.name;
    byId('mini-tkb-name').innerText = rawName;
    // block có startMin/endMin/breaks -> dùng thẳng làm "range" cho chip đếm ngược (tính tới hết CẢ khối gộp)
    const classRange = block.endMin > block.startMin ? block : null;
    const classChipFor = (d: any) => classRange ? classCountdownChip(status, classRange, d) : null;
    setHeroTime(
        heroDayLabel(upcoming.day, curDay, status, upcomingWeek, weekIndex),
        block.hoursText,
        classChipFor(now)
    );
    setHeroBreaks(heroBreakChips(block, dayBlocks, status));
    if (status === 'ongoing' || status === 'today') startHeroTick(classChipFor);
    byId('mini-tkb-room').innerText = block.room || "N/A";
    byId('mini-tkb-gv').innerText = block.lecturer || "N/A";
    byId('val-bg-text').innerText = upcoming.course_code || "SGU";
    byId('hero-status').innerText =
        status === 'ongoing' ? "IN PROGRESS" :
        status === 'today' ? "COMING UP" : "NEXT CLASS";

    // Hiển thị "lớp kế tiếp" khi lớp hiện tại đang diễn ra, để dù hết tiết sớm vẫn biết tiết sau là gì
    if (status === 'ongoing' && nextAfter && nextLineEl && nextTextEl) {
        const dayLabel = nextAfter.day === curDay ? "today" : dayLabelVN(nextAfter.day);
        nextTextEl.innerText = `${nextAfter.block.name} • ${dayLabel}, ${nextAfter.block.hoursText}`;
        nextLineEl.style.display = 'flex';
    }

    const colorMap = buildSubjectColorMap(dash.subjects); // cùng bảng màu + cùng thứ tự gán với trang TKB (shared.ts)

    const savedColors = getSavedSubjectColors();
    // GIỮ NGUYÊN THEO YÊU CẦU: màu ở đây LUÔN theo đúng môn học đang hiển thị (không bị màu
    // 'customAccent' ở Cài Đặt ghi đè), để nhìn màu là biết ngay sắp học môn gì. "Đổi màu Accent
    // hệ thống" ở Cài Đặt chỉ có tác dụng ở các màn hình KHÔNG có môn học cụ thể để tô theo
    // (chưa nhập TKB, kỳ học chưa bắt đầu/đã kết thúc) — xem nhánh "if (!upcoming)" phía trên.
    const subjectKey = baseSubjectKey(rawName);
    const finalColor = savedColors[subjectKey] || (colorMap[subjectKey] && colorMap[subjectKey][0]) || SUBJECT_GRADIENTS[0][0];

    document.documentElement.style.setProperty('--accent', finalColor);
    applyAmbientTint(finalColor);
}

window.switchWidget = function(idx, btn) {
    if(btn) {
        btn.parentElement.querySelectorAll('button').forEach((b: any) => b.classList.remove('active'));
        btn.classList.add('active');
    }
    const box = document.getElementById('widget-dynamic-content');
    if(!box) return;

    // TAB 3 "SẮP TỚI HẠN": gộp chung Bài Tập + Ghi Chú có đặt Hạn (due_date) thành 1 danh sách
    // DUY NHẤT, sắp theo hạn gần nhất lên đầu — kiểu "Agenda view" của Google Calendar. Khác 2 tab
    // kia, danh sách này KHÔNG lọc theo môn đang hiển thị ở Hero (heroSubjectId): mục đích là luôn
    // thấy được việc nào sắp tới hạn nhất trên toàn bộ workspace, bất kể Hero đang hiện môn nào.
    if (idx === 2) {
        const merged = [...(window.allTasks || []), ...(window.allNotes || [])]
            .filter(d => d.due_date);
        // Việc CÒN HẠN lên trước (gần nhất trước); việc TRỄ HẠN xếp sau (mới trễ trước) — trước đây sort tăng dần chung nên việc trễ
        // từ lâu chiếm hết 5 chỗ và đẩy việc sắp tới ra ngoài danh sách.
        const _today = fmtLocalDate(new Date());
        const _days = (d: Task) => daysBetweenDateStrings(_today, d.due_date);
        merged.sort((a, b) => {
            const da = _days(a), db = _days(b);
            if ((da < 0) !== (db < 0)) return da < 0 ? 1 : -1;
            return da < 0 ? db - da : da - db;
        });

        if (!merged.length) {
            box.innerHTML = `<div class="empty-state"><i class="fas fa-calendar-check"></i> No tasks or notes due soon.</div>`;
            return;
        }

        const todayStr = fmtLocalDate(new Date()); // ngày LOCAL (toISOString là UTC: 00:00–07:00 sáng ở VN còn ra "hôm qua")
        box.innerHTML = merged.slice(0, 5).map(item => {
            const daysUntil = daysBetweenDateStrings(todayStr, item.due_date);
            const dueLabel = daysUntil < 0 ? `${-daysUntil} days overdue` : (daysUntil === 0 ? 'Today' : `${daysUntil} days left`);
            const typeLabel = item.type === 'task' ? 'Task' : 'Note';
            const dotColor = getPriorityInfo(item.priority).color;
            return `
            <div class="list-item" data-tab="timetable">
                <div class="list-icon" style="color:${dotColor};"><i class="fas fa-circle" style="font-size:8px;"></i></div>
                <div class="list-text"><h4>${item.content ? escapeHtml(item.content) : "Empty"}</h4><p>${typeLabel} · ${dueLabel}</p></div>
            </div>`;
        }).join('');
        return;
    }

    const rawData = idx === 0 ? (window.allTasks || []) : (window.allNotes || []);
    // FIX: CHỈ hiện đúng bài tập/ghi chú của MÔN đang hiển thị ở Hero phía trên (so theo
    // subject_details.subject_id), thay vì gộp ghi chú của TẤT CẢ môn học lại — trước đây hero
    // đang hiện "Cầu Lông 1" mà widget dưới lại lòi ra ghi chú của môn hoàn toàn khác, gây hiểu
    // lầm là ghi chú đó thuộc về môn đang hiển thị.
    const data = heroSubjectIds.length ? rawData.filter(d => heroSubjectIds.includes(d.subject_id)) : [];
    const icon = idx === 0 ? 'fa-tasks' : 'fa-pen';

    if (!data.length) {
        const emptyMsg = !heroSubjectIds.length
            ? "No subject is currently shown."
            : (idx === 0 ? "All tasks for this subject are done!" : "No notes for this subject yet.");
        box.innerHTML = `<div class="empty-state"><i class="fas ${idx === 0 ? 'fa-check-circle' : 'fa-sticky-note'}"></i> ${emptyMsg}</div>`;
        return;
    }

    box.innerHTML = data.slice(0, 3).map(item => `
        <div class="list-item" data-tab="timetable">
            <div class="list-icon" style="color: var(--accent);"><i class="fas ${icon}"></i></div>
            <div class="list-text"><h4>${item.content ? escapeHtml(item.content) : "Empty"}</h4><p>Click to open Workspace</p></div>
        </div>
    `).join('');
};

// Vẽ lại nội dung của TAB ĐANG ĐƯỢC CHỌN (không ép về tab 0) — dùng sau khi hero đổi môn.
export function refreshActiveWidget() {
    const btn = document.querySelector('.widget-tabs button.active');
    const idx = btn ? Array.prototype.indexOf.call(btn.parentElement?.children ?? [], btn) : 0;
    window.switchWidget(Math.max(0, idx), btn);
}

// Tab nền bị trình duyệt làm chậm/đóng băng timer -> quay lại tab thì đếm ngược/hero có thể cũ cả
// phút. Vẽ lại ngay khi tab hiện trở lại.
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !heroLastArgs || !dash.subjects) return;
    const before = heroSubjectId;
    renderHero(new Date(), heroLastArgs.weekIndex, heroLastArgs.examsData);
    if (heroSubjectId !== before) refreshActiveWidget();
});
