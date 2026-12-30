// Khai báo kiểu cho các biến/hàm toàn cục dùng qua nhiều file (chỉ dùng khi kiểm tra kiểu).
interface Window {
    plannerFitEditor: () => void;
    syncCaptureButton: () => void;
    measureImageStats?: (url: string, portion?: number) => Promise<{ r: number; g: number; b: number; luminance?: number } | null>;
}

// Thư viện nạp bằng thẻ <script>
declare var supabase: any;
declare var XLSX: any;

// Hàm gán vào window
declare var showAlert: (msg: string, title?: string) => any;
declare var showConfirm: (msg: string, title?: string) => Promise<any>;
declare var showCustomDialog: (msg: string, isConfirm?: boolean, title?: string) => Promise<any>;
declare var navigateWithFade: (...args: any[]) => any;
declare var hideGlobalLoader: (...args: any[]) => any;
declare var syncCustomBackground: (...args: any[]) => any;
declare var hasCustomBackground: (...args: any[]) => any;
declare var isCustomBackgroundLight: (...args: any[]) => any;
declare var attachBgFileInput: (...args: any[]) => any;
declare var _customBgReadyPromise: Promise<any> | undefined;
declare var switchWidget: (...args: any[]) => any;
declare var switchTab: (...args: any[]) => any;
declare var switchAuthTab: (...args: any[]) => any;
declare var goToTab: (...args: any[]) => any;
declare var goToProfileFromTkb: (...args: any[]) => any;
declare var toggleProfileDropdown: (...args: any[]) => any;
declare var handleAuth: (...args: any[]) => any;
declare var logout: (...args: any[]) => any;
declare var onUserSessionStart: Array<() => void> | undefined;
declare var openModalById: (...args: any[]) => any;
declare var selectCustomWeek: (...args: any[]) => any;
declare var loadExams: (...args: any[]) => any;
declare var renderExamsFromCache: (...args: any[]) => any;

// Phiên đăng nhập Supabase (chỉ các trường app dùng)
type AuthSession = { user: { id: string; email?: string; user_metadata: Record<string, any> } } | null;

// Một dòng bảng `subjects`
interface Subject {
    id: number | string;
    user_id?: string;
    name: string;
    day: number;
    time_slot?: string | null;
    exact_time?: string | null;
    room?: string | null;
    course_code?: string | null;
    group_id?: string | null;
    lecturer?: string | null;
    weeks?: string | null;
}
// Một dòng bảng `exams`
interface Exam {
    id: number | string;
    user_id?: string;
    subject_name: string;
    course_code?: string | null;
    exam_date?: string | null;
    exam_time?: string | null;
    room?: string | null;
}
// Một dòng bảng `subject_details` (bài tập, ghi chú, thông báo)
interface Task {
    id: number | string;
    subject_id: number | string;
    user_id?: string;
    type: 'task' | 'note' | 'notification';
    content: string;
    status: string;
    priority?: string | null;
    due_date?: string | null;
}

// Một khối việc có giờ trong Kế Hoạch Ngày (dòng `daily_plans` đã chuẩn hoá cho giao diện)
interface PlannerBlock {
    id: number | string;
    title: string;
    start_min: number;
    end_min: number;
    color: string;
    priority?: string;
    notify_lead_min?: number | null;
    is_done?: boolean;
    series_id?: string | null;
}

// Dữ liệu dùng chung
declare var allTasks: Task[];
declare var allNotes: Task[];
declare var maxSemesterWeek: number;

// Gán vào window ở các file còn lại
declare var _addDetailBusy: any;
declare var _cancelCapturePreview: (...args: any[]) => any;
declare var _confirmCaptureDownload: (...args: any[]) => any;
declare var _examsCache: any;
declare var _lastWeekSelectorSig: any;
declare var _sbClient: any;
declare var addDetail: (...args: any[]) => any;
declare var applyBgFromUrlInput: (...args: any[]) => any;
declare var applyCustomAccentColor: (...args: any[]) => any;
declare var applyCustomBG: (...args: any[]) => any;
declare var applyPresetAccentColor: (...args: any[]) => any;
declare var applyPresetColor: (...args: any[]) => any;
declare var applySubjectColor: (...args: any[]) => any;
declare var captureFullTimetable: (...args: any[]) => any;
declare var changePlannerWeek: (...args: any[]) => any;
declare var changeWeek: (...args: any[]) => any;
declare var clearAllActiveItems: (...args: any[]) => any;
declare var clearCustomBackground: (...args: any[]) => any;
declare var deleteDetail: (...args: any[]) => any;
declare var emptyTrashBin: (...args: any[]) => any;
declare var goBackFromProfile: (...args: any[]) => any;
declare var goToPlannerNow: (...args: any[]) => any;
declare var goToPlannerThisWeek: (...args: any[]) => any;
declare var handleEnter: (...args: any[]) => any;
declare var hardDeleteDetail: (...args: any[]) => any;
declare var logoutFromProfile: (...args: any[]) => any;
declare var markTaskDone: (...args: any[]) => any;
declare var navigateFromProfile: (...args: any[]) => any;
declare var openPlannerQuickAdd: (...args: any[]) => any;
declare var randomizeAccentColor: (...args: any[]) => any;
declare var removeAvatar: (...args: any[]) => any;
declare var resetAccentColor: (...args: any[]) => any;
declare var resetCustomBG: (...args: any[]) => any;
declare var resetPersonalization: (...args: any[]) => any;
declare var resetSubjectColors: (...args: any[]) => any;
declare var restoreAllTrashItems: (...args: any[]) => any;
declare var restoreDetail: (...args: any[]) => any;
declare var savePlannerNotifLead: (...args: any[]) => any;
declare var saveProfile: (...args: any[]) => any;
declare var selectNotifLeadOption: (...args: any[]) => any;
declare var sendTestPush: (...args: any[]) => any;
declare var setCustomBackground: (...args: any[]) => any;
declare var setPlannerViewMode: (...args: any[]) => any;
declare var toggleNotifLeadDropdown: (...args: any[]) => any;
declare var toggleTrash: (...args: any[]) => any;
declare var toggleWeekDropdown: (...args: any[]) => any;
declare var unmarkTask: (...args: any[]) => any;
declare var html2canvas: any;

// API riêng của Safari/iOS
interface Window { webkitAudioContext?: typeof AudioContext; }
interface Navigator { standalone?: boolean; }
interface CSSStyleDeclaration { webkitBackdropFilter: string; }
declare function syncCaptureButton(): void;

// Trang chủ: khoảng giờ (phút từ 0h), buổi học trong ngày, khối đã gộp các buổi cùng môn
interface MinRange { startMin: number; endMin: number; }
interface DaySession { sub: Subject; range: MinRange; }
interface BlockDraft extends MinRange { key?: string; subs: Subject[]; }
interface HeroBlock extends MinRange { subs: Subject[]; sub: Subject; name: string; hoursText: string; room: string; lecturer: string; breaks: MinRange[]; }
interface BreakChip extends MinRange { label: string; icon: string; }
// Đủ để xếp cột; và việc được yêu cầu nhắc lại (từ thông báo)
type LayoutItem = Pick<PlannerBlock, 'id' | 'start_min' | 'end_min'>;
interface SnoozeRequest { id: number | string; date: string; min?: number; }
interface WeekSlideOptions { axis?: 'x' | 'y'; dist?: number; stagger?: number; maxSteps?: number; duration?: number; scale?: number; step?: ((el: Element & HTMLElement, i: number) => number) | null; }
