// Khai báo kiểu cho các hàm toàn cục được định nghĩa ngoài shared.js (chỉ dùng khi kiểm tra kiểu).
interface Window {
    measureImageStats?: (url: string, portion?: number) => Promise<{ r: number; g: number; b: number } | null>;
}
