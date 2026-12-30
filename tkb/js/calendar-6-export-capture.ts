// @ts-check
import { plannerViewMode } from './calendar-5b-planner-overview';
import { loadScriptOnce } from '../../core/shared';
import { HTML2CANVAS_CDN_URL } from './calendar-1-core';
// ===== calendar-6-export-capture.ts =====
// Phần 6/6 của calendar.js (tách file riêng vì các file 1-5 đã gần/chạm mốc < 1000 dòng quy
// ước của dự án). Nội dung: tính năng "Chụp TKB" - bấm 1 nút là tự động THU NHỎ toàn bộ bảng
// thời khóa biểu (kể cả trên mobile, nơi các cột phải cuộn ngang mới xem hết) để lộ ra TRỌN VẸN
// mọi cột/tiết trong đúng 1 khung hình, rồi chụp lại khung đó thành file ảnh PNG tải về.
//
// FIX BUG "KHÔNG THẤY HẾT 10 TIẾT + RẤT XẤU" (bản đầu tiên): bản đó chỉnh trực tiếp
// #timetable-wrapper NGAY TRÊN TRANG THẬT (gỡ overflow, tăng height...) rồi chụp tại chỗ. Nhưng
// #timetable-wrapper nằm lồng trong 2 lớp cha đều tự giới hạn cứng chiều cao + overflow:hidden:
//   - .tab-pane.active { height: 100%; overflow: hidden; }
//   - .main-glass-dashboard { height: calc(100vh - 80px); overflow: hidden; }
// (xem rule ".tab-pane.active" ở đầu calendar-1-base.css và mục 16 trong
// calendar-3-desktop-layout.css)
// -> dù wrapper có tự giãn cao/rộng ra bao nhiêu, 2 khối cha này vẫn CẮT PHẦN DƯ THỪA ở trên lẫn
// dưới như cũ, nên ảnh chụp vẫn thiếu Tiết 1 và Tiết 10 (đúng ảnh lỗi thực tế). Đồng thời việc
// tắt hẳn backdrop-filter (kính mờ) rồi thay bằng 1 màu nền ĐẶC PHẲNG khiến các thẻ môn học (vốn
// chỉ có nền gradient trắng mờ 5-25%, chiều sâu thật nằm ở lớp blur xuyên ảnh nền phía sau) mất
// hết chiều sâu, nhìn bẹt/xám xịt - đúng ý "rất xấu".
//
// Cách xử lý MỚI - KHÔNG động gì vào trang thật, chụp trên 1 BẢN SAO tách rời hoàn toàn khỏi 2
// lớp cha bị giới hạn ở trên:
//   1. cloneNode(true) #timetable-wrapper, nhét bản sao vào 1 div "position: fixed" giấu bằng
//      "opacity: 0" (KHÔNG đẩy ra toạ độ âm khổng lồ kiểu "left: -99999px" - xem lý do ở đúng chỗ
//      set stage.style.cssText bên dưới, đó từng là nguyên nhân crash máy trên mobile) rồi gắn
//      THẲNG vào <body> - tức ở NGOÀI mọi khung cha có overflow:hidden/height cố định của trang
//      thật, nên không còn gì bị cắt nữa dù bảng cao/rộng bao nhiêu.
//   (CẬP NHẬT: bước thu nhỏ bằng transform: scale() ở mục 2 dưới đây đã BỎ vì làm ảnh mờ - giờ bản sao
//   được giãn ra đúng bề rộng tự nhiên của bảng rồi chụp với scale x2, xem chú thích trong hàm.)
//   2. Trên bản sao: gỡ hẳn overflow/height, đo kích thước THẬT (chưa cắt) của bảng, rồi tính hệ
//      số scale = bề ngang khung đang hiển thị / bề ngang thật của bảng (luôn <= 1) và áp
//      transform: scale() - đúng kiểu "Fit to width" khi in trang web - để mọi cột/tiết đều lọt
//      gọn vào 1 khung hình, chiều cao để tự nhiên theo đúng scale đó (không giới hạn theo màn
//      hình như lúc xem trực tiếp).
//   3. Bỏ hẳn .sticky-glass-bar (thanh trang trí position:sticky đồng bộ theo cuộn trang thật -
//      tách khỏi trang thì không còn gì để "sticky" theo, dễ lệch vị trí) khỏi bản sao - không
//      ảnh hưởng gì tới nội dung TKB thật.
//   4. html2canvas(-pro) không vẽ được backdrop-filter -> theo yêu cầu, BỎ HẲN hiệu ứng kính mờ
//      khi chụp thay vì cố mô phỏng lại: đổi nền bản sao qua gradient tối/sáng đặc, và đổi hẳn
//      từng thẻ môn học (.subject-card-td) từ nền trắng mờ 5-25% + backdrop-filter sang MÀU ĐẶC
//      (solid) dùng đúng 2 màu riêng của môn đó (--c1/--c2, vốn trước chỉ dùng cho thanh màu bên
//      trái) - vừa đẹp/rõ ràng hơn hẳn bản "bẹt xám" trước, vừa né hẳn mọi rủi ro render sai liên
//      quan tới backdrop-filter/độ trong suốt (gốc rễ vài bug từng gặp). Quét thêm 1 lượt toàn bộ
//      phần tử còn lại trong bản sao để tắt nốt backdrop-filter ở bất kỳ chỗ nào khác lỡ còn sót.
//   5. Chụp bản sao (không phải trang thật) bằng html2canvas, xuất PNG. THEO YÊU CẦU: không tự
//      tải file ngay - mở modal #capture-preview-overlay cho xem ảnh trước, bấm "Tải ảnh về"
//      (_confirmCaptureDownload) mới thật sự tạo file tải xuống, bấm "Huỷ" (_cancelCapturePreview,
//      cũng kích hoạt khi bấm ra ngoài vùng ảnh) thì huỷ luôn, không lưu gì cả. Xong bước chụp thì
//      xoá hẳn bản sao khỏi DOM ngay - trang thật không hề bị đụng vào nên không có màn hình
//      "giật/xấu" nào lộ ra trước mắt người dùng trong lúc chụp.

let _isCapturingTimetable = false; // guard chống bấm dồn dập / double-click trong lúc đang chụp

function _waitTwoFrames() {
    return new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
}

// FIX BUG "ẢNH CHỤP TRÊN ĐIỆN THOẠI MẤT HẾT CSS (chữ serif, ô trống trong suốt, không bo góc, cột
// lệch)": html2canvas dựng bản nhân bản của trang trong 1 <iframe> mới, rồi các thẻ
// <link rel="stylesheet"> được "nhận nuôi" vào iframe đó và PHẢI TẢI LẠI từ mạng/cache. html2canvas
// chỉ chờ font (document.fonts.ready) chứ KHÔNG chờ stylesheet -> nếu CSS chưa kịp về lúc nó bắt đầu
// vẽ thì ảnh ra đúng như trang chưa có CSS (chỉ còn các style inline do code chụp gán, như nền
// gradient thẻ môn). Máy tính có cache + mạng nhanh nên CSS luôn về kịp, không lộ lỗi; điện thoại
// (Safari/mạng chậm) thì bị thường xuyên. Cách sửa: chép sẵn toàn bộ luật CSS đang chạy ở trang
// thật thành 1 thẻ <style> nội tuyến trong bản nhân bản (xem onclone ở bên dưới) -> không còn phụ
// thuộc việc tải lại file CSS.
function _collectPageCss() {
    const imports: any[] = [];
    let css = '';
    for (const sheet of Array.from(document.styleSheets)) {
        if (sheet.disabled) continue;
        let rules;
        try {
            rules = sheet.cssRules; // stylesheet khác origin (vd font-awesome CDN) sẽ ném SecurityError
        } catch (e) {
            continue; // bỏ qua - thẻ <link> gốc của nó vẫn nằm trong bản nhân bản, được chờ tải riêng
        }
        if (!rules) continue;
        let body = '';
        for (const rule of Array.from(rules)) {
            if ((rule as any).type === CSSRule.IMPORT_RULE) {
                // @import (vd Google Fonts Inter) chỉ hợp lệ khi nằm ĐẦU thẻ <style> -> gom lên đầu.
                if ((rule as CSSImportRule).href) imports.push((rule as CSSImportRule).href);
                continue;
            }
            body += (rule as any).cssText + '\n';
        }
        const media = sheet.media && sheet.media.mediaText;
        css += media && media !== 'all' ? `@media ${media} {\n${body}}\n` : body;
    }
    return imports.map((href) => `@import url("${href}");`).join('\n') + '\n' + css;
}

function _withTimeout(promise: any, ms: number) {
    return Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);
}

// Nút chụp dùng chung cho 3 tab: đang đứng ở tab nào thì chụp đúng tab đó.
const CAPTURE_TABS = {
    timetable: { label: 'Capture timetable', file: 'Timetable', needs: 'table', empty: 'There is no timetable data to capture yet.' },
    exams: { label: 'Capture exams', file: 'Exams', needs: '.exam-card', empty: 'There is no exam schedule to capture yet.' },
    planner: { label: 'Capture planner', file: 'Planner', needs: null, empty: '' },
};

function _activeCaptureTab() {
    const pane = document.querySelector('.tab-pane.active');
    const id = pane ? pane.id.replace('tab-', '') : '';
    return CAPTURE_TABS[id as keyof typeof CAPTURE_TABS] ? id : null;
}

// Gọi mỗi lần đổi tab (applyTabState): đổi tên nút, ẩn nút ở tab không chụp được.
window.syncCaptureButton = function () {
    const btn = document.getElementById('capture-timetable-btn');
    const text = document.getElementById('capture-timetable-text');
    const tab = _activeCaptureTab();
    if (!btn) return;
    btn.style.display = tab ? '' : 'none';
    if (!tab) return;
    btn.title = `${CAPTURE_TABS[tab as keyof typeof CAPTURE_TABS].label} as an image`;
    if (text && !_isCapturingTimetable) text.textContent = CAPTURE_TABS[tab as keyof typeof CAPTURE_TABS].label;
};

// html2canvas vẽ sai chữ cắt "…" và nền pha color-mix trong suốt -> trên bản sao cho chữ xuống
// dòng, khối việc/nhãn dùng nền đặc đúng màu của việc.
function _solidifyPlannerClone(clone: HTMLElement) {
    const style = (selector: string, styles: any) => clone.querySelectorAll<HTMLElement>(selector)
        .forEach((el: HTMLElement) => Object.assign((el as HTMLElement).style, styles));
    const wrap = { whiteSpace: 'normal', overflow: 'visible', textOverflow: 'clip', overflowWrap: 'anywhere' };
    style('.planner-block', { background: 'var(--block-color)', boxShadow: 'none' });
    style('.planner-block-body', { justifyContent: 'flex-start', paddingLeft: '6px', paddingRight: '6px' });
    style('.planner-block-time', { color: '#fff' });
    style('.planner-block-title', { ...wrap, color: '#fff' });
    style('.planner-block-check:not(.checked)', { display: 'none' });
    style('.pov-chip', { background: 'var(--c)', boxShadow: 'none', color: '#fff' });
    style('.pov-chip .pov-ico', { color: '#fff' });
    style('.pov-chip-text', wrap);
}

window.captureFullTimetable = async function () {
    if (_isCapturingTimetable) return;

    const tab = _activeCaptureTab();
    if (!tab) return;
    const config = CAPTURE_TABS[tab as keyof typeof CAPTURE_TABS];
    const isOverview = tab === 'planner' && typeof plannerViewMode !== 'undefined' && plannerViewMode === 'overview';
    const sourceId = { timetable: 'timetable-wrapper', exams: 'exams-wrapper', planner: isOverview ? 'planner-overview' : 'planner-wrapper' }[tab];
    const wrapper = document.getElementById(sourceId!);
    const btn = document.getElementById('capture-timetable-btn');
    const btnText = document.getElementById('capture-timetable-text');

    if (!wrapper) return;

    if (config.needs && !wrapper.querySelector(config.needs)) {
        showAlert(config.empty, 'Nothing to capture');
        return;
    }

    // Đang đổi tuần: dữ liệu cũ đang bị ẩn/mờ, chụp lúc này sẽ ra lưới trống.
    if (tab === 'planner' && (wrapper.classList.contains('is-week-loading') || wrapper.querySelector('.is-week-loading'))) {
        showAlert('The planner is still loading. Please try again in a moment.', 'Not captured');
        return;
    }

    _isCapturingTimetable = true;
    if (btn) btn.classList.add('is-capturing');
    if (btnText) btnText.textContent = 'Capturing...';

    // BUG ĐÃ SỬA: trước đây try/catch/finally chỉ bọc từ đoạn đo/chụp trở đi - toàn bộ phần tạo
    // bản sao/chỉnh style phía trên nằm NGOÀI vùng bảo vệ. Lỡ có gì ném lỗi ở đó (dù hiếm) thì
    // "_isCapturingTimetable = true" và "is-capturing" phía trên sẽ kẹt mãi mãi, khoá chết nút
    // "Chụp TKB" cho tới khi tải lại trang. Chuyển "try" lên ngay đây để bọc TOÀN BỘ phần còn lại
    // của hàm - lỗi ở bất kỳ đâu cũng đều được "finally" dọn dẹp/khôi phục trạng thái nút đúng cách.
    let stage;
    const targetWidth = wrapper.clientWidth;
    const scrollWidth = wrapper.scrollWidth;
    try {
        // Nạp html2canvas-pro theo nhu cầu (lần đầu bấm "Chụp TKB") thay vì chặn trang lúc khởi động.
        try {
            await loadScriptOnce(HTML2CANVAS_CDN_URL, 'html2canvas');
        } catch (loadErr) {
            showAlert('Could not load the capture library (html2canvas). The network may be weak or the CDN blocked. Please try again.', 'Capture error');
            return; // finally bên dưới vẫn khôi phục nút
        }
        // Bề ngang khung đang hiển thị THẬT trên màn hình người dùng - dùng làm mốc "vừa khung" để
        // tính scale, vì bản sao khi tách ra ngoài màn hình sẽ không còn khung nào giới hạn nữa.
        const isLight = document.body.classList.contains('light-mode');

        // Vùng chứa tạm ngoài màn hình - gắn trực tiếp vào <body>, KHÔNG nằm trong
        // .tab-pane.active/.main-glass-dashboard (2 khối overflow:hidden + height cố định gây lỗi
        // cắt hình ở bản trước), nên không bị bất kỳ khung cha nào của trang thật giới hạn kích thước.
        stage = document.createElement('div');
        // FIX BUG "CHỤP TRÊN ĐIỆN THOẠI XONG LÀ MÁY TỰ RESTART": từng đẩy khối chứa bản sao ra
        // "left: -99999px" để giấu khỏi màn hình. Vấn đề là trên nhiều trình duyệt mobile,
        // "position: fixed" đặt ở toạ độ âm cực lớn như vậy VẪN khiến document.documentElement bị
        // tính là có scrollWidth cỡ ~100000px (dù mắt thường không thấy gì, không cuộn tới được).
        // html2canvas(-pro) mặc định KHÔNG được báo trước windowWidth/windowHeight sẽ tự lấy đúng
        // scrollWidth/scrollHeight đó để dựng 1 iframe ẩn render toàn trang -> cố cấp phát 1 canvas
        // nội bộ rộng cỡ 100000px, nhân thêm với scale (tối đa x2 cho nét) -> yêu cầu cấp phát bộ
        // nhớ khổng lồ, đủ để crash hẳn trình duyệt, thậm chí kéo sập luôn máy trên điện thoại yếu RAM
        // (khớp đúng hiện tượng "chụp/zoom xong tự restart máy" trên iPhone 11 Pro Max, Safari). Trên
        // máy tính bàn RAM dư dả nên không lộ ra khi tự test - ĐÃ THỬ ép thẳng windowWidth/windowHeight
        // cho html2canvas nhưng lại làm nó cắt mất phần bên phải nên bỏ hướng đó, chỉ còn cách dưới:
        // giấu bản sao bằng "opacity:0" ngay tại toạ độ (0,0) bình thường thay vì đẩy ra toạ độ âm
        // khổng lồ - không còn gì để làm phình scrollWidth của trang nữa.
        stage.style.cssText = 'position:fixed; left:0; top:0; opacity:0; z-index:-1; pointer-events:none;';

        const clone = (wrapper.cloneNode(true) as HTMLElement);
        // Gỡ id trên bản sao (và mọi phần tử con có id bên trong) để tránh trùng id với trang thật
        // trong lúc bản sao còn tồn tại trong DOM (getElementById luôn ưu tiên phần tử THẬT xuất hiện
        // trước trong tài liệu nên không lỗi chức năng gì, nhưng tránh trùng id vẫn sạch hơn).
        // Lịch thi / Kế hoạch có CSS bám theo id (#exams-wrapper, #planner-wrapper...) nên phải giữ id;
        // bản sao nằm cuối <body> nên getElementById vẫn trả về phần tử thật.
        if (tab === 'timetable') {
            clone.removeAttribute('id');
            clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
        }
        // .sticky-glass-bar chỉ là thanh nền trang trí (position:sticky, đồng bộ theo cuộn thật của
        // trang) - tách khỏi trang thật thì không còn gì để "sticky" theo nữa, dễ hiện sai vị trí
        // trong ảnh chụp. Bỏ hẳn khỏi bản sao, không ảnh hưởng gì đến nội dung TKB thật sự.
        clone.querySelector('.sticky-glass-bar')?.remove();

        // Gỡ hẳn giới hạn cuộn/kích thước kế thừa từ .timetable-wrapper để bảng được phép giãn ra
        // đúng kích thước thật của nó, không còn gì để cắt bớt nữa.
        (clone as HTMLElement).style.overflow = 'visible';
        (clone as HTMLElement).style.maxHeight = 'none';
        (clone as HTMLElement).style.height = 'auto';
        (clone as HTMLElement).style.width = `${targetWidth}px`;
        // html2canvas không vẽ được backdrop-filter -> đổi qua nền gradient tối/sáng đặc, gần tông
        // với các khối kính khác trong app (đỡ bẹt hơn hẳn so với 1 màu phẳng đơn sắc).
        (clone as HTMLElement).style.backdropFilter = 'none';
        (clone as HTMLElement).style.webkitBackdropFilter = 'none';
        (clone as HTMLElement).style.background = isLight
        ? 'linear-gradient(160deg, #f4f7fb 0%, #e3e9f2 100%)'
        : 'linear-gradient(160deg, #1b2334 0%, #0a0d16 100%)';

        // THEO YÊU CẦU: bỏ hẳn hiệu ứng "kính mờ" (glass) khi chụp, chuyển thẻ môn học sang MÀU ĐẶC
        // (solid) - dùng luôn 2 màu riêng của từng môn (--c1/--c2, vốn chỉ dùng cho thanh màu bên
        // trái) làm nền gradient đặc cho cả thẻ, thay vì lớp trắng mờ 5-25% + backdrop-filter cũ.
        // Không chỉ đẹp hơn hẳn (mỗi môn 1 màu rõ ràng, dễ phân biệt) mà còn né HẲN mọi rủi ro
        // render sai liên quan tới backdrop-filter/độ trong suốt của html2canvas (gốc rễ nhiều bug
        // đã gặp ở các bản trước) vì giờ không còn phần tử nào cần render trong suốt/mờ nữa.
        ;(clone.querySelectorAll('.subject-card-td') as NodeListOf<HTMLElement>).forEach((td) => {
        td.style.background = 'linear-gradient(135deg, var(--c1, #6366f1), var(--c2, #8b5cf6))';
        td.style.border = 'none';
        td.style.boxShadow = 'none';
        td.style.backdropFilter = 'none';
        td.style.webkitBackdropFilter = 'none';
        });
        // Cái "khung giờ" nhỏ (07:00 -> 09:50) bên trong thẻ vẫn còn kiểu chip kính (nền đen mờ 25%
        // + viền sáng mờ + ánh sáng hắt inset) - cùng 1 kiểu "glass" y hệt thẻ lớn, chỉ là thu nhỏ,
        // nên khi đặt trên nền màu rực của thẻ (sau khi đổi solid ở trên) nhìn càng lộ rõ vệt xám bẩn.
        // Đổi luôn qua màu đặc (không viền, không đổ bóng) cho đồng bộ 100% với thẻ lớn.
        ;(clone.querySelectorAll('.subject-card-td .time-text') as NodeListOf<HTMLElement>).forEach((el) => {
        el.style.background = 'rgba(0, 0, 0, 0.45)';
        el.style.border = 'none';
        el.style.boxShadow = 'none';
        // FIX BUG "KHÔNG THẤY THỜI GIAN": ở light-mode, CSS gốc đặt chữ .time-text màu TỐI (#334155)
        // vì nền chip ở đó là đen mờ 6% (gần như trong suốt). Ở đây ta lại ép chip thành nền ĐEN ĐẶC
        // 45% -> chữ tối trên nền tối = vô hình (đúng ảnh lỗi). Ép chữ TRẮNG cho khớp nền chip mới.
        el.style.color = '#fff';
        el.style.textShadow = 'none';
        });
        // Cùng lý do: nền thẻ giờ là gradient màu ĐẶC rực (cả ở light-mode), nên chữ tối của light-mode
        // (#0f172a/#334155) trên tím/đỏ/xanh đậm khó đọc. Thống nhất chữ trắng + bóng nhẹ cho mọi thẻ.
        ;(clone.querySelectorAll('.subject-card-td h4, .subject-card-td .course-code, .subject-card-td .info-text') as NodeListOf<HTMLElement>).forEach((el) => {
        el.style.color = '#fff';
        el.style.textShadow = '0 1px 3px rgba(0, 0, 0, 0.45)';
        });
        // mask-image (thủ thuật chống lòi góc bo của trang thật) không cần cho ảnh chụp, tắt cho nhẹ.
        (clone as HTMLElement).style.webkitMaskImage = 'none';
        (clone as HTMLElement).style.maskImage = 'none';

        if (tab !== 'timetable') {
            clone.style.flex = 'none';
            clone.style.margin = '0';
            clone.querySelector('.planner-empty-hint')?.remove();
            if (tab === 'exams') clone.style.padding = '20px';
            if (isOverview) clone.style.padding = '12px';
        }

        stage.appendChild(clone);
        document.body.appendChild(stage);

        // Quét 1 lượt SAU khi bản sao đã nằm trong <body> (getComputedStyle mới đọc đúng):
        // tắt backdrop-filter còn sót (html2canvas không vẽ được); ngoài tab TKB thì tắt thêm
        // animation (kẻo chụp lúc còn mờ) và bỏ sticky (không còn khung cuộn để bám).
        ;(clone.querySelectorAll('*') as NodeListOf<HTMLElement>).forEach((el) => {
            const cs = getComputedStyle(el);
            if (cs.backdropFilter && cs.backdropFilter !== 'none') {
                el.style.backdropFilter = 'none';
                el.style.webkitBackdropFilter = 'none';
            }
            if (tab === 'timetable') return;
            el.style.animation = 'none';
            el.style.transition = 'none';
            if (cs.position === 'sticky') {
                el.style.position = 'relative';
                el.style.top = 'auto';
                el.style.left = 'auto';
            }
        });
        if (tab === 'planner') _solidifyPlannerClone(clone);

        await _waitTwoFrames();

        // Đo kích thước THẬT của bảng bên trong bản sao (lúc này clone còn hẹp bằng khung màn hình,
        // bảng tự giãn rộng hơn -> scrollWidth = bề rộng tự nhiên, ví dụ ~1100px trên điện thoại).
        const tableEl = clone.querySelector('.timetable-table');
        const naturalWidth = Math.max(
            tableEl ? tableEl.scrollWidth : 0,
            tab === 'planner' ? scrollWidth : 0,
            targetWidth
        );

        // FIX BUG "ẢNH RẤT MỜ + CHỮ BÉ TÍ + CẮT MẤT CHỦ NHẬT": bản cũ dùng transform: scale() để thu cả
        // bảng ~1100px xuống vừa bề ngang điện thoại (~390px, tức scale ~0.35) RỒI mới chụp với
        // scale x2 -> mật độ điểm ảnh thật chỉ còn ~0.7 lần kích thước gốc => mờ, chữ bé không đọc
        // nổi (giờ học nhìn như vệt). Giờ KHÔNG thu nhỏ nữa: giãn thẳng bản sao ra đúng bề rộng tự
        // nhiên của bảng (+ padding 2 bên của wrapper) rồi để html2canvas nhân scale x2 => ảnh ~2300px
        // ngang, nét gấp nhiều lần và đủ cả 8 cột. Người xem ảnh tự zoom trong thư viện ảnh nếu cần.
        (clone as HTMLElement).style.width = `${naturalWidth + (tab === 'timetable' ? 44 : 0)}px`;
        (clone as HTMLElement).style.height = 'auto';

        await _waitTwoFrames();

        const captureWidth = (clone as HTMLElement).offsetWidth;
        const captureHeight = (clone as HTMLElement).offsetHeight;

        // Trần an toàn cho canvas (Safari iOS: ~4096 px/chiều và ~16.7 triệu px diện tích; vượt là
        // crash/canvas trắng). Luôn ưu tiên x2 cho nét (không phụ thuộc devicePixelRatio của máy).
        const MAX_CANVAS_DIMENSION = 4096;
        const MAX_CANVAS_AREA = 8000000;
        let renderScale = 2;
        const longestSide = Math.max(captureWidth, captureHeight) * renderScale;
        if (longestSide > MAX_CANVAS_DIMENSION) {
            renderScale = MAX_CANVAS_DIMENSION / Math.max(captureWidth, captureHeight);
        }
        const area = captureWidth * captureHeight * renderScale * renderScale;
        if (area > MAX_CANVAS_AREA) {
            renderScale *= Math.sqrt(MAX_CANVAS_AREA / area);
        }

        // Thu thập CSS ở trang thật MỘT LẦN trước khi chụp (xem _collectPageCss để biết lý do).
        const inlinedPageCss = _collectPageCss();

        const canvas = await html2canvas(clone, {
            backgroundColor: isLight ? '#eef2f7' : '#0b0f1a',
            scale: renderScale, // ảnh nét nhưng có trần an toàn, xem giải thích ở trên
            useCORS: true,
            // Chỉ cần dựng lại bản sao: bỏ qua app thật và các lớp phủ để chụp nhanh, đỡ tốn RAM.
            ignoreElements: (el: HTMLElement) => ['main-app', 'auth-screen', 'global-loader'].includes(el.id),
            logging: false,
            // onclone được html2canvas CHỜ xong (hỗ trợ async) rồi mới vẽ -> chỗ đúng để đảm bảo
            // bản nhân bản đã có đủ CSS + font trước khi chụp.
            onclone: async (clonedDoc: Document) => {
                try {
                    const styleEl = clonedDoc.createElement('style');
                    styleEl.setAttribute('data-capture-inline', '1');
                    styleEl.textContent = inlinedPageCss;
                    clonedDoc.head.appendChild(styleEl);

                    // Các <link> còn lại (khác origin, không chép được ở trên) - chờ tải xong, tối đa 4s.
                    const pendingLinks = Array.from(clonedDoc.querySelectorAll('link[rel="stylesheet"]')).filter((l: any) => !l.sheet) as any[];
                    if (pendingLinks.length) {
                        await _withTimeout(Promise.all(pendingLinks.map((l) => new Promise((resolve) => {
                            l.addEventListener('load', resolve, { once: true });
                            l.addEventListener('error', resolve, { once: true });
                        }))), 4000);
                    }
                    // Font (Inter...) vừa được <style> ở trên kéo vào -> chờ nạp xong, tối đa 3s.
                    if (clonedDoc.fonts && clonedDoc.fonts.ready) {
                        await _withTimeout(clonedDoc.fonts.ready, 3000);
                    }
                } catch (cssErr) {
                    console.warn('Could not inject CSS into the capture:', cssErr);
                }
            },
        });

        const now = new Date();
        const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
        // THEO YÊU CẦU: không tự tải file ngay nữa - lưu tạm ảnh + tên file lại, mở modal cho xem
        // ảnh trước, người dùng ưng ý mới bấm "Tải ảnh về" (xem _confirmCaptureDownload), không thì
        // bấm "Huỷ" (_cancelCapturePreview) là huỷ luôn, không lưu gì cả.
        //
        // ĐỔI toDataURL -> toBlob + URL.createObjectURL: toDataURL('image/png') tạo 1 chuỗi base64
        // vài MB nằm trong RAM JS, rồi <img> lại giải mã thêm 1 bản bitmap nữa, canvas gốc vẫn còn
        // giữ bản thứ 3 => 3 bản ảnh cùng lúc trên máy yếu RAM. Blob URL chỉ giữ dữ liệu nén 1 lần
        // (ngoài RAM JS), và ta giải phóng canvas ngay bên dưới.
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        // Safari giữ bộ nhớ canvas cho tới khi GC thật sự chạy (rất chậm) - đưa kích thước về 0 để
        // trả bộ nhớ ngay lập tức, không dồn cục với phần giải mã ảnh của modal xem trước.
        canvas.width = 0;
        canvas.height = 0;
        if (!blob) throw new Error('canvas.toBlob returned null');

        _pendingCaptureUrl = URL.createObjectURL(blob as Blob);
        _pendingCaptureFilename = `${config.file}_${stamp}.png`;
        _openCapturePreview(_pendingCaptureUrl);
    } catch (err) {
        console.error('Capture failed:', err);
        showAlert('Something went wrong while capturing. Please try again.', 'Capture error');
    } finally {
        // Dọn hẳn bản sao khỏi DOM - trang thật chưa từng bị đụng vào nên không cần khôi phục gì
        // cả, khác hẳn cách làm (rủi ro) của bản trước. Dùng "?." vì "stage" có thể vẫn chưa được
        // gán (undefined) nếu lỗi xảy ra ngay từ những dòng đầu try, trước khi kịp tạo nó.
        stage?.remove();
        if (btn) btn.classList.remove('is-capturing');
        _isCapturingTimetable = false;
        if (btnText) btnText.textContent = config.label;
        window.syncCaptureButton();
    }
};

// ----- Modal xem trước ảnh trước khi lưu -----
let _pendingCaptureUrl: any = null; // blob: URL của ảnh xem trước
let _pendingCaptureFilename: any = null;

// Chặn pinch-zoom CẢ TRANG trong lúc modal mở. "user-scalable=no" trong viewport meta bị iOS Safari
// (từ iOS 10) BỎ QUA hoàn toàn để phục vụ trợ năng, nên trước đây 2 ngón tay vẫn zoom cả trang.
// Đây chính là mắt xích dẫn tới crash: zoom trang khi đang có nhiều lớp backdrop-filter phủ toàn màn
// hình khiến Safari phải vẽ lại từng lớp blur ở độ phân giải phóng to liên tục -> phình bộ nhớ GPU ->
// đứng máy/restart. "gesturestart" là sự kiện riêng của Safari cho pinch; touchmove nhiều ngón bao
// các trình duyệt khác.
function _blockPinchZoom(e: Event) {
    if (e.type === 'gesturestart' || e.type === 'gesturechange' || ((e as TouchEvent).touches && (e as TouchEvent).touches.length > 1)) {
        e.preventDefault();
    }
}

function _openCapturePreview(url: string) {
    const overlay = document.getElementById('capture-preview-overlay');
    const img = document.getElementById('capture-preview-img');
    const closeX = document.getElementById('capture-preview-close-x');
    if (!overlay || !img) return;
    (img as HTMLImageElement).decoding = 'async';
    (img as HTMLScriptElement).src = url;
    overlay.classList.remove('hidden');
    closeX?.classList.remove('hidden');
    // Báo CSS biết modal đang mở: ẩn hẳn trang phía dưới + tạm dừng animation nền (xem mục 19B).
    document.body.classList.add('capture-preview-open');
    document.addEventListener('gesturestart', _blockPinchZoom, { passive: false });
    document.addEventListener('gesturechange', _blockPinchZoom, { passive: false });
    document.addEventListener('touchmove', _blockPinchZoom, { passive: false });
    // Vẫn giữ viewport meta cho các trình duyệt còn tôn trọng nó (Chrome Android...).
    const viewportMeta = document.querySelector('meta[name="viewport"]');
    if (viewportMeta && !(viewportMeta as HTMLElement).dataset.captureOriginalContent) {
        (viewportMeta as HTMLElement).dataset.captureOriginalContent = viewportMeta.getAttribute('content') || '';
        viewportMeta.setAttribute('content', (viewportMeta as HTMLElement).dataset.captureOriginalContent + ', maximum-scale=1, user-scalable=no');
    }
}

function _closeCapturePreview() {
    const overlay = document.getElementById('capture-preview-overlay');
    const img = document.getElementById('capture-preview-img');
    const closeX = document.getElementById('capture-preview-close-x');
    if (overlay) overlay.classList.add('hidden');
    closeX?.classList.add('hidden');
    document.body.classList.remove('capture-preview-open');
    document.removeEventListener('gesturestart', _blockPinchZoom);
    document.removeEventListener('gesturechange', _blockPinchZoom);
    document.removeEventListener('touchmove', _blockPinchZoom);
    // Gỡ src để trình duyệt giải phóng bitmap đã giải mã, và thu hồi blob URL (trễ 1.5s để không
    // cắt ngang lượt tải file vừa được kích hoạt bởi _confirmCaptureDownload).
    if (img) img.removeAttribute('src');
    const urlToRevoke = _pendingCaptureUrl;
    if (urlToRevoke) setTimeout(() => URL.revokeObjectURL(urlToRevoke), 1500);
    _pendingCaptureUrl = null;
    _pendingCaptureFilename = null;
    // Trả lại đúng viewport meta gốc.
    const viewportMeta = document.querySelector('meta[name="viewport"]');
    if (viewportMeta && (viewportMeta as HTMLElement).dataset.captureOriginalContent !== undefined) {
        viewportMeta.setAttribute('content', (viewportMeta as HTMLElement).dataset.captureOriginalContent!);
        delete (viewportMeta as HTMLElement).dataset.captureOriginalContent;
    }
}

// Huỷ xem trước - KHÔNG lưu gì cả, chỉ đóng modal và xoá ảnh tạm.
window._cancelCapturePreview = function () {
    _closeCapturePreview();
};

// Bấm "Tải ảnh về" trong modal xem trước - lúc này mới thật sự tạo file cho tải xuống.
window._confirmCaptureDownload = function () {
    if (!_pendingCaptureUrl || !_pendingCaptureFilename) return;
    const link = document.createElement('a');
    link.download = _pendingCaptureFilename;
    link.href = _pendingCaptureUrl;
    link.click();
    _closeCapturePreview();
};

document.getElementById('capture-preview-cancel')?.addEventListener('click', window._cancelCapturePreview);
document.getElementById('capture-preview-download')?.addEventListener('click', window._confirmCaptureDownload);
// Bấm ra ngoài vùng ảnh (lên nền mờ phía sau) cũng coi như Huỷ, không lưu.
document.getElementById('capture-preview-overlay')?.addEventListener('click', (e) => {
    if ((e.target as Element).id === 'capture-preview-overlay') window._cancelCapturePreview();
});