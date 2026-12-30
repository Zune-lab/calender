// @ts-check
// Điểm vào của trang chủ. esbuild gói file này kèm core/ thành home/main.js (IIFE).
import '../core'; // phải đứng đầu: chạy phần khởi tạo của core/ trước code trang
import '../core/i18n';
import './index';
import './index-shell';
import './index-hero';
import './index-boot';
