/* ============================================================
   ocr.js — đọc chữ từ ảnh chụp màn hình bằng Tesseract.js
   (Apache-2.0, miễn phí, chạy ngay trong trình duyệt — không
   gửi ảnh đi đâu cả).

   · Lần đầu cần mạng để tải máy OCR + dữ liệu tiếng Việt (~12 MB),
     sau đó trình duyệt tự lưu lại và dùng được offline.
   · Nếu không có mạng, app vẫn hoạt động qua 2 đường khác:
     dán chữ (iOS Live Text) hoặc Shortcut của iPhone.
   ============================================================ */

const CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const LOCAL = 'vendor/tesseract.min.js';

let _lib = null;
let _worker = null;
let _workerLang = '';

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = () => resolve(window.Tesseract);
    s.onerror = () => reject(new Error('Không tải được ' + src));
    document.head.appendChild(s);
  });
}

async function lib() {
  if (_lib) return _lib;
  if (window.Tesseract) return (_lib = window.Tesseract);
  // Ưu tiên bản chép sẵn trong vendor/ (chạy được offline), không có thì lấy từ CDN.
  for (const src of [LOCAL, CDN]) {
    try { await loadScript(src); } catch { continue; }
    if (window.Tesseract) return (_lib = window.Tesseract);
  }
  throw new Error('Không tải được thư viện OCR. Hãy kiểm tra kết nối mạng, '
    + 'hoặc dùng cách "Dán nội dung" (giữ vào ảnh → Sao chép văn bản).');
}

export function isAvailable() { return navigator.onLine || !!window.Tesseract; }

/* ---------------- tiền xử lý ảnh ---------------- */
/**
 * Ảnh chụp màn hình thường có nền phẳng, chữ mảnh → chuyển xám,
 * kéo giãn tương phản và phóng to vừa đủ giúp OCR chính xác hơn nhiều.
 */
export async function preprocess(file, maxSide = 1900) {
  const bmp = await createImageBitmap(await blobOf(file)).catch(async () => {
    // Safari cũ: fallback qua <img>
    const url = URL.createObjectURL(await blobOf(file));
    const img = await new Promise((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url;
    });
    URL.revokeObjectURL(url);
    return img;
  });

  const w0 = bmp.width, h0 = bmp.height;
  let scale = Math.min(maxSide / Math.max(w0, h0), 2.2);
  if (Math.max(w0, h0) < 900) scale = Math.min(2.2, 1200 / Math.max(w0, h0)); // ảnh nhỏ thì phóng to
  scale = Math.max(0.3, scale);

  const w = Math.round(w0 * scale), h = Math.round(h0 * scale);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(bmp, 0, 0, w, h);

  const img = cx.getImageData(0, 0, w, h);
  const d = img.data;

  // 1) xám (trọng số cảm nhận)
  const g = new Uint8ClampedArray(w * h);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    g[p] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
  }
  // 2) kéo giãn tương phản theo phân vị 2%–98%
  const hist = new Uint32Array(256);
  for (let p = 0; p < g.length; p++) hist[g[p]]++;
  const lowCut = g.length * 0.02, highCut = g.length * 0.98;
  let acc = 0, lo = 0, hi = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= lowCut) { lo = v; break; } }
  acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= highCut) { hi = v; break; } }
  if (hi - lo < 24) { lo = 0; hi = 255; }
  const span = hi - lo;

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    let v = ((g[p] - lo) / span) * 255;
    v = v < 0 ? 0 : v > 255 ? 255 : v;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  bmp.close?.();
  return cv;
}

async function blobOf(fileOrBlob) {
  if (fileOrBlob instanceof Blob) return fileOrBlob;
  if (typeof fileOrBlob === 'string') return await (await fetch(fileOrBlob)).blob();
  throw new Error('Nguồn ảnh không hợp lệ');
}

/* ---------------- nhận dạng ---------------- */
export async function recognize(file, { lang = 'vie+eng', onProgress } = {}) {
  const T = await lib();
  onProgress?.({ phase: 'prep', pct: 0.08, text: 'Đang xử lý ảnh…' });
  const canvas = await preprocess(file);

  if (!_worker || _workerLang !== lang) {
    if (_worker) { try { await _worker.terminate(); } catch {} }
    onProgress?.({ phase: 'load', pct: 0.14, text: 'Đang nạp bộ nhận dạng tiếng Việt…' });
    _worker = await T.createWorker(lang.split('+'), 1, {
      logger: m => {
        if (m.status === 'recognizing text') {
          onProgress?.({ phase: 'ocr', pct: 0.35 + m.progress * 0.6, text: `Đang đọc chữ… ${Math.round(m.progress * 100)}%` });
        } else if (/loading|initializing|downloading/i.test(m.status)) {
          onProgress?.({ phase: 'load', pct: 0.14 + (m.progress || 0) * 0.2, text: 'Đang nạp dữ liệu ngôn ngữ…' });
        }
      },
    });
    _workerLang = lang;
  }

  onProgress?.({ phase: 'ocr', pct: 0.35, text: 'Đang đọc chữ…' });
  const { data } = await _worker.recognize(canvas);
  onProgress?.({ phase: 'done', pct: 1, text: 'Xong' });

  return {
    text: cleanup(data.text || ''),
    confidence: (data.confidence ?? 0) / 100,
    canvas,
  };
}

export async function dispose() {
  if (_worker) { try { await _worker.terminate(); } catch {} _worker = null; _workerLang = ''; }
}

/** Dọn các lỗi OCR hay gặp với hoá đơn / SMS ngân hàng tiếng Việt */
export function cleanup(text) {
  return String(text)
    .replace(/\u00a0/g, ' ')
    .replace(/[|]{2,}/g, '|')
    .replace(/[“”„]/g, '"').replace(/[‘’]/g, "'")
    // chữ O / o bị đọc thay cho số 0 trong cụm số tiền
    .replace(/(\d)[oO](?=\d)/g, '$10')
    .replace(/(\d)[lI](?=\d)/g, '$11')
    // "VNĐ" bị tách
    .replace(/\bV\s?N\s?[DĐ]\b/gi, 'VND')
    .replace(/[ \t]{2,}/g, '  ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/* ---------------- lấy chữ từ bộ nhớ tạm ---------------- */
export async function readClipboard() {
  try {
    if (navigator.clipboard?.readText) {
      const t = await navigator.clipboard.readText();
      if (t?.trim()) return t;
    }
  } catch { /* Safari chặn nếu không do người dùng bấm trực tiếp */ }
  return null;
}

/** Lấy ảnh từ sự kiện dán (máy tính) */
export function imageFromPaste(e) {
  const items = e.clipboardData?.items || [];
  for (const it of items) {
    if (it.type?.startsWith('image/')) return it.getAsFile();
  }
  return null;
}
