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
 *  3. Xoá hết nội dung mẫu, dán toàn bộ tệp này vào, bấm Lưu.
 *  4. Chọn hàm `caiDatLanDau` ở thanh công cụ → bấm ▶ một lần.
 *     Nó sinh mã bảo vệ ngẫu nhiên và in ra ở Nhật ký. Chép lại.
 *  5. Triển khai (Deploy) → Tài nguyên triển khai mới (New deployment)
 *       · Loại: Ứng dụng web (Web app)
 *       · Thực thi với tư cách (Execute as): Tôi (Me)
 *       · Ai có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 *     → Triển khai → Cấp quyền → chọn tài khoản → Nâng cao → Đi tới…
 *  6. Chép “URL ứng dụng web” (kết thúc bằng /exec) dán vào app,
 *     ở Cài đặt → Đồng bộ Google, cùng mã bảo vệ ở bước 4.
 *
 *  ⚠ Ai biết cả URL lẫn mã bảo vệ đều đọc/ghi được sổ chi tiêu của bạn.
 *    Mã bảo vệ nằm trong Thuộc tính tập lệnh, KHÔNG nằm trong mã nguồn,
 *    nên chia sẻ hay chụp ảnh tệp này không làm lộ nó.
 *    Mỗi lần sửa mã nguồn phải Triển khai lại (Quản lý tài nguyên
 *    triển khai → bút chì → Phiên bản: Mới → Triển khai), nếu không
 *    URL cũ vẫn chạy mã cũ.
 * ============================================================
 */

var BACKUP_FILE = 'so-chi-tieu-backup.json';
var TAB_INBOX   = 'HopThuDen';
var TAB_TX      = 'GiaoDich';
var MAX_INBOX   = 500;
var MIRROR_MONTHS = 12;   // tab GiaoDich chỉ chiếu N tháng gần nhất (xem mirrorTransactions)
var LOCK_MS     = 20000;
var TRUNG_MS    = 10 * 60 * 1000;   // bỏ qua biên lai trùng trong 10 phút

var HEAD_INBOX = ['id', 'thoi_gian', 'nguon', 'noi_dung', 'trang_thai', 'hash'];
var COL_STATUS = 5;
var COL_HASH   = 6;

var HEAD_TX = ['Ngày', 'Giờ', 'Loại', 'Số tiền', 'Hạng mục', 'Ghi chú',
               'Đối tác', 'Ngân hàng', 'Nguồn', 'id'];
var COL_ID  = HEAD_TX.indexOf('id') + 1;   // cột 'id' trong tab GiaoDich

/* ============================================================
   Mã bảo vệ — lưu ở Thuộc tính tập lệnh, không ở mã nguồn
   ============================================================ */

function getToken() {
  return PropertiesService.getScriptProperties().getProperty('TOKEN') || '';
}

/** Chạy MỘT LẦN sau khi dán mã: sinh mã bảo vệ và in ra Nhật ký. */
function caiDatLanDau() {
  var p = PropertiesService.getScriptProperties();
  var cu = p.getProperty('TOKEN');
  if (cu) {
    Logger.log('Mã bảo vệ đã có sẵn: ' + cu);
    return cu;
  }
  var s = Utilities.base64EncodeWebSafe(
            Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
                                    Utilities.getUuid() + Utilities.getUuid()))
          .replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
  p.setProperty('TOKEN', s);
  Logger.log('Mã bảo vệ MỚI (chép lại, chỉ hiện ở đây): ' + s);
  return s;
}

/** Dùng nếu bạn muốn tự đặt mã thay vì để máy sinh. */
function datToken(s) {
  s = String(s || '').trim();
  if (s.length < 20) throw new Error('Mã bảo vệ phải dài ít nhất 20 ký tự.');
  PropertiesService.getScriptProperties().setProperty('TOKEN', s);
  return 'Đã lưu.';
}

/** So sánh không rò rỉ thông tin qua thời gian chạy từng ký tự. */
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

/* GET vẫn nhận 'ping' và 'pull' để app bản cũ không gãy khi bạn mới
   triển khai script mà chưa kịp cập nhật app. App bản mới gửi 'pull'
   bằng POST, để mã bảo vệ không nằm lại trong nhật ký máy chủ.
   Mọi hành động có ghi dữ liệu thì bắt buộc POST. */
var GET_CHO_PHEP = { ping: true, pull: true };

function doGet(e) {
  var req = (e && e.parameter) || {};
  var act = String(req.action || '');
  if (!GET_CHO_PHEP[act]) {
    return out({ ok: false, error: 'Hành động "' + act + '" phải gọi bằng POST.' });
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
      case 'pullInbox': return out(doPullInbox());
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

/** Chặn hai lời gọi cùng sửa bảng tính một lúc (phím tắt bắn trong lúc app đẩy). */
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
  return {
    ok: true, data: backup, inbox: readInbox(), deleted: missingFromMirror(backup),
    backupAt: backupStamp(), mirrorRows: mirrorRowCount()
  };
}

/**
 * Làm mới NHẸ: chỉ hộp thư, không đụng tới bản sao lưu.
 *
 * doPull phải tải cả cuốn sổ từ Drive, nên chi phí của nó tăng theo số năm
 * bạn dùng app. Mà chín phần mười số lần bấm ↻ chỉ để hỏi "có biên lai mới
 * không?" — câu đó chỉ cần hộp thư, vốn đã chặn ở MAX_INBOX dòng.
 *
 * Hai con số kèm theo đều lấy bằng một lệnh O(1), không đọc ô nào:
 *   backupAt   — tệp sao lưu đổi lúc nào (máy khác vừa ghi?)
 *   mirrorRows — tab GiaoDich đang có bao nhiêu dòng (ai vừa xoá hàng?)
 * App so hai số này với số nó nhớ; lệch thì mới cần đồng bộ đầy đủ.
 */
function doPullInbox() {
  return { ok: true, inbox: readInbox(), backupAt: backupStamp(), mirrorRows: mirrorRowCount() };
}

/** Dấu thời gian của tệp sao lưu — không đọc nội dung tệp. */
function backupStamp() {
  var f = backupFile(false);
  return f ? f.getLastUpdated().getTime() : 0;
}

/** Số dòng dữ liệu trong tab GiaoDich — getLastRow() không chuyển ô nào về. */
function mirrorRowCount() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB_TX);
  if (!sh) return -1;                      // chưa từng đẩy lên
  return Math.max(0, sh.getLastRow() - 1);
}

/** Mốc thời gian cũ nhất còn được chiếu sang tab GiaoDich. */
function mirrorCutoff() {
  var d = new Date();
  d.setMonth(d.getMonth() - MIRROR_MONTHS);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Những giao dịch có trong bản sao lưu nhưng KHÔNG còn trong tab GiaoDich
 * — tức là người dùng đã xoá hàng đó bằng tay trong bảng tính.
 *
 * Chỉ báo cáo sự thật; app mới là nơi quyết định có xoá hay không, vì nó
 * có chốt an toàn và có chỗ để hỏi lại người dùng.
 */
function missingFromMirror(backup) {
  var kq = { ids: [], mirrorRows: 0, backupRows: 0, mirrorEmpty: false, months: MIRROR_MONTHS };
  if (!backup || !backup.transactions || !backup.transactions.length) return kq;

  /* Tab GiaoDich chỉ chiếu MIRROR_MONTHS tháng gần nhất, nên giao dịch cũ hơn
     VẮNG MẶT ở đó là chuyện bình thường — không phải bạn vừa xoá. Chỉ đem so
     những giao dịch đáng lẽ phải có mặt; nếu không, mỗi lần đồng bộ app sẽ
     tưởng bạn vừa xoá sạch lịch sử. */
  var cut = mirrorCutoff();
  var canCo = [];
  for (var c = 0; c < backup.transactions.length; c++) {
    var bt = backup.transactions[c];
    if (bt && bt.id && Number(bt.ts) >= cut) canCo.push(bt);
  }
  kq.backupRows = canCo.length;
  if (!canCo.length) return kq;              // cửa sổ rỗng -> bảng rỗng là đúng

  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TAB_TX);
  if (!sh) return kq;                        // chưa từng đẩy lên -> không kết luận gì
  var last = sh.getLastRow();

  if (last < 2) {
    /* Tab có mặt nhưng không còn dòng dữ liệu nào.
       Tab này chỉ do mirrorTransactions tạo ra, và lần tạo đầu tiên đã ghi
       luôn cả dữ liệu, nên "có tab mà rỗng" nghĩa là người dùng vừa quét
       chọn và xoá sạch. Trước đây trường hợp này bị bỏ qua — thành ra xoá
       HẾT là thao tác duy nhất không có tác dụng: app đẩy lên lại và bảng
       tự đầy trở lại ngay sau đó.
       Vẫn không tự xoá: chỉ báo sự thật, app sẽ hỏi lại người dùng. */
    kq.mirrorEmpty = true;
    for (var k = 0; k < canCo.length; k++) kq.ids.push(canCo[k].id);
    return kq;
  }

  kq.mirrorRows = last - 1;
  var vals = sh.getRange(2, COL_ID, last - 1, 1).getValues();
  var present = {};
  for (var i = 0; i < vals.length; i++) {
    var id = String(vals[i][0] || '').trim();
    if (id) present[id] = true;
  }
  for (var j = 0; j < canCo.length; j++) {
    if (!present[canCo[j].id]) kq.ids.push(canCo[j].id);
  }
  return kq;
}

/**
 * Ghi đè bản sao lưu.
 * Chốt an toàn: một lỗi phía app không được phép xoá sạch lịch sử. Khi bản
 * gửi lên teo đi bất thường thì TỪ CHỐI và báo mã 'SHRINK' — app sẽ hỏi lại
 * người dùng rồi gửi lại kèm force. Không bao giờ phải sửa script bằng tay.
 */
function doPush(data, force) {
  if (!data || data.app !== 'so-chi-tieu') throw new Error('Dữ liệu gửi lên không đúng định dạng.');

  var moi = (data.transactions || []).length;
  var cu  = readBackup();
  var soCu = (cu && cu.transactions) ? cu.transactions.length : 0;

  if (!force && soCu >= 20 && moi < soCu * 0.5) {
    return {
      ok: false, code: 'SHRINK', moi: moi, cu: soCu,
      error: 'Bản gửi lên chỉ có ' + moi + ' giao dịch trong khi bản đang lưu có ' +
             soCu + '. Chưa ghi đè để tránh mất dữ liệu.'
    };
  }

  writeBackup(data);
  var daChieu = mirrorTransactions(data);
  // App nhớ hai số này để lần làm mới NHẸ sau đó biết có gì đổi ở phía Google
  // hay không, mà không phải tải lại cả cuốn sổ.
  return { ok: true, saved: moi, truocDo: soCu, mirrored: daChieu, backupAt: backupStamp() };
}

/** Phím tắt iOS gọi hành động này sau khi trích xuất văn bản từ ảnh */
function doInbox(text, src) {
  var t = String(text == null ? '' : text).trim();
  if (!t) throw new Error('Không có nội dung.');

  var sh = ensureInbox();
  var h  = bam(t);

  // Phím tắt có thể bắn hai lần cho cùng một ảnh
  var trung = timTrungGanDay(sh, h);
  if (trung) return { ok: true, id: trung, trung: true, ghiChu: 'Đã có bản ghi giống hệt vừa nãy.' };

  var id = 'in_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
  sh.appendRow([id, new Date(), String(src || 'shortcut'), t, 'moi', h]);
  trimInbox(sh);
  return { ok: true, id: id, trung: false };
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
  // Bảng tạo bằng bản cũ chỉ có 5 cột -> bổ sung tiêu đề cột 'hash'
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

function timTrungGanDay(sh, h) {
  var last = sh.getLastRow();
  if (last < 2) return null;
  var n = Math.min(50, last - 1);
  var vals = sh.getRange(last - n + 1, 1, n, HEAD_INBOX.length).getValues();
  var nguong = Date.now() - TRUNG_MS;
  for (var i = vals.length - 1; i >= 0; i--) {
    var ts = vals[i][1] ? new Date(vals[i][1]).getTime() : 0;
    if (ts < nguong) break;                       // các dòng còn lại còn cũ hơn
    if (String(vals[i][COL_HASH - 1] || '') === h) return String(vals[i][0]);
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
    if (String(vals[i][COL_STATUS - 1]) === 'xong') continue;
    if (!String(vals[i][3] || '').trim()) continue;
    kq.push({
      id:   String(vals[i][0]),
      at:   vals[i][1] ? new Date(vals[i][1]).getTime() : Date.now(),
      src:  String(vals[i][2] || 'shortcut'),
      text: String(vals[i][3])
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

/**
 * Giữ bảng gọn — CHỈ xoá những dòng đã 'xong', cũ nhất trước.
 * Không bao giờ xoá biên lai bạn chưa kịp mở app xử lý.
 */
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
    Logger.log('HopThuDen vượt ' + MAX_INBOX + ' dòng nhưng còn ' + (can - xoa.length) +
               ' dòng chưa xử lý nên không xoá. Mở app đồng bộ để giải phóng.');
  }
}

/* ============================================================
   Bản sao lưu đầy đủ (tệp JSON trong Drive, cùng thư mục bảng tính)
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
    Logger.log('Bản sao lưu hỏng, không đọc được: ' + err);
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

  var catName = {};
  var cats = data.categories || [];
  for (var i = 0; i < cats.length; i++) catName[cats[i].id] = cats[i].name;

  /* Chỉ chiếu MIRROR_MONTHS tháng gần nhất.
     Tab này để bạn nhìn bằng mắt và vẽ biểu đồ Sheets, KHÔNG phải nơi chứa
     dữ liệu — kho thật là tệp JSON trên Drive và IndexedDB trong máy. Trước
     đây mỗi lần đẩy lên là xoá trắng rồi ghi lại toàn bộ lịch sử: 20.000 giao
     dịch thành 200.000 ô mỗi lần đồng bộ. Cắt còn 12 tháng thì khối lượng ghi
     không tăng theo số năm bạn dùng app, mà vẫn đủ để xem và để xoá hàng. */
  var cut = mirrorCutoff();
  var rows = [HEAD_TX];
  var tx = (data.transactions || [])
    .filter(function (t) { return t && Number(t.ts) >= cut; })
    .sort(function (a, b) { return a.ts - b.ts; });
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
    'Sửa ô thì KHÔNG có tác dụng: tab này được ghi đè mỗi lần đồng bộ.\n' +
    'Tab chỉ hiển thị ' + MIRROR_MONTHS + ' tháng gần nhất. Giao dịch cũ hơn vẫn còn\n' +
    'đủ trong app và trong tệp sao lưu trên Drive, chỉ là không chiếu ra đây.');
  if (rows.length > 1) sh.getRange(2, 4, rows.length - 1, 1).setNumberFormat('#,##0 "₫"');
  sh.setColumnWidth(6, 260);
  return rows.length - 1;
}

function pad(n) { return (n < 10 ? '0' : '') + n; }

/* ============================================================
   Chạy thử ngay trong trình soạn thảo Apps Script:
   chọn hàm kiemTra rồi bấm ▶ — nếu không báo lỗi là cài đúng.
   ============================================================ */
function kiemTra() {
  if (!getToken()) {
    Logger.log('CHƯA có mã bảo vệ. Hãy chạy hàm caiDatLanDau() trước.');
    return false;
  }
  doInbox('VCB: SD TK 0071000 -250,000VND luc 19-12-2026 12:04. SD 4,812,000VND. ND AN TRUA', 'thu-nghiem');
  var p = doPing();
  Logger.log(JSON.stringify(p, null, 2));
  Logger.log('Xoá hàng trong tab GiaoDich = xoá hẳn giao dịch đó ở lần đồng bộ sau.');
  return p;
}
