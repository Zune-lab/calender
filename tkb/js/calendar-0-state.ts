// @ts-check
import { defaultSemesterStartDate } from '../../core/shared';
// ===== calendar-0-state.ts ===== trạng thái mà nhiều file tkb/ cùng gán lại.
// Gom vào 1 object vì sau khi chuyển ES module sẽ không gán lại được biến import.
export const tkbState = {
    currentSubjectId: null as any,
    allLoadedSubjects: [] as any[],
    semesterStartDate: defaultSemesterStartDate(), // local midnight (shared.ts)
    _stickyBarResizeObserver: null as any,         // huỷ bản cũ mỗi lần render lại bảng TKB (tránh rò rỉ)

    // Kế hoạch ngày
    plannerWeekStart: null as unknown as Date,     // gán ở calendar-4 (cần plannerGetMonday)
    plannerBlocksByDate: {} as Record<string, PlannerBlock[]>, // { 'YYYY-MM-DD': [ {id,title,start_min,end_min,color} ] }
    plannerAllDayByDate: {} as any,                // { 'YYYY-MM-DD': [ {id, content, type, due_date, priority} ] }
    plannerDrag: null as any,
    plannerEditingDraft: null as any,              // { id, dateStr, title, start_min, end_min, color }
    plannerNowTimer: null as any,
    plannerNowVisBound: false,                     // chỉ gắn listener visibilitychange 1 lần
    plannerBuilt: false,
    plannerNeedScrollNow: false,                   // tự cuộn lưới tới giờ hiện tại
    _plannerRenderedKey: '',                       // tuần (thứ 2) đang được vẽ trên lưới
    _plannerNavDir: 0,                             // +1 tuần sau / -1 tuần trước
    _plannerPendingDir: 0,                         // hướng trượt chờ áp dụng khi dữ liệu tuần mới tải xong
};
