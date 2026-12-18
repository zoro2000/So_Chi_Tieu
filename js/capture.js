/* ============================================================
   capture.js — các luồng "lấy biên lai vào sổ", dùng chung cho
   mọi màn hình:  ảnh  →  OCR  →  bóc tách  →  popup phân loại.

   Tách riêng khỏi views/scan.js để nút "Dán biên lai" / "Chọn ảnh"
   bấm được ngay từ Tổng quan, không phải đi qua thẻ Quét.
   ============================================================ */

import * as ocr from './ocr.js';
import { parseAll } from './parser.js';
import { reviewQueue, toast, progressOverlay } from './ui.js';
import * as store from './store.js';

/* ---------------- chọn ảnh ---------------- */
let _input = null;
function inputEl() {
  if (_input) return _input;
  _input = document.createElement('input');
  _input.type = 'file';
  _input.accept = 'image/*';
  _input.multiple = true;
  _input.hidden = true;
  document.body.appendChild(_input);
  return _input;
}

/**
 * Mở trình chọn ảnh của iOS. Ảnh chụp màn hình mới nhất luôn nằm đầu danh sách.
 * @returns {Promise<File[]>} rỗng nếu người dùng bấm Huỷ
 */
export function pickPhotos() {
  const inp = inputEl();
  inp.value = '';
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; cleanup(); resolve(v); } };
    const onChange = () => finish([...(inp.files || [])]);
    // iOS không báo sự kiện "huỷ"; khi cửa sổ lấy lại focus mà chưa có tệp thì coi như huỷ
    const onFocus = () => setTimeout(() => { if (!inp.files?.length) finish([]); }, 900);
    function cleanup() {
      inp.removeEventListener('change', onChange);
      window.removeEventListener('focus', onFocus);
    }
    inp.addEventListener('change', onChange, { once: true });
    setTimeout(() => window.addEventListener('focus', onFocus, { once: true }), 300);
    inp.click();
  });
}

/* ---------------- ảnh → chữ ---------------- */
/**
 * Đọc chữ từ một hoặc nhiều ảnh.
 * @returns {Promise<{text:string, canvas:HTMLCanvasElement|null}>}
 */
export async function ocrImages(files, { onProgress, lang = 'vie+eng' } = {}) {
  const texts = [];
  let canvas = null;
  for (let i = 0; i < files.length; i++) {
    const res = await ocr.recognize(files[i], {
      lang,
      onProgress: ({ pct, text }) => onProgress?.({
        pct: (i + pct) / files.length,
        text: files.length > 1 ? `Ảnh ${i + 1}/${files.length} — ${text}` : text,
      }),
    });
    texts.push(res.text);
    canvas = res.canvas || canvas;
  }
  return { text: texts.join('\n\n'), canvas };
}

/* ---------------- chữ → giao dịch ---------------- */
/**
 * Bóc tách rồi lần lượt hỏi hạng mục cho từng giao dịch tìm được.
 * @returns {Promise<{found:number, saved:number, skipped:number, dup:number}>}
 */
export async function reviewText(text, source = 'scan') {
  const found = parseAll(text);
  if (!found.length) return { found: 0, saved: 0, skipped: 0, dup: 0 };
  const res = await reviewQueue(found.map(f => ({ ...f, source })));
  return { found: found.length, ...res };
}

/** Câu thông báo gọn cho người dùng sau khi ghi xong */
export function resultMessage(r) {
  if (!r.found) return 'Không tìm thấy số tiền trong nội dung.';
  const parts = [];
  if (r.saved) parts.push(`đã lưu ${r.saved} giao dịch`);
  if (r.dup) parts.push(`bỏ ${r.dup} khoản đã ghi trước đó`);
  if (r.skipped) parts.push(`bỏ qua ${r.skipped}`);
  return parts.length ? 'Xong: ' + parts.join(', ') : 'Không lưu giao dịch nào';
}

/* ============================================================
   Hai luồng bấm-một-nút, dùng được từ bất kỳ màn hình nào
   ============================================================ */

/** 📋 Dán biên lai đã sao chép (Phím tắt iOS / Live Text) */
export async function pasteFlow(ctx) {
  const text = await ocr.readClipboard();
  if (!text || !text.trim()) {
    toast('Bộ nhớ tạm trống. Hãy chạy phím tắt chép biên lai trước, hoặc giữ vào ảnh → Sao chép văn bản.');
    ctx?.go?.('scan');
    return null;
  }
  const r = await reviewText(text, 'paste');
  if (!r.found) { toast('Không thấy số tiền trong nội dung đã chép.'); ctx?.go?.('scan'); return r; }
  toast(resultMessage(r));
  if (r.saved) ctx?.refresh?.();
  return r;
}

/** 🖼 Chọn ảnh chụp màn hình rồi tự đọc */
export async function photoFlow(ctx) {
  const files = await pickPhotos();
  if (!files.length) return null;

  const prog = progressOverlay('Đang đọc biên lai');
  let text = '';
  try {
    const res = await ocrImages(files, { onProgress: ({ pct, text: t }) => prog.set(pct, t) });
    text = res.text;
  } catch (err) {
    prog.close();
    console.error(err);
    toast('Không đọc được ảnh: ' + (err?.message || 'lỗi không rõ'));
    return null;
  }
  prog.close();

  const r = await reviewText(text, 'ocr');
  if (!r.found) {
    toast('Không thấy số tiền trong ảnh. Thử cách “Dán nội dung” ở thẻ Quét.');
    ctx?.go?.('scan');
    return r;
  }
  toast(resultMessage(r));
  if (r.saved) ctx?.refresh?.();
  return r;
}

/** Dùng cho deep link #add?t=… từ Phím tắt */
export async function handleIncomingText(text, source = 'shortcut') {
  const r = await reviewText(text, source);
  if (!r.found) toast('Không tìm thấy số tiền trong nội dung nhận được.');
  return r;
}

/** App đang chạy toàn màn hình (đã thêm vào Màn hình chính) chưa? */
export function isStandalone() {
  return window.navigator.standalone === true
      || window.matchMedia('(display-mode: standalone)').matches;
}


/* ============================================================
   Nhận biên lai do Phím tắt gửi lên Google (hộp thư đến)
   ============================================================ */

/** Ngưỡng tin cậy để được ghi thẳng, không hỏi lại */
const AUTO_MIN_CONFIDENCE = 0.7;

/**
 * Ghi thẳng vào sổ các đoạn văn bản nhận được.
 *  · đọc rõ + đoán được hạng mục  → ghi luôn, không làm phiền
 *  · còn lại                      → vẫn ghi nhưng để trống hạng mục,
 *                                   thẻ "chưa phân loại" ở Tổng quan sẽ hỏi sau
 * @returns {Promise<{saved:number, needCategory:number, dup:number, none:number}>}
 */
export async function ingestTexts(texts, { source = 'shortcut', autoSave = true } = {}) {
  const res = { saved: 0, needCategory: 0, dup: 0, none: 0 };
  const seen = new Set();

  for (const text of texts) {
    const found = parseAll(text);
    if (!found.length) { res.none++; continue; }

    for (const p of found) {
      if (p.hash && seen.has(p.hash)) { res.dup++; continue; }
      if (await store.findDuplicate(p.hash)) { res.dup++; continue; }
      if (p.hash) seen.add(p.hash);

      const g = store.guess(p);
      const confident = autoSave && !!g && (p.confidence ?? 0) >= AUTO_MIN_CONFIDENCE;

      await store.addTx({
        ...p,
        categoryId: confident ? g.categoryId : null,
        source,
      });
      res.saved++;
      if (!confident) res.needCategory++;
    }
  }
  return res;
}

/** Câu thông báo sau khi nhận hộp thư */
export function ingestMessage(r) {
  if (!r.saved) {
    if (r.dup) return `Hộp thư có ${r.dup} biên lai đã ghi trước đó.`;
    if (r.none) return 'Hộp thư có nội dung nhưng không tìm thấy số tiền.';
    return 'Hộp thư trống.';
  }
  const parts = [`đã ghi ${r.saved} giao dịch`];
  if (r.needCategory) parts.push(`${r.needCategory} khoản cần chọn hạng mục`);
  if (r.dup) parts.push(`bỏ ${r.dup} trùng`);
  return 'Từ phím tắt: ' + parts.join(', ');
}
