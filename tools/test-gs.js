/* Chạy thẳng google-apps-script/Code.gs trong Node với API Google giả lập,
   để kiểm chính mã sẽ chạy thật — không phải bản viết lại trong mock-sync. */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

let pass = 0; const loi = [];
const ok = (ten, dk, ct = '') => {
  if (dk) { pass++; console.log('  ✓ ' + ten); }
  else { loi.push(ten); console.log('  ✗ ' + ten + (ct ? ' — ' + ct : '')); }
};

function sheetGia(rows) {           // rows = mảng mảng, KHÔNG gồm tiêu đề
  const data = [['Ngày','Giờ','Loại','Số tiền','Hạng mục','Ghi chú','Đối tác','Ngân hàng','Nguồn','id'], ...rows];
  let ghi = null;
  return {
    getLastRow: () => data.length,
    getLastColumn: () => 10,
    getRange: (r, c, nr, nc) => ({
      getValues: () => {
        const out = [];
        for (let i = 0; i < nr; i++) {
          const row = data[r - 1 + i] || [];
          out.push(row.slice(c - 1, c - 1 + (nc || 1)));
        }
        return out;
      },
      setValues: v => { ghi = v; }, setFontWeight: () => {}, setNote: () => {},
      setNumberFormat: () => {},
    }),
    clear: () => {}, setFrozenRows: () => {}, setColumnWidth: () => {}, appendRow: () => {},
    daGhi: () => ghi,
  };
}

let TAB = null;
const ctx = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => (n === 'GiaoDich' ? TAB : null), insertSheet: () => (TAB = sheetGia([])), getId: () => 'x' }) },
  DriveApp: { getFileById: () => ({ getParents: () => ({ hasNext: () => false }) }), getRootFolder: () => ({ getFilesByName: () => ({ hasNext: () => false }) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'tok', setProperty: () => {} }) },
  Utilities: {}, ContentService: {}, LockService: {}, Logger: { log: () => {} },
  console, Date, Math, JSON, String, Number, Array, Object,
};
vm.createContext(ctx);
vm.runInContext(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'google-apps-script', 'Code.gs'), 'utf8'), ctx);

const NGAY = 86400000;
const tx = (id, ngayTruoc) => ({ id, ts: Date.now() - ngayTruoc * NGAY, amount: 1000, type: 'expense', dayKey: '2026-12-01' });

console.log('\n── Code.gs thật: cửa sổ 12 tháng ──');

// 2 giao dịch gần đây + 1 giao dịch 800 ngày trước
const backup = { app: 'so-chi-tieu', transactions: [tx('a', 1), tx('b', 10), tx('cu', 800)], categories: [] };

// ① mirrorTransactions chỉ ghi phần trong cửa sổ
TAB = sheetGia([]);
const soDong = ctx.mirrorTransactions(backup);
ok('chỉ chiếu giao dịch trong 12 tháng', soDong === 2, 'ghi ' + soDong + ' dòng');
const idsDaGhi = (TAB.daGhi() || []).slice(1).map(r => r[9]);
ok('giao dịch 800 ngày trước không có trong tab', !idsDaGhi.includes('cu'), JSON.stringify(idsDaGhi));

// ② missingFromMirror KHÔNG coi giao dịch cũ là đã xoá
TAB = sheetGia([['', '', '', 0, '', '', '', '', '', 'a'], ['', '', '', 0, '', '', '', '', '', 'b']]);
const kq = ctx.missingFromMirror(backup);
ok('giao dịch ngoài cửa sổ không bị coi là đã xoá', kq.ids.length === 0, JSON.stringify(kq));
ok('chỉ đối chiếu 2 dòng trong cửa sổ', kq.backupRows === 2, JSON.stringify(kq));
ok('không báo nhầm là bảng trống', kq.mirrorEmpty === false);

// ③ xoá thật một hàng trong cửa sổ thì vẫn phát hiện
TAB = sheetGia([['', '', '', 0, '', '', '', '', '', 'a']]);
const kq2 = ctx.missingFromMirror(backup);
ok('xoá hàng thật trong cửa sổ thì vẫn báo', kq2.ids.length === 1 && kq2.ids[0] === 'b', JSON.stringify(kq2));

// ④ xoá sạch bảng: chỉ tính phần trong cửa sổ
TAB = sheetGia([]);
const kq3 = ctx.missingFromMirror(backup);
ok('xoá sạch bảng vẫn báo mirrorEmpty', kq3.mirrorEmpty === true, JSON.stringify(kq3));
ok('và chỉ liệt kê 2 giao dịch trong cửa sổ', kq3.ids.length === 2 && !kq3.ids.includes('cu'), JSON.stringify(kq3));

// ⑤ sổ toàn giao dịch cũ -> bảng rỗng là ĐÚNG, không được báo động
TAB = sheetGia([]);
const kq4 = ctx.missingFromMirror({ app: 'so-chi-tieu', transactions: [tx('cu1', 800), tx('cu2', 900)] });
ok('sổ chỉ có giao dịch cũ thì bảng rỗng là bình thường',
   kq4.ids.length === 0 && kq4.mirrorEmpty === false, JSON.stringify(kq4));

console.log(`\n${loi.length ? '❌' : '✅'}  ${pass} đạt${loi.length ? ', ' + loi.length + ' lỗi' : ''}\n`);
process.exit(loi.length ? 1 : 0);
