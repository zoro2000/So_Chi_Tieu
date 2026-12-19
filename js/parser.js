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
const RE_OUT = /(chuyen tien|chuyen khoan|thanh toan|tru tien|ghi no|da chi|chi tieu|rut tien|mua hang|da thanh toan|chuyen di|ban da chuyen|tra tien|nap tien|debit|don hang|don mua|dat hang|dat mua|da mua)/;
const RE_IN  = /(nhan tien|nhan duoc|ghi co|cong tien|tien vao|da nhan|credit|nhan ck|duoc chuyen|hoan tien)/;

/* "Trả hàng/Hoàn tiền", "Gửi yêu cầu hoàn tiền" là NÚT BẤM mời bạn đi đòi tiền,
   không phải tiền đã về tài khoản. Nếu để nguyên, RE_IN sẽ thấy "hoan tien"
   và lật cả đơn hàng thành khoản THU. Bỏ các cụm này trước khi đoán hướng tiền. */
const RE_REFUND_BTN = /(gui )?yeu cau (tra hang\s*\/?\s*)?hoan tien|tra hang\s*\/\s*hoan tien|hoan tien\s*\/\s*tra hang/g;
const RE_SUCCESS = /(thanh cong|thành công|giao dich thanh cong|chuyen tien thanh cong|hoan tat|successful|success)/;

/* Quảng cáo / mời chào trong ảnh chụp màn hình app ngân hàng, ví điện tử.
   Đây là nguồn sai số tiền phổ biến nhất: banner "Nhận tới 5.000.000đ"
   nằm ngay dưới biên lai và trông y hệt một số tiền thật. */
const RE_PROMO = /(nhan toi|nhan ngay|len toi|len den|toi da|giam toi|giam den|tang toi|tang den|uu dai|khuyen mai|mien lai|tra gop|vay nhanh|vay ngay|lai suat|han muc|vi tra sau|tieu truoc|mo the|mo tai khoan|dang ky ngay|trung thuong|qua tang|voucher|hoan tien toi|hoan den|dac quyen|combo|goi hoi vien)/;

/* Dòng mở đầu phần chân trang: mọi thứ từ đây trở xuống là nút bấm và
   quảng cáo, không còn thuộc về giao dịch nữa. */
const RE_FOOTER = /^(xem chi tiet|xem them|ve trang chu|trang chu|tiep tuc|chia se|luu anh|tai bien lai|quay lai|danh gia|dong y|xong|ban can ho tro|ban co can|gui yeu cau|yeu cau tra hang|tra hang\s*\/|mua lai|mua them|lien he (nguoi ban|shop|nguoi gui)|chat voi|theo doi don)/;

/**
 * Vị trí dòng bắt đầu phần chân trang, hoặc -1.
 * Bỏ qua 3 dòng đầu để không nhầm với thanh thông báo ở đỉnh màn hình.
 */
function footerIndex(lowLines) {
  for (let i = 3; i < lowLines.length; i++) {
    if (RE_FOOTER.test(lowLines[i])) return i;
  }
  return -1;
}

/* ---------------- tiện ích ---------------- */
const CURRENCY = String.raw`(?:vnd|vnđ|vnd\.|đ|d|₫)`;
/* KHÔNG dùng \b sau CURRENCY: 'đ' và '₫' không phải ký tự \w nên \b không
   bao giờ thành lập ở cuối chuỗi — "250.000đ" sẽ trượt. Dùng lookahead
   "không phải chữ/số" (cần cờ u). */
const NOT_WORD = String.raw`(?![\p{L}\p{N}])`;
const NUMTOKEN = String.raw`\d{1,3}(?:[.,\s]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;

function lines(text) {
  return String(text).replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
}

/* ---------------- số tiền: tìm + chấm điểm ---------------- */
function amountCandidates(text) {
  const out = [];
  const ls = lines(text);
  const lows = ls.map(noDia);
  const fIdx = footerIndex(lows);

  ls.forEach((line, li) => {
    const low  = lows[li];
    const prev = lows[li - 1] || '';
    const next = lows[li + 1] || '';

    const ctxBalance = RE_BALANCE.test(low);
    const ctxHint    = RE_AMOUNT_HINT.test(low);
    const ctxFee     = RE_FEE.test(low) && !ctxHint;
    const ctxPromo   = RE_PROMO.test(low);

    /* Ảnh chụp màn hình hay tách nhãn và giá trị thành hai dòng riêng
       ("Nhận tới" / "5.000.000đ"), nên phải xét cả dòng kề. */
    const nearBalance = RE_BALANCE.test(prev) || RE_BALANCE.test(next);
    const nearPromo   = RE_PROMO.test(prev)   || RE_PROMO.test(next);
    const nearHint    = RE_AMOUNT_HINT.test(prev) || RE_AMOUNT_HINT.test(next);
    const afterOk     = RE_SUCCESS.test(prev);      // "Chuyển tiền thành công" rồi tới số tiền
    const inFooter    = fIdx >= 0 && li >= fIdx;

    // a) số có đuôi tiền tệ:  -500.000 VND / 500,000đ / 1.200.000 ₫
    const reCur = new RegExp(String.raw`([+\-−–])?\s*(${NUMTOKEN})\s*${CURRENCY}${NOT_WORD}`, 'giu');
    // b) số sau nhãn:  "Số tiền: 500.000" / "Số tiền  500 000"
    const reLbl = new RegExp(String.raw`(?:so tien|amount|tong tien|thanh tien|tong cong|gd)\s*[:\-]?\s*([+\-−–])?\s*(${NUMTOKEN})`, 'gi');
    // c) số đứng riêng có dấu phân cách nghìn (ảnh chụp màn hình app hay chỉ hiện "500.000")
    const reBare = new RegExp(String.raw`(?:^|[^\d.,])([+\-−–])?\s*(\d{1,3}(?:[.,]\d{3})+)(?![\d.,])`, 'g');

    const push = (sign, numStr, bonus, pos) => {
      const value = parseAmount(numStr);
      if (!isFinite(value) || value === 0) return;
      let score = bonus;
      if (ctxHint)         score += 5;
      else if (nearHint)   score += 3;
      if (ctxBalance)      score -= 9;
      else if (nearBalance) score -= 6;
      if (ctxFee)          score -= 7;
      if (ctxPromo)        score -= 10;
      else if (nearPromo)  score -= 8;
      if (inFooter)        score -= 5;
      if (afterOk)         score += 5;
      if (sign)       score += 3;
      if (value >= 1000) score += 2;
      if (value < 1000)  score -= 4;
      if (value > 2e9)   score -= 3;      // nhiều khả năng là số tài khoản bị đọc nhầm
      if (li === 0)      score += 1;
      out.push({
        value: Math.abs(value),
        sign: /[\-−–]/.test(sign || '') ? -1 : (sign === '+' ? 1 : 0),
        score, line, lineIndex: li, pos: pos || 0,
        isFee: ctxFee, isBalance: ctxBalance, isPromo: ctxPromo || nearPromo || inFooter,
      });
    };

    for (const m of line.matchAll(reCur))  push(m[1], m[2], 6, m.index);
    for (const m of low.matchAll(reLbl))   push(m[1], m[2], 7, m.index);
    for (const m of line.matchAll(reBare)) push(m[1], m[2], 1, m.index);
  });

  // gộp trùng (cùng giá trị trên cùng dòng) — giữ điểm cao nhất
  const seen = new Map();
  for (const c of out) {
    const k = c.lineIndex + '|' + c.value;
    const prev = seen.get(k);
    if (!prev || c.score > prev.score) {
      seen.set(k, { ...c, sign: c.sign || prev?.sign || 0, pos: Math.min(c.pos, prev?.pos ?? c.pos) });
    }
  }
  /* Hoà điểm thì lấy số XUẤT HIỆN TRƯỚC, không lấy số lớn nhất: trên biên lai
     số tiền giao dịch luôn nằm trên, quảng cáo nằm dưới. */
  return [...seen.values()].sort(
    (a, b) => b.score - a.score || a.lineIndex - b.lineIndex || a.pos - b.pos);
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

/* Mọi nhãn hay gặp trên biên lai — dùng để nhận ra ảnh chụp kiểu hai cột */
const ALL_LABELS = [
  ...CONTENT_LABELS,
  'nguoi nhan', 'ten nguoi nhan', 'nguoi huong thu', 'nguoi thu huong', 'tai khoan nhan',
  'den tai khoan', 'tk nhan', 'ben nhan', 'nguoi gui', 'nguoi chuyen', 'tai khoan nguon',
  'tai khoan thu huong', 'nha cung cap', 'cua hang', 'merchant',
  'so tien', 'thoi gian', 'ngay giao dich', 'ngay', 'ma giao dich', 'ma gd', 'ma tham chieu',
  'ngan hang nhan', 'ngan hang', 'tai khoan', 'phi giao dich', 'phi', 'loai giao dich',
  'hinh thuc', 'trang thai', 'so du',
];

const flat = (x) => x.replace(/[:：\s]/g, '');

/** Dòng chỉ có mỗi cái nhãn, không kèm giá trị */
function isLabelOnly(low) {
  const t = flat(low);
  return !!t && ALL_LABELS.some(l => flat(l) === t);
}

/** Dòng mở đầu bằng "nhãn:" rồi mới tới giá trị */
function startsWithLabel(low) {
  return ALL_LABELS.some(l => new RegExp('^' + l + '\\s*[:：]').test(low));
}

const RE_HAS_MONEY = new RegExp(String.raw`\d[\d.,]*\s*(?:vnd|vnđ|đ|₫)\b`, 'i');

/**
 * Ảnh chụp màn hình app hay xếp TOÀN BỘ nhãn ở cột trái rồi mới tới toàn bộ
 * giá trị ở cột phải, nên OCR đọc ra một khối nhãn liền nhau rồi một khối giá
 * trị — ghép "nhãn + dòng kế tiếp" sẽ sai hoàn toàn.
 * Khi gặp kiểu đó, lấy dòng chữ tự do dài nhất (trước phần chân trang) làm
 * nội dung chuyển khoản.
 */
function freeTextLine(ls, lows, fIdx) {
  let best = '';
  const end = fIdx >= 0 ? fIdx : ls.length;
  for (let i = 0; i < end; i++) {
    const t = ls[i].replace(/^[•▪●\-*\s]+/, '').trim();
    const low = lows[i];
    if (t.length < 10) continue;
    if (t.split(/\s+/).length < 3) continue;
    if (isLabelOnly(low) || startsWithLabel(low)) continue;
    if (RE_BALANCE.test(low) || RE_FEE.test(low) || RE_PROMO.test(low)) continue;
    if (RE_SUCCESS.test(low)) continue;          // tiêu đề "Chuyển tiền thành công"
    if (RE_HAS_MONEY.test(t)) continue;
    if (!/[a-zà-ỹ]/.test(t)) continue;           // TOÀN CHỮ HOA -> là tên người, không phải nội dung
    if (t.length > best.length) best = t;
  }
  return best;
}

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
      // nhãn đứng riêng một dòng -> lấy dòng kế tiếp,
      // TRỪ KHI đang ở giữa một khối nhãn (ảnh chụp kiểu hai cột)
      if (flat(low) === flat(lab) && ls[i + 1] && !inLabelBlock(ls, i)) {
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

  // ảnh chụp kiểu hai cột -> lấy dòng chữ tự do dài nhất
  const lows = ls.map(noDia);
  if (ls.some((_, i) => inLabelBlock(ls, i))) return freeTextLine(ls, lows, footerIndex(lows));
  return '';
}

/** Dòng i là nhãn, và dòng ngay trên hoặc ngay dưới cũng là nhãn */
function inLabelBlock(ls, i) {
  if (!isLabelOnly(noDia(ls[i] || ''))) return false;
  return isLabelOnly(noDia(ls[i - 1] || '')) || isLabelOnly(noDia(ls[i + 1] || ''));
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
      if (flat(low) === flat(lab) && ls[i + 1] && !inLabelBlock(ls, i)) {
        const nx = ls[i + 1].trim();
        if (nx.length > 2 && !/^\d+$/.test(nx) && !isLabelOnly(noDia(nx))) return nx;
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

  /* Phần "sạch" của biên lai: bỏ chân trang (nút bấm), quảng cáo, dòng số dư
     và dòng phí. Trước đây chỉ số tiền mới biết tránh mấy dòng này, còn hướng
     tiền, ngày và việc đoán hạng mục vẫn đọc toàn bộ văn bản thô — nên một nút
     "Trả hàng/Hoàn tiền" ở cuối trang đơn hàng đủ để lật khoản CHI thành THU. */
  const rawLines = lines(raw);
  const rawLows  = rawLines.map(noDia);
  const fIdx     = footerIndex(rawLows);
  const sachIdx  = rawLines
    .map((l, i) => i)
    .filter(i => (fIdx < 0 || i < fIdx)
              && !RE_BALANCE.test(rawLows[i])
              && !RE_FEE.test(rawLows[i])
              && !RE_PROMO.test(rawLows[i]));
  const searchText = sachIdx.map(i => rawLines[i]).join(' · ');
  const haySach = sachIdx.map(i => rawLows[i]).join(' · ').replace(/\s+/g, ' ');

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
    // bỏ nút "Trả hàng/Hoàn tiền" đi đã, nó là lời mời đòi tiền chứ không phải tiền về
    const hayDir = (haySach || hay).replace(RE_REFUND_BTN, ' ');
    const iIn = hayDir.search(RE_IN), iOut = hayDir.search(RE_OUT);
    if (iIn >= 0 && (iOut < 0 || iIn < iOut)) direction = 'income';
    else if (iOut >= 0) direction = 'expense';
    else warnings.push('Không rõ tiền ra hay tiền vào — mặc định là khoản CHI.');
  }

  /* Ngày cũng đọc ở phần sạch trước: banner "nhận Voucher ... sau ngày 14-12-2026"
     đứng trên cùng, nếu quét cả văn bản thô thì ngày quảng cáo sẽ thắng ngày thật. */
  const dt = parseDate(sachIdx.map(i => rawLines[i]).join('\n')) || parseDate(raw);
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

  /* Có số tiền khác GIỐNG HỆT về mọi dấu hiệu (không phải số dư, không phải
     phí, không phải quảng cáo, cùng có hay cùng không có dấu +/-) mà điểm lại
     bám sát -> không chắc đâu mới là khoản thật. Hạ độ tin cậy xuống dưới
     ngưỡng tự ghi để app hỏi lại người dùng.
     Số dư hay quảng cáo thì đã bị loại bằng ngữ cảnh rồi, không tính là mập mờ. */
  const sameClass = (a, b) =>
    !!a.isBalance === !!b.isBalance &&
    !!a.isFee     === !!b.isFee &&
    !!a.isPromo   === !!b.isPromo &&
    (a.sign === 0) === (b.sign === 0);
  const runnerUp = best ? cands.find(c => c.value !== best.value && sameClass(best, c)) : null;
  if (best && runnerUp && best.score - runnerUp.score <= 3) {
    conf -= 0.25;
    warnings.push(`Có số tiền khác cũng giống khoản thật: ${runnerUp.value.toLocaleString('vi-VN')} ₫`);
  }

  conf = Math.max(0, Math.min(1, conf));

  const ts = dt ? dt.getTime() : Date.now();
  // Ghi chú ưu tiên: nội dung CK > tên đối tác
  const note = content || party || '';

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
    .replace(new RegExp(String.raw`[+\-−–]?\s*(${NUMTOKEN})\s*${CURRENCY}?${NOT_WORD}`, 'giu'), ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/* Ngày THẬT trong một dòng, không phải mấy chữ số nằm sẵn trong số tiền.
   Mẫu cũ /\d{1,2}[\/\-.]\d{1,2}/ khớp cả "0.00" bên trong "50.000", khiến
   một biên lai mua hàng bị tưởng là ảnh sao kê rồi tách thành nhiều giao dịch.
   Ở đây: ngày phải 1–31, tháng 1–12, và hai đầu không được dính chữ số. */
const RE_DATE_ROW = /(^|[^\d.,])(0?[1-9]|[12]\d|3[01])[\/\-.](0?[1-9]|1[0-2])(?:[\/\-.](\d{2}|\d{4}))?(?!\d)/;

/* Dấu +/- của số tiền, không phải dấu gạch nối giữa ngày và năm ("14-12-2026") */
const RE_SIGN_ROW = /(^|[^\d])[+\-−–]\s*\d/;

/** Một dòng "giống giao dịch" khi có cả số tiền lẫn dấu/ngày */
function looksLikeRow(line) {
  const low = noDia(line);
  // số dư, quảng cáo và nút bấm chân trang không bao giờ là một dòng sao kê
  if (RE_BALANCE.test(low) || RE_PROMO.test(low) || RE_FOOTER.test(low)) return false;
  const hasAmt = new RegExp(String.raw`(${NUMTOKEN})\s*${CURRENCY}${NOT_WORD}|[+\-−–]\s*\d{1,3}(?:[.,]\d{3})+`, 'iu').test(line);
  return hasAmt && (RE_DATE_ROW.test(line) || RE_SIGN_ROW.test(line));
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
