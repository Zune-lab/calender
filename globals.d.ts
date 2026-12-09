// Khai báo kiểu cho các biến/hàm toàn cục dùng qua nhiều file (chỉ dùng khi kiểm tra kiểu).
interface Window {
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

// Dữ liệu dùng chung
declare var allTasks: any[];
declare var allNotes: any[];
declare var maxSemesterWeek: number;
