// Điểm vào duy nhất của core/. esbuild gói thành core/core.js (IIFE, script thường).
// Các trang chưa phải module nên export được gắn lên window (cầu nối tạm thời).
import * as config from './supabase-config';
import * as shared from './shared';
import * as theme from './theme';
import './bg-sync';

Object.assign(window, config, shared, theme);
