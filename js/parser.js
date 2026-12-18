/* ============================================================
   parser.js — bóc tách giao dịch từ text (OCR ảnh chụp màn hình,
   SMS biến động số dư, thông báo app ngân hàng, dán tay...)

   Trả về: { amount, direction, ts, content, bank, counterparty,
             account, balance, fee, confidence, raw, warnings[] }
   ============================================================ */

import { noDia, parseAmount, hashStr } from './util.js';

/* ---------------- nhận diện ngân hàng / ví ---------------- */
const BANKS = [
  ['Vietcombank', ['vietcombank', 'vcb', 'joint stock commercial bank for foreign trade']],
  ['Techcombank', ['techcombank', 'tcb', 'tcombank']],
  ['MB Bank',     ['mbbank', 'mb bank', 'quan doi', 'military commercial']],
  ['BIDV',        ['bidv', 'dau tu va phat trien']],
  ['VietinBank',  ['vietinbank', 'viettinbank', 'cong thuong', 'ctg']],
  ['Agribank',    ['agribank', 'nong nghiep va phat trien nong thon']],
  ['ACB',         ['acb', 'a chau']],
  ['TPBank',      ['tpbank', 'tien phong bank']],
  ['VPBank',      ['vpbank', 'viet nam thinh vuong']],
  ['Sacombank',   ['sacombank', 'sai gon thuong tin']],
  ['VIB',         ['vib ', 'quoc te viet nam']],
  ['SHB',         ['shb', 'sai gon ha noi']],
  ['HDBank',      ['hdbank', 'hd bank']],
  ['OCB',         ['ocb', 'phuong dong']],
  ['MSB',         ['msb', 'hang hai']],
  ['SeABank',     ['seabank', 'sea bank']],
  ['Eximbank',    ['eximbank', 'xuat nhap khau']],
  ['Nam A Bank',  ['nam a bank', 'namabank']],
  ['BVBank',      ['bvbank', 'ban viet']],
  ['LPBank',      ['lpbank', 'lienvietpostbank', 'buu dien lien viet']],
  ['Cake',        ['cake by vpbank', 'cake']],
  ['Timo',        ['timo']],
  ['MoMo',        ['momo', 'vi momo', 'm_service']],
  ['ZaloPay',     ['zalopay', 'zalo pay']],
  ['ViettelMoney',['viettel money', 'viettelpay', 'viettel pay']],
  ['VNPAY',       ['vnpay', 'vn pay', 'vnpayqr']],
  ['ShopeePay',   ['shopeepay', 'shopee pay', 'airpay']],
];

function detectBank(hay) {
  for (const [name, keys] of BANKS) {
    for (const k of keys) if (hay.includes(k)) return name;
  }
  return '';
}

/* ---------------- từ khoá ngữ cảnh ---------------- */
const RE_BALANCE = /(so du|sd\b|sodu|balance|available|kha dung|du no|han muc|so du cuoi|so du hien tai|tong tai san)/;
const RE_AMOUNT_HINT = /(so tien|sotien|amount|tong tien|thanh tien|gia tri gd|gia tri giao dich|tong cong|tong thanh toan|so tien chuyen|so tien nhan|gd:|giao dich:)/;
const RE_FEE = /(phi giao dich|phi chuyen tien|phi ck|phi dich vu|\bphi\b|fee|vat)/;
const RE_OUT = /(chuyen tien|chuyen khoan|thanh toan|tru tien|ghi no|da chi|chi tieu|rut tien|mua hang|da thanh toan|chuyen di|ban da chuyen|tra tien|nap tien|debit)/;
const RE_IN  = /(nhan tien|nhan duoc|ghi co|cong tien|tien vao|da nhan|credit|nhan ck|duoc chuyen|hoan tien)/;
const RE_SUCCESS = /(thanh cong|thành công|giao dich thanh cong|chuyen tien thanh cong|hoan tat|successful|success)/;

/* ---------------- tiện ích ---------------- */
const CURRENCY = String.raw`(?:vnd|vnđ|vnd\.|đ|d|₫)`;
const NUMTOKEN = String.raw`\d{1,3}(?:[.,\s]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;

function lines(text) {
  return String(text).replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
}

/* ---------------- số tiền: tìm + chấm điểm ---------------- */
function amountCandidates(text) {
  const out = [];
  const ls = lines(text);

  ls.forEach((line, li) => {
    const low = noDia(line);
    const ctxBalance = RE_BALANCE.test(low);
    const ctxHint    = RE_AMOUNT_HINT.test(low);
    const ctxFee     = RE_FEE.test(low) && !ctxHint;

    // a) số có đuôi tiền tệ:  -500.000 VND / 500,000đ / 1.200.000 ₫
    const reCur = new RegExp(String.raw`([+\-−–])?\s*(${NUMTOKEN})\s*${CURRENCY}\b`, 'gi');
    // b) số sau nhãn:  "Số tiền: 500.000" / "Số tiền  500 000"
    const reLbl = new RegExp(String.raw`(?:so tien|amount|tong tien|thanh tien|tong cong|gd)\s*[:\-]?\s*([+\-−–])?\s*(${NUMTOKEN})`, 'gi');
    // c) số đứng riêng có dấu phân cách nghìn (ảnh chụp màn hình app hay chỉ hiện "500.000")
    const reBare = new RegExp(String.raw`(?:^|[^\d.,])([+\-−–])?\s*(\d{1,3}(?:[.,]\d{3})+)(?![\d.,])`, 'g');

    const push = (sign, numStr, bonus) => {
      const value = parseAmount(numStr);
      if (!isFinite(value) || value === 0) return;
      let score = bonus;
      if (ctxHint)    score += 5;
      if (ctxBalance) score -= 9;
      if (ctxFee)     score -= 7;
      if (sign)       score += 3;
      if (value >= 1000) score += 2;
      if (value < 1000)  score -= 4;
      if (value > 2e9)   score -= 3;      // nhiều khả năng là số tài khoản bị đọc nhầm
      if (li === 0)      score += 1;
      out.push({
        value: Math.abs(value),
        sign: /[\-−–]/.test(sign || '') ? -1 : (sign === '+' ? 1 : 0),
        score, line, lineIndex: li, isFee: ctxFee, isBalance: ctxBalance,
      });
    };

    for (const m of line.matchAll(reCur))  push(m[1], m[2], 6);
    for (const m of low.matchAll(reLbl))   push(m[1], m[2], 7);
    for (const m of line.matchAll(reBare)) push(m[1], m[2], 1);
  });

  // gộp trùng (cùng giá trị trên cùng dòng) — giữ điểm cao nhất
  const seen = new Map();
  for (const c of out) {
    const k = c.lineIndex + '|' + c.value;
    const prev = seen.get(k);
    if (!prev || c.score > prev.score) seen.set(k, { ...c, sign: c.sign || prev?.sign || 0 });
  }
  return [...seen.values()].sort((a, b) => b.score - a.score || b.value - a.value);
}

/* ---------------- ngày giờ ---------------- */
function parseDate(text) {
  const raw = String(text);
  const now = new Date();
  const yFix = y => (y < 100 ? 2000 + y : y);
  const mk = (y, mo, d, h = 0, mi = 0) => {
    const dt = new Date(yFix(y), mo - 1, d, h, mi, 0, 0);
    if (isNaN(dt) || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    // ngày trong tương lai xa -> OCR sai, bỏ
    if (dt.getTime() - Date.now() > 36e5 * 48) return null;
    if (dt.getFullYear() < 2000) return null;
    return dt;
  };

  // 19/12/2026 10:23  |  19-12-26 10:23:45  |  10:23 19/12/2026
  let m = raw.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})(?:[^\d]{1,6}(\d{1,2}):(\d{2}))?/);
  if (m) {
    const d = mk(+m[3], +m[2], +m[1], +(m[4] || 0), +(m[5] || 0));
    if (d) return d;
  }
  m = raw.match(/(\d{1,2}):(\d{2})(?::\d{2})?[^\d]{1,6}(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (m) {
    const d = mk(+m[5], +m[4], +m[3], +m[1], +m[2]);
    if (d) return d;
  }
  // 2026-12-19
  m = raw.match(/(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?/);
  if (m) {
    const d = mk(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0));
    if (d) return d;
  }
  // "19 tháng 12, 2026" / "19 thang 12 2026"
  m = noDia(raw).match(/(\d{1,2})\s*thang\s*(\d{1,2})(?:\s*,?\s*(\d{4}))?/);
  if (m) {
    const d = mk(+(m[3] || now.getFullYear()), +m[2], +m[1]);
    if (d) return d;
  }
  // chỉ có giờ -> hôm nay
  m = raw.match(/\b(\d{1,2}):(\d{2})\b/);
  if (m && +m[1] <= 23) {
    const d = new Date(now); d.setHours(+m[1], +m[2], 0, 0);
    if (d.getTime() - Date.now() < 36e5) return d;
  }
  return null;
}

/* ---------------- nội dung chuyển khoản ---------------- */
const CONTENT_LABELS = [
  'noi dung chuyen khoan', 'noi dung giao dich', 'noi dung ck', 'noi dung', 'nd ck', 'nd', 'mo ta', 'dien giai',
  'chi tiet giao dich', 'chi tiet', 'ghi chu', 'message', 'description', 'remark', 'content', 'loi nhan',
];

function extractContent(text) {
  const ls = lines(text);
  for (let i = 0; i < ls.length; i++) {
    const low = noDia(ls[i]);
    for (const lab of CONTENT_LABELS) {
      // nhãn + ':' trên cùng dòng
      const re = new RegExp(`(^|[^a-z])${lab}\\s*[:：]\\s*(.+)$`);
      const m = low.match(re);
      if (m && m[2]?.trim().length > 1) {
        const start = ls[i].length - m[2].length;
        return ls[i].slice(start).trim();
      }
      // nhãn đứng riêng một dòng -> lấy dòng kế tiếp
      if (low.replace(/[:：\s]/g, '') === lab.replace(/\s/g, '') && ls[i + 1]) {
        return ls[i + 1].trim();
      }
    }
  }
  // kiểu SMS Vietcombank: "...Ref 123.ND Chuyen tien an trua"
  let m = String(text).match(/\.\s*ND\s+(.+)$/im);
  if (m) return m[1].trim();
  // kiểu MB: "|ND: xxx" hoặc cuối chuỗi sau dấu |
  m = String(text).match(/\|\s*(?:ND|Noi dung)\s*[:]?\s*([^|]+)/i);
  if (m) return m[1].trim();
  return '';
}

/* ---------------- người nhận / đối tác ---------------- */
const PARTY_LABELS = [
  'nguoi nhan', 'nguoi huong thu', 'nguoi thu huong', 'tai khoan nhan', 'den tai khoan', 'tk nhan',
  'chuyen den', 'nguoi gui', 'tu nguoi', 'den', 'toi', 'to', 'from', 'ben nhan', 'ten nguoi nhan',
  'tai khoan thu huong', 'nha cung cap', 'merchant', 'cua hang',
];
function extractParty(text) {
  const ls = lines(text);
  for (let i = 0; i < ls.length; i++) {
    const low = noDia(ls[i]);
    for (const lab of PARTY_LABELS) {
      const m = low.match(new RegExp(`(^|[^a-z])${lab}\\s*[:：]\\s*(.+)$`));
      if (m && m[2]?.trim().length > 2) {
        const start = ls[i].length - m[2].length;
        return ls[i].slice(start).trim().replace(/\s{2,}/g, ' ');
      }
      if (low.replace(/[:：\s]/g, '') === lab.replace(/\s/g, '') && ls[i + 1]) {
        const nx = ls[i + 1].trim();
        if (nx.length > 2 && !/^\d+$/.test(nx)) return nx;
      }
    }
  }
  // dòng toàn CHỮ HOA không dấu, 2+ từ -> rất có thể là tên người nhận
  for (const l of ls) {
    const t = l.trim();
    if (/^[A-ZÀ-Ỹ][A-ZÀ-Ỹ\s.]{5,40}$/.test(t) && t.split(/\s+/).length >= 2
        && !/(NGAN HANG|THANH CONG|CHUYEN TIEN|GIAO DICH|SO TIEN|SO DU|VIETCOMBANK|TECHCOMBANK)/.test(t)) {
      return t;
    }
  }
  return '';
}

/* ---------------- số tài khoản ---------------- */
function extractAccount(text) {
  const m = String(text).match(/(?:tk|stk|tai khoan|account|so tk|a\/c)\s*[:#]?\s*((?:\d[\d\s.*xX]{6,22}\d))/i);
  if (m) return m[1].replace(/[\s.]/g, '');
  const m2 = String(text).match(/\b(\d{9,19})\b/);
  return m2 ? m2[1] : '';
}

/* ---------------- phân tích 1 bản ghi ---------------- */
export function parseOne(text, opts = {}) {
  const raw = String(text || '').trim();
  const warnings = [];
  if (!raw) return null;

  const hay = noDia(raw).replace(/\s+/g, ' ');
  const cands = amountCandidates(raw);
  const real = cands.filter(c => !c.isBalance);
  const best = real[0] || cands[0] || null;

  if (!best) return null;

  // phí giao dịch (nếu có dòng riêng)
  const feeC = cands.find(c => c.isFee && c.value !== best.value);
  const balanceC = cands.find(c => c.isBalance);

  // hướng tiền
  let direction = 'expense';
  if (best.sign === 1) direction = 'income';
  else if (best.sign === -1) direction = 'expense';
  else {
    const iIn = hay.search(RE_IN), iOut = hay.search(RE_OUT);
    if (iIn >= 0 && (iOut < 0 || iIn < iOut)) direction = 'income';
    else if (iOut >= 0) direction = 'expense';
    else warnings.push('Không rõ tiền ra hay tiền vào — mặc định là khoản CHI.');
  }

  const dt = parseDate(raw);
  if (!dt) warnings.push('Không đọc được ngày giao dịch — dùng thời điểm hiện tại.');

  const content = extractContent(raw);
  const party   = extractParty(raw);
  const bank    = detectBank(hay) || (opts.bank || '');

  // độ tin cậy 0..1
  let conf = 0.32;
  if (best.score >= 10) conf += 0.26; else if (best.score >= 6) conf += 0.16;
  if (best.sign !== 0) conf += 0.1;
  if (dt) conf += 0.14;
  if (content) conf += 0.12;
  if (bank) conf += 0.06;
  if (RE_SUCCESS.test(hay)) conf += 0.06;
  conf = Math.max(0, Math.min(1, conf));

  const ts = dt ? dt.getTime() : Date.now();
  // Ghi chú ưu tiên: nội dung CK > tên đối tác
  const note = content || party || '';

  // Văn bản dùng để đoán hạng mục khi không có nội dung CK rõ ràng:
  // bỏ các dòng "số dư", "phí", để không bị đoán nhầm sang hạng mục Phí.
  const searchText = lines(raw)
    .filter(l => { const lo = noDia(l); return !RE_BALANCE.test(lo) && !RE_FEE.test(lo); })
    .join(' · ');

  return {
    searchText,
    amount: best.value,
    direction,
    ts,
    content,
    counterparty: party,
    note,
    bank,
    account: extractAccount(raw),
    balance: balanceC ? balanceC.value : null,
    fee: feeC ? feeC.value : 0,
    confidence: Number(conf.toFixed(2)),
    warnings,
    raw,
    hash: hashStr(`${best.value}|${direction}|${new Date(ts).toISOString().slice(0, 16)}|${noDia(note).slice(0, 40)}`),
    // các số tiền khác để người dùng chọn lại nếu máy đoán sai
    altAmounts: [...new Set(cands.map(c => c.value))].filter(v => v !== best.value).slice(0, 6),
  };
}

/* ---------------- phân tích nhiều bản ghi (ảnh sao kê) ---------------- */

/** Bỏ ngày, số tiền, mã GD khỏi một dòng sao kê -> còn lại phần mô tả */
function stripToText(line) {
  return String(line)
    .replace(/\d{1,2}[\/\-.]\d{1,2}([\/\-.]\d{2,4})?/g, ' ')
    .replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ')
    .replace(new RegExp(String.raw`[+\-−–]?\s*(${NUMTOKEN})\s*${CURRENCY}?\b`, 'gi'), ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Một dòng "giống giao dịch" khi có cả số tiền lẫn dấu/ngày */
function looksLikeRow(line) {
  const low = noDia(line);
  if (RE_BALANCE.test(low)) return false;
  const hasAmt = new RegExp(String.raw`(${NUMTOKEN})\s*${CURRENCY}\b|[+\-−–]\s*\d{1,3}(?:[.,]\d{3})+`, 'i').test(line);
  const hasDate = /\d{1,2}[\/\-.]\d{1,2}([\/\-.]\d{2,4})?/.test(line);
  const hasSign = /[+\-−–]\s*\d/.test(line);
  return hasAmt && (hasDate || hasSign);
}

/**
 * Bóc tách mọi giao dịch có trong text.
 * - Ảnh chụp 1 biên lai  -> 1 giao dịch
 * - Ảnh chụp sao kê/lịch sử -> nhiều giao dịch
 */
export function parseAll(text, opts = {}) {
  const raw = String(text || '');
  if (!raw.trim()) return [];

  const ls = lines(raw);
  const rowIdx = ls.map((l, i) => looksLikeRow(l) ? i : -1).filter(i => i >= 0);

  // Nhiều dòng dạng bảng -> mỗi dòng là một giao dịch.
  // Số tiền CHỈ lấy trong chính dòng đó; ngày có thể thừa hưởng từ dòng tiêu đề phía trên.
  if (rowIdx.length >= 3) {
    const out = [];
    let lastDate = null;
    for (let i = 0; i < ls.length; i++) {
      const dOnLine = parseDate(ls[i]);
      if (dOnLine) lastDate = dOnLine;
      if (!looksLikeRow(ls[i])) continue;

      const p = parseOne(ls[i], opts);
      if (!p || !(p.amount > 0)) continue;

      if (!dOnLine && lastDate) p.ts = lastDate.getTime();
      if (!p.content) {
        const txt = stripToText(ls[i]);
        if (txt.length > 2) { p.content = txt; p.note = txt; p.searchText = txt; }
      }
      p.hash = hashStr(`${p.amount}|${p.direction}|${new Date(p.ts).toISOString().slice(0, 16)}|${noDia(p.note).slice(0, 40)}`);
      out.push(p);
    }
    const seen = new Set();
    const uniq = out.filter(p => (seen.has(p.hash) ? false : (seen.add(p.hash), true)));
    if (uniq.length >= 2) return uniq.map(p => ({ ...p, multi: true }));
  }

  const one = parseOne(raw, opts);
  return one ? [one] : [];
}

/* ---------------- deep link từ iOS Shortcuts ---------------- */
/**
 * Hỗ trợ:  #add?t=<text đã OCR>
 *          #add?amount=500000&note=An%20trua&date=2026-12-19T12:00&type=expense
 */
export function parseDeepLink(hash) {
  const h = String(hash || '').replace(/^#/, '');
  if (!h.startsWith('add')) return null;
  const qs = new URLSearchParams(h.slice(h.indexOf('?') + 1));
  if (!h.includes('?')) return null;

  const t = qs.get('t') || qs.get('text') || qs.get('ocr');
  if (t && t.trim()) return { kind: 'text', text: t, source: qs.get('src') || 'shortcut' };

  const amount = parseAmount(qs.get('amount') || qs.get('a') || '');
  if (!isFinite(amount) || amount === 0) return null;
  const d = qs.get('date') ? new Date(qs.get('date')) : new Date();
  return {
    kind: 'fields',
    source: qs.get('src') || 'shortcut',
    draft: {
      amount: Math.abs(amount),
      direction: (qs.get('type') || qs.get('dir') || 'expense').startsWith('in') ? 'income' : 'expense',
      ts: isNaN(d) ? Date.now() : d.getTime(),
      note: qs.get('note') || qs.get('n') || '',
      content: qs.get('note') || qs.get('n') || '',
      counterparty: qs.get('to') || '',
      bank: qs.get('bank') || '',
      account: '', balance: null, fee: 0,
      confidence: 0.95, warnings: [], raw: h, altAmounts: [],
      hash: hashStr(h + Date.now()),
    },
  };
}

export const _internals = { amountCandidates, parseDate, extractContent, extractParty, detectBank };
