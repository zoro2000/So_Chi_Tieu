/**
 * ============================================================
 *  Sổ Chi Tiêu — cầu nối Google Sheet
 *  Bản đã rà soát & sửa lỗi — 19/12/2026
 *
 *  Chạy bằng chính tài khoản Google của bạn. Không API key,
 *  không đăng nhập OAuth trong app, không tốn tiền.
 *
 *  ĐIỂM KHÁC SO VỚI BẢN CŨ
 *  · Bản sao lưu nằm trong một tab ẩn của chính bảng tính này,
 *    KHÔNG còn dùng Drive → script không xin quyền "toàn bộ Google Drive".
 *  · TOKEN đọc từ Thuộc tính tập lệnh, không nằm trong mã nguồn.
 *  · GET chỉ cho phép 'ping'; mọi hành động có dữ liệu bắt buộc POST.
 *  · Có khoá chống ghi đè đồng thời (LockService).
 *  · trimInbox không còn xoá nhầm dòng chưa xử lý.
 *  · doPush từ chối ghi đè khi dữ liệu mới teo đi bất thường.
 *  · doInbox tự tách số tiền / nội dung / thời gian và chống trùng.
 *
 *  CÀI LẦN ĐẦU
 *  1. Dán toàn bộ tệp này vào Apps Script (thay hết nội dung cũ).
 *  2. Chọn hàm `caiDatLanDau` trong thanh công cụ → bấm ▶ một lần.
 *     Nó sinh TOKEN ngẫu nhiên và in ra ở Nhật ký (Logs). Chép lại.
 *  3. Triển khai → Tài nguyên triển khai mới
 *       · Loại: Ứng dụng web   · Thực thi với tư cách: Tôi
 *       · Ai có quyền truy cập: Bất kỳ ai
 *  4. Dán URL /exec + TOKEN vào app và vào Phím tắt iPhone.
 *  5. Mở app → đồng bộ một lần để đẩy lại toàn bộ dữ liệu
 *     (bản sao lưu cũ nằm trong tệp Drive sẽ không còn được đọc).
 *
 *  ⚠ Ai biết cả URL lẫn TOKEN đều đọc/ghi được sổ chi tiêu của bạn.
 *    Mỗi lần sửa mã nguồn phải Triển khai lại: Quản lý tài nguyên
 *    triển khai → bút chì → Phiên bản: Mới → Triển khai.
 * ============================================================
 */

/* ============================================================
   Cấu hình
   ============================================================ */

var TAB_INBOX   = 'HopThuDen';
var TAB_TX      = 'GiaoDich';
var TAB_BACKUP  = '_SaoLuu';          // tab ẩn chứa JSON sao lưu
var MAX_INBOX   = 500;
var CHUNK       = 45000;              // ký tự mỗi ô (giới hạn ô Sheets là 50.000)
var LOCK_MS     = 20000;

/** Đặt true nếu app của bạn bắt buộc phải gọi bằng GET. Mặc định tắt:
 *  token đi trong URL sẽ nằm lại trong nhật ký máy chủ và lịch sử duyệt. */
var CHO_PHEP_GET_DAY_DU = false;

var HEAD_INBOX = ['id', 'thoi_gian', 'nguon', 'noi_dung', 'trang_thai',
                  'so_tien', 'loai', 'noi_dung_gd', 'thoi_gian_bl', 'hash'];
var COL_STATUS = 5;

var HEAD_TX = ['Ngày', 'Giờ', 'Loại', 'Số tiền', 'Hạng mục', 'Ghi chú',
               'Đối tác', 'Ngân hàng', 'Nguồn', 'id'];
var COL_ID  = HEAD_TX.indexOf('id') + 1;

/* ============================================================
   Token
   ============================================================ */

function getToken() {
  return PropertiesService.getScriptProperties().getProperty('TOKEN') || '';
}

/** Chạy một lần sau khi dán mã: sinh token ngẫu nhiên và in ra Nhật ký. */
function caiDatLanDau() {
  var p = PropertiesService.getScriptProperties();
  var cu = p.getProperty('TOKEN');
  if (cu) {
    Logger.log('TOKEN đã có sẵn: ' + cu);
    return cu;
  }
  var bang = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var raw = Utilities.getUuid().replace(/-/g, '');
  var s = '';
  for (var i = 0; i < 40; i++) {
    s += bang.charAt(parseInt(raw.charAt(i % raw.length), 16) * 3 % bang.length);
  }
  s = Utilities.base64EncodeWebSafe(
        Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
                                Utilities.getUuid() + s))
      .replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
  p.setProperty('TOKEN', s);
  Logger.log('TOKEN mới (chép lại, chỉ hiện ở đây): ' + s);
  return s;
}

/** Dùng nếu bạn muốn tự đặt token thay vì để máy sinh. */
function datToken(s) {
  s = String(s || '').trim();
  if (s.length < 20) throw new Error('Token phải dài ít nhất 20 ký tự.');
  PropertiesService.getScriptProperties().setProperty('TOKEN', s);
  return 'Đã lưu.';
}

/** So sánh không phụ thuộc thời gian chạy theo từng ký tự. */
function tokenHopLe(nhan) {
  var that = getToken();
  nhan = String(nhan == null ? '' : nhan);
  if (!that || nhan.length !== that.length) return false;
  var diff = 0;
  for (var i = 0; i < that.length; i++) diff |= nhan.charCodeAt(i) ^ that.charCodeAt(i);
  return diff === 0;
}

/* ============================================================
   Điểm vào
   ============================================================ */

function doGet(e) {
  var req = (e && e.parameter) || {};
  if (!CHO_PHEP_GET_DAY_DU && String(req.action || '') !== 'ping') {
    return out({ ok: false, error: 'Hành động này phải gọi bằng POST.' });
  }
  return handle(req);
}

function doPost(e) {
  var body = {};
  try {
    if (e && e.postData && e.postData.contents) body = JSON.parse(e.postData.contents);
  } catch (err) {
    body = {};                                   // gửi dạng form -> đọc ở dưới
  }
  var p = (e && e.parameter) || {};
  for (var k in p) if (!(k in body)) body[k] = p[k];
  return handle(body);
}

function handle(req) {
  try {
    if (!tokenHopLe(req.token)) {
      return out({ ok: false, error: 'Mã bảo vệ (token) không đúng.' });
    }
    switch (String(req.action || '')) {
      case 'ping':  return out(doPing());
      case 'pull':  return out(doPull());
      case 'push':  return out(withLock(function () {
                        return doPush(req.data, req.force === true || req.force === 'true');
                      }));
      case 'inbox': return out(withLock(function () { return doInbox(req.text, req.src); }));
      case 'ack':   return out(withLock(function () { return doAck(req.ids); }));
      default:      return out({ ok: false, error: 'Hành động không hợp lệ: ' + req.action });
    }
  } catch (err) {
    return out({ ok: false, error: String((err && err.message) || err) });
  }
}

function out(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/** Chặn hai lời gọi cùng sửa bảng tính một lúc. */
function withLock(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_MS)) throw new Error('Đang bận xử lý yêu cầu khác, thử lại sau vài giây.');
  try { return fn(); } finally { lock.releaseLock(); }
}

/* ============================================================
   Các hành động
   ============================================================ */

function doPing() {
  var backup = readBackup();
  return {
    ok: true,
    version: 3,
    sheet: SpreadsheetApp.getActiveSpreadsheet().getName(),
    inboxCho: demInboxCho(),
    giaoDichDaLuu: backup && backup.transactions ? backup.transactions.length : 0,
    capNhatLuc: backup ? backup.exportedAt : null
  };
}

function doPull() {
  var backup = readBackup();
  return { ok: true, data: backup, inbox: readInbox(), deleted: missingFromMirror(backup) };
}

/**
 * Những giao dịch có trong bản sao lưu nhưng KHÔNG còn trong tab GiaoDich
 * — tức là người dùng đã xoá hàng đó bằng tay trong bảng tính.
 *
 * Chỉ báo cáo sự thật; app mới là nơi quyết định có xoá hay không.
 */
function missingFromMirror(backup) {
  var kq = { ids: [], mirrorRows: 0, backupRows: 0 };
  if (!backup || !backup.transactions || !backup.transactions.length) return kq;
  kq.backupRows = backup.transactions.length;

  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB_TX);
  if (!sh) return kq;                        // chưa từng đẩy lên -> không kết luận gì
  var last = sh.getLastRow();
  if (last < 2) return kq;                   // tab trống -> không coi là "xoá hết"

  kq.mirrorRows = last - 1;
  var vals = sh.getRange(2, COL_ID, last - 1, 1).getValues();
  var present = {};
  for (var i = 0; i < vals.length; i++) {
    var id = String(vals[i][0] || '').trim();
    if (id) present[id] = true;
  }
  for (var j = 0; j < backup.transactions.length; j++) {
    var t = backup.transactions[j];
    if (t && t.id && !present[t.id]) kq.ids.push(t.id);
  }
  return kq;
}

function doPush(data, force) {
  if (!data || data.app !== 'so-chi-tieu') throw new Error('Dữ liệu gửi lên không đúng định dạng.');

  var moi = (data.transactions || []).length;
  var cu  = readBackup();
  var soCu = (cu && cu.transactions) ? cu.transactions.length : 0;

  // Chốt an toàn: một lỗi phía app không được phép xoá sạch lịch sử.
  if (!force && soCu >= 20 && moi < soCu * 0.5) {
    throw new Error('Từ chối ghi đè: bản gửi lên chỉ có ' + moi +
                    ' giao dịch trong khi bản đang lưu có ' + soCu +
                    '. Nếu đúng ý bạn, gửi lại kèm force=true.');
  }

  writeBackup(data);
  mirrorTransactions(data);
  return { ok: true, saved: moi, truocDo: soCu };
}

/** Phím tắt iOS gọi hành động này sau khi trích xuất văn bản từ ảnh */
function doInbox(text, src) {
  var t = String(text == null ? '' : text).trim();
  if (!t) throw new Error('Không có nội dung.');

  var sh = ensureInbox();
  var h  = bam(t);

  var trung = timTrungGanDay(sh, h);
  if (trung) return { ok: true, id: trung, trung: true, ghiChu: 'Đã có bản ghi giống hệt trong 10 phút qua.' };

  var p  = parseReceipt(t);
  var id = 'in_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
  sh.appendRow([id, new Date(), String(src || 'shortcut'), t, 'moi',
                p.amount === null ? '' : p.amount, p.type, p.note, p.when, h]);
  trimInbox(sh);
  return { ok: true, id: id, trung: false, soTien: p.amount, loai: p.type, noiDung: p.note };
}

function doAck(ids) {
  if (!ids || !ids.length) return { ok: true, updated: 0 };
  var want = {};
  for (var i = 0; i < ids.length; i++) want[String(ids[i])] = true;

  var sh = ensureInbox();
  var last = sh.getLastRow();
  if (last < 2) return { ok: true, updated: 0 };

  // Chỉ đọc/ghi đúng cột trạng thái, không đụng tới các cột khác.
  var rngId = sh.getRange(2, 1, last - 1, 1).getValues();
  var rngSt = sh.getRange(2, COL_STATUS, last - 1, 1);
  var st = rngSt.getValues();
  var n = 0;
  for (var r = 0; r < rngId.length; r++) {
    if (want[String(rngId[r][0])] && String(st[r][0]) !== 'xong') { st[r][0] = 'xong'; n++; }
  }
  if (n) rngSt.setValues(st);
  return { ok: true, updated: n };
}

/* ============================================================
   Tách thông tin từ văn bản OCR / SMS
   ============================================================ */

/**
 * Trả về { amount, type, note, when }.
 * Mọi trường đều có thể rỗng — văn bản gốc vẫn được giữ nguyên ở cột noi_dung,
 * nên khi hàm này đoán sai bạn vẫn còn dữ liệu để sửa tay.
 */
function parseReceipt(raw) {
  var text  = String(raw == null ? '' : raw);
  var lines = text.split('\n');
  for (var i = 0; i < lines.length; i++) lines[i] = lines[i].trim();

  // Bỏ dòng quảng cáo VÀ dòng nằm kẹp giữa hai dòng quảng cáo
  // (banner kiểu "Nhận tới / 5.000.000đ / Hạn mức ví trả sau").
  var AD = /(hạn mức|trả sau|miễn lãi|miễn lài|nhận tới|ưu đãi|khuyến mãi|tiêu trước|tiệu trước|quảng cáo|mở thẻ|vay ngay)/i;
  var clean = [];
  for (var k = 0; k < lines.length; k++) {
    if (!lines[k]) continue;
    if (AD.test(lines[k])) continue;
    if (AD.test(lines[k - 1] || '') && AD.test(lines[k + 1] || '')) continue;
    clean.push(lines[k]);
  }

  // ---- Số tiền: lấy cụm tiền tệ ĐẦU TIÊN ----
  // Không dùng \b sau 'đ': 'đ' không phải ký tự \w nên \b sẽ hỏng ở cuối dòng.
  var MONEY = /([+\-−])?\s*(\d{1,3}(?:[.,]\d{3})+|\d{4,})\s*(?:đ|₫|vnđ|vnd)(?![\wđ])/i;
  var amount = null, dau = '';
  for (var a = 0; a < clean.length; a++) {
    var m = clean[a].match(MONEY);
    if (m) { dau = m[1] || ''; amount = Number(m[2].replace(/[.,]/g, '')); break; }
  }

  // ---- Thu hay chi ----
  var type = '';
  var LA_CHI = /(chuyển tiền|chuyen tien|chuyển khoản|chuyen khoan|thanh toán|thanh toan|đã mua|da mua|nạp tiền|nap tien|rút tiền|rut tien)/i;
  var LA_THU = /(nhận tiền|nhan tien|ghi có|ghi co|nhận được|nhan duoc|hoàn tiền|hoan tien|lương|luong)/i;
  if (dau === '-' || dau === '−') type = 'chi';
  else if (dau === '+') type = 'thu';
  else if (LA_THU.test(text)) type = 'thu';
  else if (LA_CHI.test(text)) type = 'chi';

  // ---- Nội dung giao dịch ----
  var note = '';
  // 1) có nhãn rõ ràng: "ND: ...", "Nội dung giao dịch: ..."
  var m2 = text.match(/(?:^|\n|\.|\s)(?:ND|Nội dung(?:\s+giao\s+dịch)?|Noi dung(?:\s+giao\s+dich)?|Diễn giải|Dien giai|Mô tả|Mo ta)\s*[:\-]\s*(\S.*)/i);
  // 2) kiểu SMS: "... ND AN TRUA" (không có dấu hai chấm)
  if (!m2) m2 = text.match(/(?:^|\n|\s)ND\s+([A-Z0-9][^\n.]{4,})/);
  if (m2) note = m2[1].split(/[\n.]/)[0].trim();

  // 3) không có nhãn: dòng không dấu, nhiều từ, có chữ thường, không phải dòng trạng thái
  if (!note) {
    var VN = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
    var TRANG_THAI = /(thành công|thanh cong|thất bại|that bai|đang xử lý|dang xu ly|giao dịch|giao dich|chi tiết|chi tiet|trang chủ|trang chu|tiếp tục|tiep tuc|người nhận|nguoi nhan|tài khoản|tai khoan|ngân hàng|ngan hang)/i;
    for (var b = 0; b < clean.length; b++) {
      var l = clean[b];
      if (VN.test(l)) continue;                             // có dấu -> nhãn giao diện
      if (!/[a-z]/.test(l)) continue;                       // TOÀN HOA -> tên người nhận
      if (TRANG_THAI.test(l)) continue;                     // dòng trạng thái / nhãn
      if ((l.match(/ /g) || []).length < 3) continue;       // quá ít từ
      if (MONEY.test(l)) continue;
      note = l; break;
    }
  }
  if (note.length > 300) note = note.slice(0, 300);

  // ---- Thời gian ghi trên biên lai ----
  var when = '';
  var m3 = text.match(/(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})[\s,]+(\d{1,2}:\d{2})/);
  if (m3) when = m3[1] + ' ' + m3[2];

  return { amount: amount, type: type, note: note, when: when };
}
/* ============================================================
   Hộp thư đến
   ============================================================ */

function ensureInbox() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(TAB_INBOX);
  if (!sh) {
    sh = ss.insertSheet(TAB_INBOX);
    sh.appendRow(HEAD_INBOX);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEAD_INBOX.length).setFontWeight('bold');
    sh.setColumnWidth(4, 520);
    return sh;
  }
  // Bảng cũ chỉ có 5 cột -> bổ sung tiêu đề cho các cột mới
  var rong = sh.getLastColumn();
  if (rong < HEAD_INBOX.length) {
    sh.getRange(1, rong + 1, 1, HEAD_INBOX.length - rong)
      .setValues([HEAD_INBOX.slice(rong)])
      .setFontWeight('bold');
  }
  return sh;
}

function bam(t) {
  return Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8)
  ).slice(0, 22);
}

/** Phím tắt có thể bắn hai lần cho cùng một ảnh; bỏ qua bản trùng trong 10 phút. */
function timTrungGanDay(sh, h) {
  var last = sh.getLastRow();
  if (last < 2) return null;
  var n = Math.min(50, last - 1);
  var vals = sh.getRange(last - n + 1, 1, n, HEAD_INBOX.length).getValues();
  var nguong = Date.now() - 10 * 60 * 1000;
  for (var i = vals.length - 1; i >= 0; i--) {
    var ts = vals[i][1] ? new Date(vals[i][1]).getTime() : 0;
    if (ts < nguong) break;
    if (String(vals[i][9] || '') === h) return String(vals[i][0]);
  }
  return null;
}

function readInbox() {
  var sh = ensureInbox();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, HEAD_INBOX.length).getValues();
  var kq = [];
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][4]) === 'xong') continue;
    if (!String(vals[i][3] || '').trim()) continue;
    kq.push({
      id:   String(vals[i][0]),
      at:   vals[i][1] ? new Date(vals[i][1]).getTime() : Date.now(),
      src:  String(vals[i][2] || 'shortcut'),
      text: String(vals[i][3]),
      amount: vals[i][5] === '' || vals[i][5] === null ? null : Number(vals[i][5]),
      type:   String(vals[i][6] || ''),
      note:   String(vals[i][7] || ''),
      at_receipt: String(vals[i][8] || '')
    });
  }
  return kq;
}

function demInboxCho() {
  var sh = ensureInbox();
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var st = sh.getRange(2, COL_STATUS, last - 1, 1).getValues();
  var n = 0;
  for (var i = 0; i < st.length; i++) if (String(st[i][0]) !== 'xong') n++;
  return n;
}

/** Giữ bảng gọn — CHỈ xoá những dòng đã 'xong', cũ nhất trước. */
function trimInbox(sh) {
  var last = sh.getLastRow();
  var soDong = last - 1;
  if (soDong <= MAX_INBOX) return;

  var can = soDong - MAX_INBOX;
  var st  = sh.getRange(2, COL_STATUS, soDong, 1).getValues();
  var xoa = [];
  for (var i = 0; i < st.length && xoa.length < can; i++) {
    if (String(st[i][0]) === 'xong') xoa.push(i + 2);
  }
  for (var j = xoa.length - 1; j >= 0; j--) sh.deleteRow(xoa[j]);

  if (xoa.length < can) {
    Logger.log('HopThuDen đã vượt ' + MAX_INBOX + ' dòng nhưng còn ' +
               (can - xoa.length) + ' dòng chưa xử lý nên không xoá. ' +
               'Mở app đồng bộ để giải phóng.');
  }
}

/* ============================================================
   Bản sao lưu đầy đủ — nằm trong tab ẩn của chính bảng tính này
   (trước đây là tệp JSON trên Drive; đổi để bỏ quyền truy cập Drive)
   ============================================================ */

function backupSheet(taoNeuChua) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(TAB_BACKUP);
  if (!sh && taoNeuChua) {
    sh = ss.insertSheet(TAB_BACKUP);
    sh.hideSheet();
  }
  return sh;
}

function readBackup() {
  var sh = backupSheet(false);
  if (!sh) return null;
  var last = sh.getLastRow();
  if (last < 1) return null;
  var vals = sh.getRange(1, 1, last, 1).getValues();
  var s = '';
  for (var i = 0; i < vals.length; i++) s += String(vals[i][0] == null ? '' : vals[i][0]);
  if (!s) return null;
  try {
    var o = JSON.parse(s);
    return (o && o.app === 'so-chi-tieu') ? o : null;
  } catch (err) {
    Logger.log('Bản sao lưu hỏng, không đọc được: ' + err);
    return null;
  }
}

function writeBackup(data) {
  var s  = JSON.stringify(data);
  var sh = backupSheet(true);
  var rows = [];
  for (var i = 0; i < s.length; i += CHUNK) rows.push([s.substr(i, CHUNK)]);
  if (!rows.length) rows = [['']];
  sh.clear();
  sh.getRange(1, 1, rows.length, 1).setValues(rows);
}

/* ============================================================
   Chép giao dịch sang một tab để đọc bằng mắt / vẽ biểu đồ Sheets
   ============================================================ */

function mirrorTransactions(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(TAB_TX);
  if (!sh) {
    sh = ss.insertSheet(TAB_TX);
    sh.setFrozenRows(1);
  }

  var catName = {};
  var cats = data.categories || [];
  for (var i = 0; i < cats.length; i++) catName[cats[i].id] = cats[i].name;

  var rows = [HEAD_TX];
  var tx = (data.transactions || []).slice().sort(function (a, b) { return a.ts - b.ts; });
  for (var j = 0; j < tx.length; j++) {
    var t = tx[j];
    var d = new Date(t.ts);
    rows.push([
      t.dayKey || '',
      pad(d.getHours()) + ':' + pad(d.getMinutes()),
      t.type === 'income' ? 'Thu' : 'Chi',
      Number(t.amount) || 0,
      catName[t.categoryId] || 'Chưa phân loại',
      t.note || '',
      t.counterparty || '',
      t.bank || '',
      t.source || '',
      t.id
    ]);
  }

  sh.clear();
  sh.getRange(1, 1, rows.length, HEAD_TX.length).setValues(rows);
  sh.getRange(1, 1, 1, HEAD_TX.length).setFontWeight('bold');
  sh.getRange('A1').setNote(
    'Xoá cả một hàng ở đây = xoá hẳn giao dịch đó khỏi app ở lần đồng bộ sau.\n' +
    'Sửa ô thì KHÔNG có tác dụng: tab này được ghi đè mỗi lần đồng bộ.');
  if (rows.length > 1) sh.getRange(2, 4, rows.length - 1, 1).setNumberFormat('#,##0 "₫"');
  sh.setColumnWidth(6, 260);
}

function pad(n) { return (n < 10 ? '0' : '') + n; }

/* ============================================================
   Chạy thử ngay trong trình soạn thảo: chọn hàm kiemTra rồi bấm ▶
   ============================================================ */

function kiemTra() {
  var mau = [
    // Ảnh chụp màn hình Viettel Money (kèm banner quảng cáo gây nhiễu)
    'Tin biến động số dư\nThời gian: 19/12/2026 10:25\nTài khoán: 105868672765...\n' +
    'Tên người nhận\nTài khoản nhận\nNgân hàng nhận\nNội dung giao dịch\n' +
    'Chuyển tiền thành công\n250.000đ\nNGUYEN XUAN NHU\n105868672765\n• VietinBank\n' +
    'Nguyen Xuan Nhu chuyen tien tu Viettel Money\nXem chi tiết v\n' +
    'Nhận tới\n5.000.000đ\nHạn mức ví trả sau\nVề trang chủ',
    // SMS ngân hàng
    'VCB: SD TK 0071000 -250,000VND luc 18-12-2026 12:04. SD 4,812,000VND. ND AN TRUA'
  ];
  for (var i = 0; i < mau.length; i++) {
    Logger.log('Mẫu ' + (i + 1) + ': ' + JSON.stringify(parseReceipt(mau[i])));
  }
  Logger.log('Token đã cài: ' + (getToken() ? 'có' : 'CHƯA — hãy chạy caiDatLanDau()'));
  return true;
}