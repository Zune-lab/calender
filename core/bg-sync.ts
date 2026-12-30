import { STORAGE_KEYS, lsGet, lsSet, lsRemove, isSafeImageSrc } from './shared';
// =========================================================================
// NGUỒN DUY NHẤT xử lý ẢNH NỀN TUỲ CHỈNH cho cả 3 trang (Dashboard / TKB / Hồ Sơ).
// -------------------------------------------------------------------------
// Gán ảnh THẲNG lên `document.body.style.backgroundImage` (đúng kiểu tkb/calendar.js đang làm,
// không qua lớp phủ/blur riêng nữa). Preload bằng Image() trước khi gán để tránh "vênh" khung
// hình lúc ảnh còn đang tải qua mạng (nhất là dán link URL).
//
// CÁCH DÙNG: mỗi trang import '../core' (đã gồm file này). Mỗi trang chỉ cần:
//   1. Gọi syncCustomBackground() một lần lúc khởi động để load lại ảnh đã lưu (nếu có). Hàm này
//      trả về 1 Promise (cũng lưu vào window._customBgReadyPromise) để nơi nào cần đợi ảnh xong
//      mới tắt màn hình loading (vd calendar.js) có thể tự await.
//   2. Nếu trang có UI đổi ảnh nền (input file / URL), gọi attachBgFileInput(id) và
//      applyBgFromUrlInput(id) thay vì tự viết lại logic đọc file / lưu localStorage.
//   3. Nếu trang có phần trang trí RIÊNG cần ẩn/đổi khi có ảnh nền (vd: blob ambient ở
//      Dashboard, gradient accent ở Hồ Sơ), lắng nghe sự kiện 'customBackgroundChange' ở
//      window (event.detail.active: true/false) thay vì tự đọc localStorage rải rác nhiều chỗ.
//
// -> Sửa 1 CHỖ DUY NHẤT ở file này là cả 3 trang đổi theo, không còn 3 bản copy-paste khác
//    nhau nữa (đây là nguyên nhân chính khiến trước đây sửa 1 trang mà quên mất 2 trang kia).
// =========================================================================

(function () {
    const BG_KEY = STORAGE_KEYS.customBg;
    let cachedIsLightBg = false; // mặc định coi ảnh là TỐI cho tới khi đo được (an toàn hơn: chữ
                                  // sáng + bg-scrim tối vốn là hành vi cũ, ít rủi ro hơn nếu đo lỗi)

    function notifyChange(active: boolean, isLightBg?: boolean) {
        cachedIsLightBg = !!active && !!isLightBg;
        window.dispatchEvent(new CustomEvent('customBackgroundChange', { detail: { active: !!active, isLightBg: cachedIsLightBg } }));
    }

    // Cho các trang khác đọc lại kết quả đo mà không cần tự lắng nghe event (vd lúc render lại
    // hero sau khi đổi accent, không phải lúc đổi ảnh nền).
    window.isCustomBackgroundLight = function () { return cachedIsLightBg; };

    // Escape đúng chuẩn CSS string: " \ và ký tự xuống dòng -> \HEX + khoảng trắng kết thúc escape.
    function cssUrl(url: string) {
        const safe = String(url).replace(/["\\\n\r\f]/g, (c) => '\\' + c.charCodeAt(0).toString(16) + ' ');
        return `url("${safe}")`;
    }

    // Mỗi lần đổi ảnh nền tăng bộ đếm này; mọi bước bất đồng bộ (preload, đo độ sáng, timeout) của
    // yêu cầu CŨ phải tự bỏ khi thấy bộ đếm đã đổi — nếu không, ảnh cũ có thể ĐÈ LẠI lên ảnh mới
    // (hoặc hiện lại ngay sau khi người dùng bấm "Khôi phục mặc định").
    let bgRequestSeq = 0;

    // Gán ảnh cho CẢ <html>: html có background-color riêng (xám sáng #eef0f5 ở chế độ sáng) nên nền của body KHÔNG còn lan ra
    // toàn màn hình -> phần nằm DƯỚI thanh trạng thái / thanh home của iPhone lộ ra đúng màu xám/trắng đó (dải xám phía trên).
    // Cho html cùng ảnh (cùng cover/center) thì vùng đó là ảnh thật, liền mạch với body.
    function applyToBody(url: string) {
        document.body.style.backgroundImage = cssUrl(url);
        document.body.style.backgroundSize = 'cover';
        document.body.style.backgroundPosition = 'center';
        const root = document.documentElement.style;
        root.backgroundImage = cssUrl(url);
        root.backgroundSize = 'cover';
        root.backgroundPosition = 'center';
        root.backgroundRepeat = 'no-repeat';
        root.backgroundAttachment = 'fixed';
    }

    function clearFromBody() {
        document.body.style.backgroundImage = '';
        document.body.style.backgroundSize = '';
        document.body.style.backgroundPosition = '';
        const root = document.documentElement.style;
        root.backgroundImage = '';
        root.backgroundSize = '';
        root.backgroundPosition = '';
        root.backgroundRepeat = '';
        root.backgroundAttachment = '';
        root.backgroundColor = '';
    }

    // ---------------------------------------------------------
    // ĐO ĐỘ SÁNG TRUNG BÌNH CỦA ẢNH (để tự chọn chữ sáng/tối cho dễ đọc — xem detectBrightness).
    // Vẽ ảnh xuống 1 canvas rất nhỏ (24x24) rồi tính độ sáng cảm nhận (luminance) trung bình của
    // từng điểm ảnh, bỏ qua điểm trong suốt. Trả về null nếu không đo được (ảnh lỗi, hoặc ảnh dán
    // từ link URL ngoài không cho phép đọc pixel qua CORS — canvas bị "tainted").
    // ---------------------------------------------------------
    // Trả về {r, g, b, luminance} trung bình (bỏ điểm trong suốt) hoặc null nếu không đọc được.
    // topFraction (0-1) chỉ lấy dải TRÊN CÙNG của ảnh (vd header nằm đè lên).
    function computeImageStats(img: HTMLImageElement, topFraction?: number): { r: number; g: number; b: number; luminance: number } | null {
        try {
            const w = 24, h = 24;
            const canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
            if (topFraction && topFraction < 1) {
                ctx.drawImage(img, 0, 0, img.naturalWidth, Math.max(1, img.naturalHeight * topFraction), 0, 0, w, h);
            } else {
                ctx.drawImage(img, 0, 0, w, h);
            }
            const data = ctx.getImageData(0, 0, w, h).data;
            let r = 0, g = 0, b = 0, count = 0;
            for (let i = 0; i < data.length; i += 4) {
                if (data[i + 3] < 10) continue; // bỏ qua điểm gần như trong suốt
                r += data[i]; g += data[i + 1]; b += data[i + 2];
                count++;
            }
            if (!count) return null;
            r /= count; g /= count; b /= count;
            return { r: Math.round(r), g: Math.round(g), b: Math.round(b), luminance: 0.299 * r + 0.587 * g + 0.114 * b };
        } catch (e) {
            return null; // canvas bị tainted (ảnh CORS) hoặc lỗi khác -> không xác định được
        }
    }

    // Đo độ sáng bằng 1 Image() RIÊNG có crossOrigin (không dùng chung Image dùng để preload ở
    // preloadThenApply, vì gắn crossOrigin có thể khiến ảnh KHÔNG tải được nếu server ảnh không
    // hỗ trợ CORS — trong khi dùng làm background CSS thuần thì không cần CORS gì cả). Nếu việc
    // đo thất bại vì bất kỳ lý do gì, coi như "không xác định" -> mặc định là ảnh tối (an toàn).
    // Nhớ kết quả đo của ảnh ĐANG DÙNG: mỗi lần đổi theme có nhiều nơi cùng đo lại, mỗi lần đo là giải mã nguyên ảnh nền
    // -> bấm đổi liên tục thì hàng loạt bản ảnh lớn nằm trong bộ nhớ cùng lúc (điện thoại dễ sập trang).
    let measuredUrl: string | null = null;
    const measured = new Map(); // topFraction -> Promise kết quả
    function measureImage(url: string, topFraction?: number) {
        if (url !== measuredUrl) { measuredUrl = url; measured.clear(); }
        let result = measured.get(topFraction);
        if (!result) {
            result = decodeAndMeasure(url, topFraction);
            measured.set(topFraction, result);
            result.then((st: any) => { if (!st && url === measuredUrl) measured.delete(topFraction); }); // đo hỏng thì lần sau thử lại
        }
        return result;
    }
    function decodeAndMeasure(url: string, topFraction?: number) {
        return new Promise<{ r: number; g: number; b: number; luminance: number } | null>((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            let done = false;
            let timer: ReturnType<typeof setTimeout> | undefined;
            const finish = (val: any) => { if (!done) { done = true; clearTimeout(timer); resolve(val); } };
            img.onload = () => finish(computeImageStats(img, topFraction));
            img.onerror = () => finish(null);
            img.src = url;
            timer = setTimeout(() => finish(null), 1500); // đo chậm/treo thì thôi, không xác định được
        });
    }
    // Cho các trang khác (header TKB, topbar Hồ Sơ) dùng lại thay vì tự vẽ canvas riêng.
    window.measureImageStats = measureImage;
    const detectBrightness = (url: string) => measureImage(url).then((st: any) => (st ? st.luminance : null));

    // Ngưỡng coi là "ảnh sáng màu" — trên thang 0-255. 165 chọn hơi nghiêng về phía "chữ sáng"
    // (tức ảnh phải khá sáng mới bị coi là nền sáng), vì chữ sáng + đổ bóng tối vốn đã đọc được
    // trên hầu hết ảnh trừ khi ảnh thực sự sáng/trắng.
    const LIGHT_THRESHOLD = 165;

    // Preload ảnh trước khi gán vào body, tránh khoảng trống/vênh lúc ảnh còn đang tải.
    function preloadThenApply(url: string, seq: number) {
        return new Promise<void>((resolve) => {
            const img = new Image();
            let finished = false;
            let timer: ReturnType<typeof setTimeout> | undefined;
            const done = () => {
                if (finished) return; // trước đây timeout 2s vẫn chạy lại lần 2 sau khi ảnh đã tải xong
                finished = true;
                clearTimeout(timer);
                if (seq === bgRequestSeq) applyToBody(url); // yêu cầu cũ (đã bị thay/xoá) thì bỏ qua
                resolve();
            };
            img.onload = done;
            img.onerror = done; // ảnh lỗi/hỏng link vẫn không chặn app mãi mãi, cứ gán luôn
            img.src = url;
            timer = setTimeout(done, 2000); // an toàn: mạng quá chậm thì tối đa chờ 2s rồi vẫn cho qua
        });
    }

    // Preload -> gán -> đo độ sáng -> báo; mọi bước tự huỷ nếu có yêu cầu mới hơn xen vào.
    function loadAndNotify(url: string) {
        const seq = ++bgRequestSeq;
        return preloadThenApply(url, seq)
            .then(() => (seq === bgRequestSeq ? detectBrightness(url) : null))
            .then((brightness) => {
                if (seq !== bgRequestSeq) return;
                notifyChange(true, brightness !== null && brightness > LIGHT_THRESHOLD);
            });
    }

    // Gọi 1 lần lúc trang khởi động để load lại ảnh đã lưu (nếu có).
    window.syncCustomBackground = function () {
        const saved = lsGet(BG_KEY);
        if (!saved) {
            bgRequestSeq++;
            clearFromBody();
            window._customBgReadyPromise = Promise.resolve();
            notifyChange(false, false);
            return window._customBgReadyPromise;
        }
        window._customBgReadyPromise = loadAndNotify(saved);
        return window._customBgReadyPromise;
    };

    // Lưu ảnh mới (base64 upload hoặc dán link URL) rồi áp dụng ngay trên trang hiện tại.
    // Ném lỗi ra ngoài nếu bộ nhớ đầy để nơi gọi tự hiện thông báo phù hợp với ngữ cảnh trang đó.
    window.setCustomBackground = function (urlOrDataUri) {
        // Ném lỗi nếu bộ nhớ đầy / bị chặn -> nơi gọi bắt và báo người dùng (lsSet trả false thay vì ném)
        if (!lsSet(BG_KEY, urlOrDataUri)) throw new Error('Could not save the background to browser storage');
        return loadAndNotify(urlOrDataUri);
    };

    window.clearCustomBackground = function () {
        lsRemove(BG_KEY);
        bgRequestSeq++; // huỷ mọi yêu cầu nạp ảnh còn đang chạy dở
        clearFromBody();
        notifyChange(false);
    };

    // Có ảnh nền tuỳ chỉnh đang bật hay không — cho các trang tự quyết định phần trang trí
    // riêng của mình (ẩn blob, bỏ gradient accent...) mà không cần tự đọc localStorage rải rác.
    window.hasCustomBackground = function () {
        return !!lsGet(BG_KEY);
    };

    // ==========================================
    // GẮN SẴN UI ĐỔI ẢNH NỀN — dùng chung cho mọi trang có input file / URL, trang nào cần
    // chỉ gọi đúng 1-2 dòng dưới đây thay vì tự viết lại FileReader/localStorage riêng.
    // ==========================================

    // Gắn vào 1 <input type="file"> theo id: validate dung lượng (tối đa 15MB — ảnh được nén lại trước khi lưu), đọc base64,
    // rồi lưu + áp dụng qua setCustomBackground(). Dùng window.showAlert() nếu trang có sẵn
    // (TKB), fallback về alert() thường nếu trang chưa có hàm này (Dashboard/Hồ Sơ).
    // Hiện thông báo: dùng showAlert của trang (TKB) nếu có, không thì alert() thường.
    function notify(msg: string, title: string) {
        if (typeof window.showAlert === 'function') window.showAlert(msg, title);
        else alert(title ? `${title}: ${msg}` : msg);
    }

    window.attachBgFileInput = function (inputId) {
        const input = document.getElementById(inputId);
        if (!input) return;

        input.addEventListener('change', function (e) {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) return;

            if (file.type && !file.type.startsWith('image/')) {
                notify("This file is not an image. Please choose a JPG, PNG or WebP.", "Wrong format");
                (this as HTMLInputElement).value = '';
                return;
            }
            // Ảnh được NÉN lại trước khi lưu nên cho phép file gốc lớn hơn trước (3.5MB). Vẫn chặn
            // file quá nặng để tránh treo trình duyệt lúc giải mã.
            if (file.size > 15 * 1024 * 1024) {
                notify("The image is too large (over 15MB). Please choose a smaller one.", "File too large");
                (this as HTMLInputElement).value = '';
                return;
            }

            const input = this;
            const reader = new FileReader();
            reader.onerror = () => { notify("Could not read this image. Please try another one.", "Image error"); (input as HTMLInputElement).value = ''; };
            reader.onload = function (event) {
                compressImageDataUrl(event.target?.result as string).then((dataUri) => {
                    try {
                        window.setCustomBackground(dataUri);
                    } catch (err) {
                        notify("Browser storage is full. Use a smaller image or paste an image URL.", "Storage error");
                    }
                    (input as HTMLInputElement).value = ''; // chọn lại ĐÚNG file đó lần sau vẫn kích hoạt 'change' (trước đây bị bỏ qua)
                });
            };
            reader.readAsDataURL(file);
        });
    };

    // Thu nhỏ ảnh về tối đa 1920px cạnh dài + JPEG 0.85 trước khi lưu localStorage. Ảnh gốc 3.5MB
    // (~4.7 triệu ký tự base64) gần như chiếm hết hạn mức ~5MB của localStorage, khiến các lần
    // setItem khác (đổi màu, theme, thông báo...) bắt đầu ném QuotaExceededError; bản nén chỉ
    // ~0.3-0.8MB và cũng tải/giải mã nhanh hơn nhiều. Lỗi giải mã -> giữ nguyên ảnh gốc.
    function compressImageDataUrl(dataUrl: string, maxSide = 1920, quality = 0.85) {
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                try {
                    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
                    const w = Math.max(1, Math.round(img.naturalWidth * scale));
                    const h = Math.max(1, Math.round(img.naturalHeight * scale));
                    const canvas = document.createElement('canvas');
                    canvas.width = w; canvas.height = h;
                    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
                    ctx.fillStyle = '#000';                 // JPEG không có nền trong suốt
                    ctx.fillRect(0, 0, w, h);
                    ctx.drawImage(img, 0, 0, w, h);
                    const out = canvas.toDataURL('image/jpeg', quality);
                    resolve(out.length < dataUrl.length ? out : dataUrl);
                } catch (e) { resolve(dataUrl); }
            };
            img.onerror = () => resolve(dataUrl);
            img.src = dataUrl;
        });
    }

    // Đọc giá trị từ 1 <input type="text"> theo id (link URL ảnh) rồi áp dụng qua setCustomBackground().
    window.applyBgFromUrlInput = function (inputId) {
        const input = document.getElementById(inputId);
        if (!input) return;
        const url = (input as HTMLInputElement).value.trim();
        if (!url) return;
        if (!isSafeImageSrc(url)) {
            notify("The image link must start with http:// or https://", "Invalid link");
            return;
        }
        try { window.setCustomBackground(url); }
        catch (err) {
            notify("Browser storage is full, so the image link was not saved.", "Storage error");
        }
    };

    // Nếu người dùng đang mở song song 2 tab (vd Dashboard + Hồ Sơ) và đổi ảnh nền ở 1 tab, tab
    // còn lại tự cập nhật theo ngay, không cần tải lại trang.
    window.addEventListener('storage', function (e) {
        if (e.key === BG_KEY || e.key === null) window.syncCustomBackground();
    });

    // ==========================================
    // CHUYỂN TRANG CÓ LOADER — trước đây bị copy-paste giống hệt nhau ở cả index.ts VÀ
    // calendar.js. Gộp về đây (file đã được nạp sẵn ở cả 3 trang) để sửa 1 chỗ là đủ.
    // ==========================================
    // Quay lại trang bằng nút Back (bfcache) — trang được khôi phục NGUYÊN TRẠNG kể cả loader đang
    // hiện từ lúc rời đi -> kẹt màn hình loading. Tắt loader khi trang được khôi phục từ cache.
    window.addEventListener('pageshow', function (e) {
        if (e.persisted) {
            const loader = document.getElementById('global-loader');
            if (loader) loader.classList.add('hidden');
        }
    });

    // ==========================================
    // ẨN LOADER AN TOÀN — dùng chung cho mọi trang.
    // Trước đây mỗi trang tự setTimeout cứng (250/550/900ms) rồi ẩn loader, nên khi font/icon
    // (Font Awesome, Inter) chưa tải xong thì loader biến mất trước và lộ ra icon vuông / chữ
    // đổi font / khung hình loang (cảm giác "CSS bị bug"). Giờ: đợi font sẵn sàng (tối đa 1.5s)
    // + 2 khung hình vẽ xong rồi mới ẩn. Gọi nhiều lần vẫn an toàn.
    // ==========================================
    window.hideGlobalLoader = function (extraDelayMs) {
        const run = function () {
            const loader = document.getElementById('global-loader');
            if (!loader) return;
            const fontsReady = (document.fonts && document.fonts.ready)
                ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))])
                : Promise.resolve();
            fontsReady.catch(() => {}).then(() => {
                requestAnimationFrame(() => requestAnimationFrame(() => loader.classList.add('hidden')));
            });
        };
        if (extraDelayMs > 0) setTimeout(run, extraDelayMs); else run();
    };

    // CHỐT CHẶN CUỐI: dù lỗi gì xảy ra (script crash, CDN treo, promise không bao giờ resolve...)
    // loader cũng không được kẹt quá 15 giây — luôn trả lại giao diện cho người dùng.
    setTimeout(function () {
        const loader = document.getElementById('global-loader');
        if (loader && !loader.classList.contains('hidden')) {
            console.warn('[Loader] Still visible after 15s; hiding it so the screen is not stuck.');
            loader.classList.add('hidden');
            const mainUI = document.getElementById('main-dashboard-ui');
            if (mainUI && mainUI.style.opacity === '0') { mainUI.style.opacity = '1'; mainUI.style.pointerEvents = 'auto'; }
            // Trang TKB: không có UI để hiện -> báo cho người dùng biết thay vì để trang trống im lặng.
            if (!mainUI && typeof window.showCustomDialog === 'function') {
                window.showCustomDialog('Loading is taking too long. Check your connection and reload the page.', false, 'Connection error');
            }
        }
    }, 15000);

    // Rời trang/quay lại từ tab nền: nếu loader còn hiện mà trang đã tải xong thì tắt.
    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible' && document.readyState === 'complete') {
            const loader = document.getElementById('global-loader');
            if (loader && loader.dataset.navigating === '1') {
                delete loader.dataset.navigating;
                loader.classList.add('hidden');
            }
        }
    });

    window.navigateWithFade = function (url) {
        const loader = document.getElementById('global-loader');
        if (loader) {
            loader.classList.remove('hidden');
            loader.dataset.navigating = '1';
            setTimeout(() => { window.location.href = url; }, 450);
            // Điều hướng bị huỷ/lỗi (mất mạng, bị chặn) -> sau 8s trả lại giao diện thay vì kẹt loader.
            setTimeout(() => { loader.classList.add('hidden'); delete loader.dataset.navigating; }, 8000);
        } else {
            window.location.href = url;
        }
    };
})();
export {};
