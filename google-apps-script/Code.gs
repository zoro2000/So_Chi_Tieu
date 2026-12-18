/**
 * ============================================================
 *  Sổ Chi Tiêu — cầu nối Google Sheet / Drive
 *
 *  Chạy bằng chính tài khoản Google của bạn. Không API key,
 *  không đăng nhập OAuth trong app, không tốn tiền.
 *
 *  CÁCH CÀI (5 phút) — xem thêm trong HUONG-DAN.md
 *  1. Tạo một Google Sheet mới, đặt tên “Sổ Chi Tiêu”.
 *  2. Tiện ích mở rộng (Extensions) → Apps Script.
 *  3. Xoá hết nội dung mẫu, dán toàn bộ tệp này vào.
 *  4. Sửa dòng TOKEN bên dưới thành một chuỗi ngẫu nhiên dài của riêng bạn.
 *  5. Triển khai (Deploy) → Tài nguyên triển khai mới (New deployment)
 *       · Loại: Ứng dụng web (Web app)
 *       · Thực thi với tư cách (Execute as): Tôi (Me)
 *       · Ai có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 *     → Triển khai → Cấp quyền (Authorize access) → chọn tài khoản → Nâng cao → Đi tới…
 *  6. Chép “URL ứng dụng web” (kết thúc bằng /exec) dán vào app,
 *     ở Cài đặt → Đồng bộ Google, cùng với TOKEN ở bước 4.
 *
 *  ⚠ Ai biết cả URL lẫn TOKEN đều đọc/ghi được sổ chi tiêu của bạn.
 *    Hãy đặt TOKEN dài, ngẫu nhiên, và đừng chia sẻ hai thứ này.
 *    Mỗi lần sửa mã nguồn phải Triển khai lại (chọn “Quản lý tài nguyên
 *    triển khai” → biểu tượng bút chì → Phiên bản: Mới → Triển khai),
 *    nếu không URL cũ vẫn chạy mã cũ.
 * ============================================================
 */

/** ⬇⬇⬇ ĐỔI DÒNG NÀY ⬇⬇⬇ — ít nhất 20 ký tự, chữ + số lẫn lộn */
var TOKEN = 'doi-chuoi-nay-thanh-cua-rieng-ban-1234';

var BACKUP_FILE = 'so-chi-tieu-backup.json';
var TAB_INBOX   = 'HopThuDen';
var TAB_TX      = 'GiaoDich';
var MAX_INBOX   = 500;
var COL_ID      = 10;   // cột 'id' trong tab GiaoDich

/* ============================================================
   Điểm vào
   ============================================================ */

function doGet(e) {
  return handle((e && e.parameter) || {});
}

function doPost(e) {
  var body = {};
  try {
    if (e && e.postData && e.postData.contents) body = JSON.parse(e.postData.contents);
  } catch (err) {
    // Phím tắt gửi dạng form thì đọc từ parameter
    body = (e && e.parameter) || {};
  }
  if (!body.action && e && e.parameter && e.parameter.action) {
    body = Object.assign({}, e.parameter, body);
  }
  return handle(body);
}

function handle(req) {
  try {
    if (String(req.token || '') !== String(TOKEN)) {
      return out({ ok: false, error: 'Mã bảo vệ (token) không đúng.' });
    }
    switch (String(req.action || '')) {
      case 'ping':  return out(doPing());
      case 'pull':  return out(doPull());
      case 'push':  return out(doPush(req.data));
      case 'inbox': return out(doInbox(req.text, req.src));
      case 'ack':   return out(doAck(req.ids));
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

/* ============================================================
   Các hành động
   ============================================================ */

function doPing() {
  var inbox = readInbox();
  var backup = readBackup();
  return {
    ok: true,
    version: 2,
    sheet: SpreadsheetApp.getActiveSpreadsheet().getName(),
    inboxCho: inbox.length,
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
 * Chỉ báo cáo sự thật; app mới là nơi quyết định có xoá hay không, vì nó
 * có chốt an toàn và có chỗ để hỏi lại người dùng.
 */
function missingFromMirror(backup) {
  var out = { ids: [], mirrorRows: 0, backupRows: 0 };
  if (!backup || !backup.transactions || !backup.transactions.length) return out;
  out.backupRows = backup.transactions.length;

  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB_TX);
  if (!sh) return out;                       // chưa từng đẩy lên -> không kết luận gì
  var last = sh.getLastRow();
  if (last < 2) return out;                  // tab trống -> không coi là "xoá hết"

  out.mirrorRows = last - 1;
  var vals = sh.getRange(2, COL_ID, last - 1, 1).getValues();
  var present = {};
  for (var i = 0; i < vals.length; i++) {
    var id = String(vals[i][0] || '').trim();
    if (id) present[id] = true;
  }
  for (var j = 0; j < backup.transactions.length; j++) {
    var t = backup.transactions[j];
    if (t && t.id && !present[t.id]) out.ids.push(t.id);
  }
  return out;
}

function doPush(data) {
  if (!data || data.app !== 'so-chi-tieu') throw new Error('Dữ liệu gửi lên không đúng định dạng.');
  writeBackup(data);
  mirrorTransactions(data);
  return { ok: true, saved: (data.transactions || []).length };
}

/** Phím tắt iOS gọi hành động này sau khi trích xuất văn bản từ ảnh */
function doInbox(text, src) {
  var t = String(text == null ? '' : text).trim();
  if (!t) throw new Error('Không có nội dung.');
  var sh = ensureInbox();
  var id = 'in_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
  sh.appendRow([id, new Date(), String(src || 'shortcut'), t, 'moi']);
  trimInbox(sh);
  return { ok: true, id: id };
}

function doAck(ids) {
  if (!ids || !ids.length) return { ok: true, updated: 0 };
  var want = {};
  for (var i = 0; i < ids.length; i++) want[String(ids[i])] = true;

  var sh = ensureInbox();
  var last = sh.getLastRow();
  if (last < 2) return { ok: true, updated: 0 };

  var rng = sh.getRange(2, 1, last - 1, 5);
  var vals = rng.getValues();
  var n = 0;
  for (var r = 0; r < vals.length; r++) {
    if (want[String(vals[r][0])] && String(vals[r][4]) !== 'xong') { vals[r][4] = 'xong'; n++; }
  }
  if (n) rng.setValues(vals);
  return { ok: true, updated: n };
}

/* ============================================================
   Hộp thư đến
   ============================================================ */

function ensureInbox() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(TAB_INBOX);
  if (!sh) {
    sh = ss.insertSheet(TAB_INBOX);
    sh.appendRow(['id', 'thoi_gian', 'nguon', 'noi_dung', 'trang_thai']);
    sh.setFrozenRows(1);
    sh.getRange('A1:E1').setFontWeight('bold');
    sh.setColumnWidth(4, 520);
  }
  return sh;
}

function readInbox() {
  var sh = ensureInbox();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, 5).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][4]) === 'xong') continue;
    if (!String(vals[i][3] || '').trim()) continue;
    out.push({
      id: String(vals[i][0]),
      at: vals[i][1] ? new Date(vals[i][1]).getTime() : Date.now(),
      src: String(vals[i][2] || 'shortcut'),
      text: String(vals[i][3])
    });
  }
  return out;
}

/** Giữ bảng gọn: xoá bớt các dòng “xong” cũ nhất khi quá dài */
function trimInbox(sh) {
  var last = sh.getLastRow();
  if (last <= MAX_INBOX) return;
  sh.deleteRows(2, last - MAX_INBOX);
}

/* ============================================================
   Bản sao lưu đầy đủ (tệp JSON trong Drive)
   ============================================================ */

function backupFolder() {
  var ssFile = DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId());
  var parents = ssFile.getParents();
  return parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
}

function backupFile(createIfMissing) {
  var folder = backupFolder();
  var it = folder.getFilesByName(BACKUP_FILE);
  if (it.hasNext()) return it.next();
  if (!createIfMissing) return null;
  return folder.createFile(BACKUP_FILE, '{}', MimeType.PLAIN_TEXT);
}

function readBackup() {
  var f = backupFile(false);
  if (!f) return null;
  try {
    var o = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
    return (o && o.app === 'so-chi-tieu') ? o : null;
  } catch (err) {
    return null;
  }
}

function writeBackup(data) {
  var f = backupFile(true);
  f.setContent(JSON.stringify(data));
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
  sh.clear();

  var catName = {};
  var cats = data.categories || [];
  for (var i = 0; i < cats.length; i++) catName[cats[i].id] = cats[i].name;

  var head = ['Ngày', 'Giờ', 'Loại', 'Số tiền', 'Hạng mục', 'Ghi chú', 'Đối tác', 'Ngân hàng', 'Nguồn', 'id'];
  var rows = [head];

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

  sh.getRange(1, 1, rows.length, head.length).setValues(rows);
  sh.getRange('A1:J1').setFontWeight('bold');
  sh.getRange('A1').setNote(
    'Xoá cả một hàng ở đây = xoá hẳn giao dịch đó khỏi app ở lần đồng bộ sau.\n' +
    'Sửa ô thì KHÔNG có tác dụng: tab này được ghi đè mỗi lần đồng bộ.');
  if (rows.length > 1) sh.getRange(2, 4, rows.length - 1, 1).setNumberFormat('#,##0 "₫"');
  sh.setColumnWidth(6, 260);
}

function pad(n) { return (n < 10 ? '0' : '') + n; }

/* ============================================================
   Chạy thử ngay trong trình soạn thảo Apps Script:
   chọn hàm kiemTra rồi bấm ▶ — nếu không báo lỗi là cài đúng.
   ============================================================ */
function kiemTra() {
  Logger.log('Xoá hàng trong tab GiaoDich = xoá hẳn giao dịch đó ở lần đồng bộ sau.');
  doInbox('VCB: SD TK 0071000 -250,000VND luc 18-12-2026 12:04. SD 4,812,000VND. ND AN TRUA', 'thu-nghiem');
  var p = doPing();
  Logger.log(JSON.stringify(p, null, 2));
  return p;
}
