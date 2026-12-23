/* ============================================================
   util.js — tiện ích dùng chung
   ============================================================ */

export const MONTHS_VI = ['Th 1','Th 2','Th 3','Th 4','Th 5','Th 6','Th 7','Th 8','Th 9','Th 10','Th 11','Th 12'];
export const DOW_VI = ['Chủ nhật','Thứ hai','Thứ ba','Thứ tư','Thứ năm','Thứ sáu','Thứ bảy'];

/* ---------- id ---------- */
export function uid(prefix = 'id') {
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/* ---------- chuỗi ---------- */
const DIA = /[\u0300-\u036f]/g;
/** Bỏ dấu tiếng Việt + hạ chữ thường. "Chuyển Tiền Ăn Trưa" -> "chuyen tien an trua" */
export function noDia(s) {
  return String(s ?? '')
    .normalize('NFD').replace(DIA, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase();
}
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
export function titleCase(s) {
  return String(s ?? '').toLowerCase().replace(/(^|\s)\p{L}/gu, m => m.toUpperCase());
}
/** hash ổn định dùng để chống trùng giao dịch */
export function hashStr(s) {
  let h = 0x811c9dc5;
  const str = String(s);
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/* ---------- số tiền ---------- */
const NF = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const NF2 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const NF3 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 });

/** 1234567 -> "1.234.567" */
export const fmtNum = n => NF.format(Math.round(Number(n) || 0));
/** 1234567 -> "1.234.567 ₫" */
export const fmtVND = n => NF.format(Math.round(Number(n) || 0)) + ' ₫';
/**
 * Rút gọn cho trục biểu đồ / ô số liệu.
 *
 * Từ 1 triệu trở lên: chia cho một triệu, giữ TỐI ĐA 3 chữ số thập phân,
 * bỏ số 0 thừa ở đuôi. Tức là làm tròn tới 1.000 đồng.
 *     123.000.000 -> 123tr        1.231.000 -> 1,231tr
 *     123.420.000 -> 123,42tr     1.234.567 -> 1,235tr
 *
 * Bản cũ làm tròn tới 100.000đ (một chữ số thập phân), nên 2.251.000 và
 * 2.349.000 — chênh nhau 98.000đ — đều hiện là "2,3 tr". Trên một app ghi
 * tiền thì đó là nói sai, không phải viết gọn.
 *
 * Dưới 1 triệu vẫn dùng "N" (nghìn): cùng độ chính xác 1.000đ, mà ngắn hơn
 * hẳn so với "0,098tr".
 *
 * Không còn mốc "tỷ": 1 tỷ cũ hiện thành "1,2 tỷ" — sai số tới 50 TRIỆU.
 * Nay là "1.234,567tr", dài hơn nhưng nói đúng.
 */
export function fmtShort(n) {
  const v = Math.abs(Number(n) || 0);
  const sign = n < 0 ? '-' : '';
  if (v < 1e3) return sign + NF.format(Math.round(v));
  /* Làm tròn tới nghìn MỘT LẦN rồi mới quyết định đơn vị. Làm ngược lại thì
     999.999 rơi vào nhánh "N" và hiện ra "1.000N" — đúng số, đọc thì ngớ
     ngẩn, vì 1.000 nghìn chính là một triệu. */
  const nghin = Math.round(v / 1e3);
  if (nghin >= 1e3) return sign + NF3.format(nghin / 1e3) + 'tr';
  return sign + NF.format(nghin) + 'N';
}
export function fmtPct(n, digits = 0) {
  if (!isFinite(n)) return '—';
  return (n > 0 ? '+' : '') + n.toFixed(digits).replace('.', ',') + '%';
}

/**
 * Đọc số tiền từ chuỗi người Việt viết: "500.000", "500,000", "1.234.567,50",
 * "50k", "1,5tr", "2 triệu", "1tỷ".  Trả về số hoặc NaN.
 */
export function parseAmount(raw) {
  if (raw == null) return NaN;
  let s = noDia(String(raw)).trim();
  if (!s) return NaN;

  // bỏ ký hiệu tiền tệ
  s = s.replace(/\b(vnd|vnđ|dong|vn)\b/g, ' ').replace(/[₫]/g, ' ');

  // hệ số nhân hậu tố
  let mul = 1;
  const m = s.match(/([0-9][0-9.,\s]*)\s*(ty|ti|trieu|tr|nghin|ngan|ng|k|m|b)\b/);
  if (m) {
    const suf = m[2];
    if (suf === 'ty' || suf === 'ti' || suf === 'b') mul = 1e9;
    else if (suf === 'trieu' || suf === 'tr' || suf === 'm') mul = 1e6;
    else mul = 1e3;
    s = m[1];
  }

  // chỉ giữ số và dấu phân cách
  s = s.replace(/[^0-9.,-]/g, '');
  const neg = /^-/.test(s);
  s = s.replace(/-/g, '');
  if (!/[0-9]/.test(s)) return NaN;

  const dots = (s.match(/\./g) || []).length;
  const commas = (s.match(/,/g) || []).length;
  let out;

  if (dots && commas) {
    // dấu xuất hiện sau cùng là dấu thập phân
    const decSep = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    const thoSep = decSep === '.' ? ',' : '.';
    out = Number(s.split(thoSep).join('').replace(decSep, '.'));
  } else if (dots || commas) {
    const sep = dots ? '.' : ',';
    const parts = s.split(sep);
    const tail = parts[parts.length - 1];
    const isThousand = parts.length > 2 || (tail.length === 3 && !(mul > 1 && parts.length === 2));
    out = isThousand ? Number(parts.join('')) : Number(parts.join('.'));
  } else {
    out = Number(s);
  }
  if (!isFinite(out)) return NaN;
  out *= mul;
  return neg ? -out : out;
}

/* ---------- ngày tháng ---------- */
export const pad2 = n => String(n).padStart(2, '0');
export const dayKey   = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export const monthKey = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
export const yearKey  = d => String(d.getFullYear());
export const mkOf = dk => dk.slice(0, 7);
export const ykOf = dk => dk.slice(0, 4);

export function monthLabel(mk, long = false) {
  const [y, m] = mk.split('-');
  return long ? `Tháng ${Number(m)}/${y}` : `${MONTHS_VI[Number(m) - 1]}/${String(y).slice(2)}`;
}
export function dayLabel(dk) {
  const d = new Date(dk + 'T00:00:00');
  const today = dayKey(new Date());
  if (dk === today) return 'Hôm nay';
  const yd = new Date(); yd.setDate(yd.getDate() - 1);
  if (dk === dayKey(yd)) return 'Hôm qua';
  return `${DOW_VI[d.getDay()]}, ${d.getDate()}/${d.getMonth() + 1}`;
}
export function addMonths(mk, delta) {
  const [y, m] = mk.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return monthKey(d);
}
/** danh sách n tháng kết thúc tại mk (bao gồm mk) */
export function monthRange(mk, n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(addMonths(mk, -i));
  return out;
}
export const daysInMonth = mk => {
  const [y, m] = mk.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};
export function fmtDateTime(ts) {
  const d = new Date(ts);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
/** cho <input type="datetime-local"> */
export function toLocalInput(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/* ---------- gom nhóm ---------- */
export function groupBy(arr, keyFn) {
  const m = new Map();
  for (const it of arr) {
    const k = keyFn(it);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(it);
  }
  return m;
}
export const sum = (arr, f = x => x) => arr.reduce((a, b) => a + (Number(f(b)) || 0), 0);

/* ---------- DOM ---------- */
export const $  = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
export function debounce(fn, ms = 250) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
export function haptic(ms = 8) { try { navigator.vibrate?.(ms); } catch {} }

/* ---------- tải file ---------- */
export function download(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
