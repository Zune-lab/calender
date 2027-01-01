// =========================================================
// SGU WORKSPACE — planner-push-cron
// pg_cron gọi Edge Function này MỖI PHÚT (xem supabase/push_setup.sql). Toàn bộ thông báo chạy PHÍA SERVER nên nhận được
// kể cả khi app/trình duyệt đã tắt hẳn — người dùng KHÔNG cần mở app:
//   1) Báo trước N phút cho việc trong Kế Hoạch Ngày (N = user_settings.notif_lead_min, mặc định 5)
//   2) Chuông "⏰ Đến giờ" đúng giờ bắt đầu (cùng tag với mốc 1 -> thay thế, không chồng 2 thông báo)
//   3) Báo HẠN cho Ghi chú/Công việc theo mức ưu tiên: 1 lần khi vào cửa sổ báo trước + 1 lần đúng ngày hạn
//   4) Tóm tắt buổi sáng lúc 06:00: lịch học (kèm nghỉ / cúp đã đánh dấu), lịch thi, việc trong ngày
// Ngoài ra: POST {"test": true} kèm JWT người dùng -> gửi 1 thông báo thử tới thiết bị của chính người đó (nút "Gửi thử" ở Cài đặt).
// Tag thông báo trùng với client (evt_<ngày>_<id>, detail_...) nên nếu app đang mở thì chỉ hiện 1 thông báo.
// =========================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { buildMorning } from "./morning.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY")!;
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY")!;
// QUAN TRỌNG cho iPhone: Apple (APNs web push) từ chối VAPID subject giả. Hãy `supabase secrets set VAPID_SUBJECT=mailto:<email thật của bạn>`.
// Có đặt CRON_SECRET thì chỉ lời gọi mang đúng header x-cron-secret mới được chạy phần nhắc (xem cron_secret_setup.sql).
const CRON_SECRET = Deno.env.get("CRON_SECRET");
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com";

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

const DEFAULT_LEAD_MIN = 5;
// Giống PRIORITY_LEVELS trong shared.js (đổi ở đâu thì đổi cả 2 nơi)
const PRIORITY: Record<string, { label: string; leadDays: number }> = {
    high: { label: "Quan trọng", leadDays: 7 },
    normal: { label: "Bình thường", leadDays: 5 },
    low: { label: "Không quan trọng lắm", leadDays: 3 },
};
const prio = (k?: string) => PRIORITY[k ?? ""] ?? PRIORITY.normal;
const MAX_LEAD_DAYS = 7;

// Báo Hạn chỉ trong khung giờ ban ngày (VN) để không đánh thức người dùng lúc nửa đêm; chạy mỗi 5 phút cho nhẹ DB.
const DEADLINE_FROM_MIN = 7 * 60;
const DEADLINE_TO_MIN = 22 * 60;

// Tóm tắt buổi sáng: gửi trong khung 06:00–07:00 (mỗi 5 phút, để lỡ lỗi tạm thời còn thử lại)
const MORNING_FROM_MIN = 6 * 60;
const MORNING_TO_MIN = 7 * 60;

const CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (obj: unknown, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Giờ Việt Nam (UTC+7): 1 "đồng hồ VN" cho cả ngày lẫn phút để 2 giá trị luôn khớp nhau.
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
function vnClock() {
    const now = new Date(Date.now() + VN_OFFSET_MS);
    return { dateStr: now.toISOString().slice(0, 10), minutes: now.getUTCHours() * 60 + now.getUTCMinutes() };
}
const addDaysStr = (dateStr: string, n: number) =>
    new Date(Date.parse(dateStr + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86400000);
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

// Chỉ gửi tới máy chủ push của trình duyệt: endpoint do người dùng ghi vào DB, không để server gọi tới URL bất kỳ.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com))$/;
function isPushEndpoint(endpoint: string) {
    try {
        const u = new URL(endpoint);
        const ok = u.protocol === "https:" && u.port === "" && PUSH_HOSTS.test(u.hostname);
        if (!ok) console.warn("[push] bỏ qua endpoint lạ:", u.hostname);
        return ok;
    } catch { return false; }
}

type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };
type Outcome = { delivered: number; transient: boolean; errors: number[] };

// Gửi 1 payload tới mọi thiết bị của user; dọn subscription chết (404/410).
// TTL ngắn: thông báo "sắp tới giờ" mà tới trễ hàng giờ thì vô nghĩa -> để push service bỏ luôn thay vì giao muộn.
async function sendToSubs(supabase: any, subs: Sub[], payload: object, ttl: number): Promise<Outcome> {
    const body = JSON.stringify(payload);
    const results = await Promise.allSettled(subs.map((s) =>
        webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: ttl, urgency: "high" })
    ));
    const out: Outcome = { delivered: 0, transient: false, errors: [] };
    for (let i = 0; i < results.length; i++) {
        const r = results[i];
        if (r.status === "fulfilled") { out.delivered++; continue; }
        const code = (r.reason as { statusCode?: number })?.statusCode ?? 0;
        out.errors.push(code);
        if (code === 404 || code === 410) await supabase.from("push_subscriptions").delete().eq("id", subs[i].id);
        else { out.transient = true; console.error("[push] lỗi gửi:", code, (r.reason as Error)?.message); }
    }
    return out;
}

async function loadSubs(supabase: any, userIds: string[]): Promise<Map<string, Sub[]>> {
    const map = new Map<string, Sub[]>();
    if (!userIds.length) return map;
    const { data, error } = await supabase.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").in("user_id", userIds);
    if (error) throw new Error("push_subscriptions: " + error.message);
    for (const s of (data ?? []).filter((x: Sub) => isPushEndpoint(x.endpoint))) { const l = map.get(s.user_id) ?? []; l.push(s); map.set(s.user_id, l); }
    return map;
}

async function loadLeads(supabase: any, userIds: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (!userIds.length) return map;
    const { data } = await supabase.from("user_settings").select("user_id, notif_lead_min").in("user_id", userIds);
    for (const r of data ?? []) if (Number.isFinite(r.notif_lead_min) && r.notif_lead_min > 0) map.set(r.user_id, r.notif_lead_min);
    return map;
}

// ---------- 1 + 2: việc trong Kế Hoạch Ngày (báo trước + đúng giờ) ----------
async function planReminders(supabase: any, todayStr: string, nowMin: number) {
    const tomorrowStr = addDaysStr(todayStr, 1);
    // planner_plans() = việc thật + các ngày bung ra từ luật lặp (bảng plan_series, 1 dòng/chuỗi; view nằm ở schema planner)
    const { data: plans, error } = await supabase.rpc("planner_plans", { p_from: todayStr, p_to: tomorrowStr })
        .select("id, user_id, title, start_min, plan_date, push_notified, push_alarm_notified, series_id, notify_lead_min")
        .eq("is_done", false).in("plan_date", [todayStr, tomorrowStr])
        .or("push_notified.eq.false,push_alarm_notified.eq.false");
    if (error) throw new Error("daily_plans: " + error.message);
    if (!plans?.length) return { sent: 0 };

    const userIds = [...new Set<string>(plans.map((p: any) => p.user_id))];
    const [subsByUser, leads, { data: ex, error: exErr }] = await Promise.all([
        loadSubs(supabase, userIds), loadLeads(supabase, userIds),
        // Mốc nhắc thêm: đọc lỗi thì bỏ qua, không chặn mốc chính
        supabase.from("planner_extra_remind").select("user_id, ref_id, mins").in("user_id", userIds),
    ]);
    if (exErr) console.error("[planner-push-cron] extra_remind:", exErr.message);
    const extras = new Map<string, number[]>((ex ?? []).map((r: any) => [`${r.user_id}|${r.ref_id}`, r.mins]));

    const minsUntil = (p: any) => (p.plan_date === todayStr ? p.start_min : p.start_min + 1440) - nowMin;
    // Mỗi mốc thêm chỉ gửi trong 5 phút kể từ lúc đến hạn (tạo việc muộn thì không dội bù)
    const dueExtra = (p: any): number | undefined => {
        const left = minsUntil(p);
        return left > 0 ? extras.get(`${p.user_id}|${p.series_id ?? p.id}`)?.find((x) => left <= x && left > x - 5) : undefined;
    };

    // Việc thuộc chuỗi lặp không có dòng riêng để gắn cờ "đã báo" -> ghi mốc vào push_log (key theo ngày + id cố định của ngày đó)
    const lkey = (p: any) => `pl_${p.plan_date}_${p.id}`;
    const akey = (p: any) => `pa_${p.plan_date}_${p.id}`;
    const ekey = (p: any, m: number) => `pm${m}_${p.plan_date}_${p.id}_${p.start_min}`;
    const logged = new Set<string>();
    const keys = plans.flatMap((p: any) => {
        const m = dueExtra(p);
        return [...(p.series_id ? [lkey(p), akey(p)] : []), ...(m === undefined ? [] : [ekey(p, m)])];
    });
    if (keys.length) {
        const { data: lg } = await supabase.from("push_log").select("user_id, key").in("key", keys);
        for (const r of lg ?? []) logged.add(`${r.user_id}|${r.key}`);
    }
    const leadSent = (p: any) => p.series_id ? logged.has(`${p.user_id}|${lkey(p)}`) : p.push_notified;
    const alarmSent = (p: any) => p.series_id ? logged.has(`${p.user_id}|${akey(p)}`) : p.push_alarm_notified;

    const leadDone: any[] = [];
    const alarmDone: any[] = [];
    const extraLog: { user_id: string; key: string }[] = [];
    let sent = 0;

    for (const p of plans) {
        const minsLeft = minsUntil(p);
        const lead = p.notify_lead_min ?? leads.get(p.user_id) ?? DEFAULT_LEAD_MIN; // việc đặt riêng > cài đặt chung
        const subs = subsByUser.get(p.user_id) ?? [];
        const title = p.title || "Việc chưa đặt tên";

        // MỖI VIỆC CHỈ 1 THÔNG BÁO TẠI MỖI THỜI ĐIỂM (giống Google Calendar). Cả "nhắc trước" và "đúng giờ" dùng chung tag evt_<ngày>_<id>
        // (cùng tag với client) nên cái sau thay thế cái trước. Cả hai mốc cùng đến hạn (cron trễ nhịp) thì chỉ gửi mốc mới nhất.
        const tag = `evt_${p.plan_date}_${p.id}`;
        const payload = (t: string, body: string) => ({ title: t, body, tag, snooze: { id: p.id, date: p.plan_date } });
        const upcoming = () => payload(title, `Còn ${minsLeft} phút nữa — bắt đầu lúc ${hm(p.start_min)}`);
        if (minsLeft <= 0) {
            // Đã tới / qua giờ: mốc "nhắc trước" không còn nghĩa -> chỉ đánh dấu, không gửi bù.
            if (!leadSent(p)) leadDone.push(p);
            // Chuông đúng giờ: cho phép trễ tối đa 5 phút.
            if (!alarmSent(p)) {
                if (minsLeft < -5 || !subs.length) alarmDone.push(p);
                else {
                    const o = await sendToSubs(supabase, subs, payload("⏰ Đến giờ: " + title, `Bắt đầu lúc ${hm(p.start_min)}`), 600);
                    sent += o.delivered;
                    if (o.delivered > 0 || !o.transient) alarmDone.push(p);
                }
            }
        } else {
            // Mốc chính và mốc thêm cùng đến hạn thì chỉ gửi 1 thông báo
            const m = dueExtra(p);
            const extraDue = m !== undefined && !logged.has(`${p.user_id}|${ekey(p, m)}`);
            const leadDue = !leadSent(p) && minsLeft <= lead;
            if (!leadDue && !extraDue) continue;
            const o = subs.length ? await sendToSubs(supabase, subs, upcoming(), 600) : null;
            sent += o?.delivered ?? 0;
            if (o && o.delivered === 0 && o.transient) continue; // phút sau thử lại
            if (leadDue) leadDone.push(p);
            if (extraDue) extraLog.push({ user_id: p.user_id, key: ekey(p, m!) });
        }
    }
    // Việc thường: gắn cờ trên dòng; việc lặp: ghi push_log (chống báo lặp, được dọn sau 30 ngày)
    const flagIds = (rows: any[]) => rows.filter((p) => !p.series_id).map((p) => p.id);
    if (flagIds(leadDone).length) await supabase.from("daily_plans").update({ push_notified: true }).in("id", flagIds(leadDone));
    if (flagIds(alarmDone).length) await supabase.from("daily_plans").update({ push_alarm_notified: true }).in("id", flagIds(alarmDone));
    const logRows = [
        ...extraLog,
        ...leadDone.filter((p) => p.series_id).map((p) => ({ user_id: p.user_id, key: lkey(p) })),
        ...alarmDone.filter((p) => p.series_id).map((p) => ({ user_id: p.user_id, key: akey(p) })),
    ];
    if (logRows.length) await supabase.from("push_log").upsert(logRows, { onConflict: "user_id,key", ignoreDuplicates: true });
    return { sent };
}

// ---------- Nhắc lại việc đã bấm "hoãn" ----------
async function snoozeReminders(supabase: any) {
    const { data: rows, error } = await supabase.from("planner_snooze").select("user_id, plan_id, plan_date, remind_at")
        .lte("remind_at", new Date().toISOString());
    if (error) throw new Error("planner_snooze: " + error.message);
    if (!rows?.length) return { sent: 0 };

    const dates = rows.map((r: any) => r.plan_date).sort();
    const { data: plans, error: planErr } = await supabase.rpc("planner_plans", { p_from: dates[0], p_to: dates[dates.length - 1] })
        .select("id, user_id, title, start_min, plan_date").eq("is_done", false).in("id", rows.map((r: any) => r.plan_id));
    if (planErr) throw new Error("planner_plans(hoãn): " + planErr.message);
    const subsByUser = await loadSubs(supabase, [...new Set<string>(rows.map((r: any) => r.user_id))]);

    let sent = 0;
    for (const r of rows) {
        const p = (plans ?? []).find((x: any) => x.id === r.plan_id && x.user_id === r.user_id && x.plan_date === r.plan_date);
        const subs = subsByUser.get(r.user_id) ?? [];
        if (p && subs.length) { // việc đã xong / xoá / dời ngày thì bỏ qua
            const o = await sendToSubs(supabase, subs, {
                title: "🔁 Nhắc lại: " + (p.title || "Việc chưa đặt tên"), body: `Bắt đầu lúc ${hm(p.start_min)}`,
                tag: `evt_${p.plan_date}_${p.id}`, snooze: { id: p.id, date: p.plan_date },
            }, 600);
            sent += o.delivered;
            if (o.delivered === 0 && o.transient) continue; // phút sau thử lại
        }
        // so cả remind_at để không xoá nhầm lần hoãn mới vừa đặt
        await supabase.from("planner_snooze").delete().eq("user_id", r.user_id).eq("plan_id", r.plan_id)
            .eq("plan_date", r.plan_date).eq("remind_at", r.remind_at);
    }
    return { sent };
}

// ---------- Hết giờ 1 việc -> hỏi "xong chưa?" (1 lần cho mỗi giờ kết thúc; kéo thêm giờ thì hỏi lại) ----------
async function endChecks(supabase: any, todayStr: string, nowMin: number) {
    const yesterday = addDaysStr(todayStr, -1); // việc kết thúc sát nửa đêm
    const { data, error } = await supabase.rpc("planner_plans", { p_from: yesterday, p_to: todayStr })
        .select("id, user_id, title, start_min, end_min, plan_date")
        .eq("is_done", false).in("plan_date", [yesterday, todayStr]);
    if (error) throw new Error("planner_plans(hết giờ): " + error.message);
    const due = (data ?? []).filter((p: any) => {
        const since = nowMin - p.end_min + (p.plan_date === todayStr ? 0 : 1440);
        return since >= 0 && since <= 5;
    });
    if (!due.length) return { sent: 0 };

    const subsByUser = await loadSubs(supabase, [...new Set<string>(due.map((p: any) => p.user_id))]);
    let sent = 0;
    for (const p of due) {
        const subs = subsByUser.get(p.user_id) ?? [];
        if (!subs.length) continue;
        const key = `pe_${p.plan_date}_${p.id}_${p.end_min}`;
        const { data: fresh } = await supabase.from("push_log")
            .upsert({ user_id: p.user_id, key }, { onConflict: "user_id,key", ignoreDuplicates: true }).select("key");
        if (!fresh?.length) continue;
        const o = await sendToSubs(supabase, subs, {
            title: `${p.title || "Việc chưa đặt tên"}: xong chưa?`,
            body: `${hm(p.start_min)} – ${hm(p.end_min)} đã hết giờ. Chạm để trả lời.`,
            tag: key, check: { id: p.id, date: p.plan_date },
        }, 1800);
        sent += o.delivered;
        if (o.delivered === 0 && o.transient) await supabase.from("push_log").delete().eq("user_id", p.user_id).eq("key", key);
    }
    return { sent };
}

// ---------- 3: báo HẠN (ghi chú/công việc + việc kế hoạch các ngày sau) ----------
type Pending = { userId: string; key: string; title: string; body: string };

async function deadlineReminders(supabase: any, todayStr: string) {
    const horizon = addDaysStr(todayStr, MAX_LEAD_DAYS);
    const [det] = await Promise.all([
        supabase.from("subject_details").select("id, user_id, type, content, priority, due_date")
            .eq("status", "upcoming").gte("due_date", todayStr).lte("due_date", horizon),
    ]);
    if (det.error) throw new Error("subject_details: " + det.error.message);

    const pending: Pending[] = [];
    for (const d of det.data ?? []) {
        const due = String(d.due_date).slice(0, 10);
        const days = dayDiff(due, todayStr);
        const info = prio(d.priority);
        if (days < 0 || days > info.leadDays) continue;
        const label = d.type === "task" ? "Công việc" : "Ghi chú";
        pending.push({
            userId: d.user_id,
            key: `detail_${due}_${d.id}_${days === 0 ? "due" : "lead"}`,
            title: `${label}: ${d.content || "(không có nội dung)"}`,
            body: days === 0 ? `Hôm nay là hạn chót! (${info.label})` : `Còn ${days} ngày nữa tới hạn — ${info.label}`,
        });
    }
    if (!pending.length) return { sent: 0 };

    // Chống báo lặp: ghi mốc vào push_log TRƯỚC; chỉ dòng chèn MỚI (chưa từng gửi) mới được gửi.
    const { data: fresh, error: logErr } = await supabase.from("push_log")
        .upsert(pending.map((p) => ({ user_id: p.userId, key: p.key })), { onConflict: "user_id,key", ignoreDuplicates: true })
        .select("user_id, key");
    if (logErr) throw new Error("push_log: " + logErr.message);
    const freshSet = new Set((fresh ?? []).map((r: any) => `${r.user_id}|${r.key}`));
    const toSend = pending.filter((p) => freshSet.has(`${p.userId}|${p.key}`));
    if (!toSend.length) return { sent: 0 };

    const subsByUser = await loadSubs(supabase, [...new Set(toSend.map((p) => p.userId))]);
    let sent = 0;
    for (const p of toSend) {
        const subs = subsByUser.get(p.userId) ?? [];
        if (!subs.length) continue; // chưa đăng ký thiết bị: giữ mốc đã ghi (không báo dồn khi họ bật sau)
        const o = await sendToSubs(supabase, subs, { title: p.title, body: p.body, tag: p.key }, 6 * 3600);
        sent += o.delivered;
        // Lỗi tạm thời trên mọi thiết bị -> xoá mốc để lần chạy sau (5 phút nữa) thử lại
        if (o.delivered === 0 && o.transient) await supabase.from("push_log").delete().eq("user_id", p.userId).eq("key", p.key);
    }
    return { sent };
}

// ---------- 4: tóm tắt buổi sáng (mỗi người 1 lần/ngày) ----------
async function morningSummary(supabase: any, todayStr: string) {
    const { data: devices, error } = await supabase.from("push_subscriptions").select("user_id");
    if (error) throw new Error("push_subscriptions: " + error.message);
    const key = `am_${todayStr}`;
    const { data: done, error: doneErr } = await supabase.from("push_log").select("user_id").eq("key", key);
    if (doneErr) throw new Error("push_log: " + doneErr.message);
    const sentTo = new Set((done ?? []).map((r: any) => r.user_id));
    const userIds = [...new Set<string>((devices ?? []).map((r: any) => r.user_id))].filter((id) => !sentTo.has(id));
    if (!userIds.length) return { sent: 0 };

    const results = await Promise.all([
        supabase.from("user_settings").select("user_id, semester_start_date").in("user_id", userIds),
        supabase.from("subjects").select("user_id, name, day, time_slot, weeks, room, exact_time").in("user_id", userIds),
        supabase.from("class_absences").select("user_id, subject_key, class_date, start_period, kind").eq("class_date", todayStr).in("user_id", userIds),
        supabase.from("exams").select("user_id, subject_name, exam_date, exam_time, room").in("user_id", userIds),
        supabase.rpc("planner_plans", { p_from: todayStr, p_to: todayStr }).select("user_id, title, start_min")
            .eq("plan_date", todayStr).eq("is_done", false).in("user_id", userIds),
    ]);
    // Thiếu 1 nguồn thì không gửi (tránh tóm tắt sai), lần sau thử lại
    const failed = results.find((r: any) => r.error);
    if (failed) throw new Error("morning: " + failed.error.message);
    const [settings, subjects, marks, exams, plans] = results.map((r: any) => r.data ?? []);

    const subsByUser = await loadSubs(supabase, userIds);
    let sent = 0;
    for (const userId of userIds) {
        const mine = (rows: any[]) => rows.filter((r) => r.user_id === userId);
        const message = buildMorning(todayStr, {
            semesterStart: mine(settings)[0]?.semester_start_date,
            subjects: mine(subjects), marks: mine(marks), exams: mine(exams), plans: mine(plans),
        });
        const subs = subsByUser.get(userId) ?? [];
        if (!message || !subs.length) continue;
        const { data: fresh } = await supabase.from("push_log")
            .upsert([{ user_id: userId, key }], { onConflict: "user_id,key", ignoreDuplicates: true }).select("key");
        if (!fresh?.length) continue;
        const o = await sendToSubs(supabase, subs, { ...message, tag: key }, 3 * 3600);
        sent += o.delivered;
        if (o.delivered === 0 && o.transient) await supabase.from("push_log").delete().eq("user_id", userId).eq("key", key);
    }
    return { sent };
}

// ---------- Gửi thử cho chính người gọi ----------
async function handleTest(supabase: any, req: Request) {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: u, error } = await supabase.auth.getUser(jwt);
    if (error || !u?.user) return json({ ok: false, reason: "not_signed_in" }, 401);
    const subsByUser = await loadSubs(supabase, [u.user.id]);
    const subs = subsByUser.get(u.user.id) ?? [];
    if (!subs.length) return json({ ok: false, reason: "no_subscription", subscriptions: 0 });
    const o = await sendToSubs(supabase, subs, {
        title: "Thông báo thử ✅", body: "Server gửi được push tới máy bạn — không cần mở app vẫn nhận được.", tag: "sgu-test",
    }, 300);
    return json({ ok: o.delivered > 0, subscriptions: subs.length, delivered: o.delivered, errors: o.errors });
}

Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    let body: any = {};
    try { body = await req.json(); } catch { /* cron gọi body rỗng */ }

    try {
        if (body?.test) return await handleTest(supabase, req);
        if (CRON_SECRET && req.headers.get("x-cron-secret") !== CRON_SECRET) return json({ error: "unauthorized" }, 401);

        const { dateStr: todayStr, minutes: nowMin } = vnClock();
        const out: Record<string, unknown> = {};
        out.plans = await planReminders(supabase, todayStr, nowMin);
        // lỗi phần hoãn (vd chưa chạy migration) không được chặn các thông báo khác
        out.snoozes = await snoozeReminders(supabase).catch((e) => { console.error("[planner-push-cron]", e); return { error: "failed" }; });
        out.ends = await endChecks(supabase, todayStr, nowMin);
        if (nowMin >= MORNING_FROM_MIN && nowMin < MORNING_TO_MIN && nowMin % 5 === 0) {
            out.morning = await morningSummary(supabase, todayStr).catch((e) => { console.error("[planner-push-cron]", e); return { error: "failed" }; });
        }
        // Khung giờ ban ngày + mỗi 5 phút
        if (nowMin >= DEADLINE_FROM_MIN && nowMin < DEADLINE_TO_MIN && nowMin % 5 === 0) {
            out.deadlines = await deadlineReminders(supabase, todayStr);
        }
        // Dọn nhật ký cũ (>30 ngày) mỗi đêm lúc 03:00
        if (nowMin === 3 * 60) {
            await supabase.from("push_log").delete().lt("sent_at", new Date(Date.now() - 30 * 86400000).toISOString());
        }
        return json(out);
    } catch (e) {
        console.error("[planner-push-cron]", e);
        return json({ error: "internal_error" }, 500); // chi tiết chỉ nằm trong log
    }
});
