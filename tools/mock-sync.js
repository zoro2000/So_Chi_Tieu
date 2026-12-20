/* ============================================================
   mock-sync.js — máy chủ giả, bắt chước đúng giao thức của
   google-apps-script/Code.gs để kiểm thử đồng bộ mà không cần
   tài khoản Google.
   Chạy:  node tools/mock-sync.js [cổng] [token]
   ============================================================ */

import { createServer } from 'node:http';
import { createHash } from 'node:crypto';

const PORT = Number(process.argv[2]) || 8111;
const TOKEN = process.argv[3] || 'token-thu-nghiem-123456789';

const db = { backup: null, inbox: [], mirror: [], mirrorWritten: false, backupAt: 0, ackCham: 0, ackLoi: false };
// mirror = cột id của tab GiaoDich; mirrorWritten = tab đã từng được ghi (tức là đã tồn tại)

// Tab GiaoDich chỉ chiếu MIRROR_MONTHS tháng gần nhất — giống Code.gs.
const MIRROR_MONTHS = 12;
function mirrorCutoff() {
  const d = new Date();
  d.setMonth(d.getMonth() - MIRROR_MONTHS);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
const trongCuaSo = txs => txs.filter(t => t && Number(t.ts) >= mirrorCutoff());
const bam = t => createHash('sha256').update(t).digest('base64url').slice(0, 22);
let seq = 0;

const send = (res, obj) => {
  const body = JSON.stringify(obj);
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
  }).end(body);
};

const dem = {};   // đếm số lần gọi từng hành động, để kiểm thử chứng minh được
                  // rằng làm mới nhẹ KHÔNG tải cả cuốn sổ về

function handle(req, res, params) {
  if (String(params.token || '') !== TOKEN) {
    return send(res, { ok: false, error: 'Mã bảo vệ (token) không đúng.' });
  }
  const act = String(params.action || '');
  if (act[0] !== '_') dem[act] = (dem[act] || 0) + 1;
  const pending = () => db.inbox.filter(i => i.status !== 'xong');

  switch (params.action) {
    case 'ping':
      return send(res, {
        ok: true, version: 2, sheet: 'Sổ Chi Tiêu (giả lập)',
        inboxCho: pending().length,
        giaoDichDaLuu: db.backup?.transactions?.length || 0,
        capNhatLuc: db.backup?.exportedAt || null,
      });

    case 'pull': {
      const txs = db.backup?.transactions || [];
      const canCo = trongCuaSo(txs);          // chỉ xét phần đáng lẽ có trong bảng chiếu
      const present = new Set(db.mirror);
      // Tab chưa từng được ghi -> không kết luận gì. Đã ghi rồi mà giờ rỗng
      // -> người dùng vừa xoá sạch bảng, phải báo lên chứ không lờ đi.
      const trong = db.mirrorWritten && !db.mirror.length && canCo.length > 0;
      return send(res, {
        ok: true, data: db.backup,
        inbox: pending().map(({ id, at, src, text }) => ({ id, at, src, text })),
        backupAt: db.backupAt,
        mirrorRows: db.mirrorWritten ? db.mirror.length : -1,
        deleted: {
          ids: trong ? canCo.map(t => t.id)
             : db.mirror.length ? canCo.filter(t => !present.has(t.id)).map(t => t.id) : [],
          mirrorRows: db.mirror.length,
          backupRows: canCo.length,
          mirrorEmpty: trong,
          months: MIRROR_MONTHS,
        },
      });
    }

    // Làm mới nhẹ: chỉ hộp thư + hai con số O(1) để app biết có cần đối chiếu đầy đủ.
    case 'pullInbox':
      // giả lập bản Apps Script cũ chưa biết hành động này
      if (db.scriptCu) return send(res, { ok: false, error: 'Hành động không hợp lệ: pullInbox' });
      return send(res, {
        ok: true,
        inbox: pending().map(({ id, at, src, text }) => ({ id, at, src, text })),
        backupAt: db.backupAt,
        mirrorRows: db.mirrorWritten ? db.mirror.length : -1,
      });

    case 'push': {
      const d = params.data;
      if (!d || d.app !== 'so-chi-tieu') return send(res, { ok: false, error: 'Dữ liệu không đúng định dạng.' });
      const moi = (d.transactions || []).length;
      const cu = db.backup?.transactions?.length || 0;
      const force = params.force === true || params.force === 'true';
      if (!force && cu >= 20 && moi < cu * 0.5) {
        return send(res, { ok: false, code: 'SHRINK', moi, cu,
          error: `Bản gửi lên chỉ có ${moi} giao dịch trong khi bản đang lưu có ${cu}.` });
      }
      db.backup = d;
      // tab GiaoDich bị ghi đè toàn bộ, nhưng chỉ chiếu cửa sổ gần đây
      db.mirror = trongCuaSo(d.transactions || []).map(t => t.id);
      db.mirrorWritten = true;
      db.backupAt = Date.now();
      return send(res, {
        ok: true, saved: (d.transactions || []).length,
        mirrored: db.mirror.length, backupAt: db.backupAt,
      });
    }

    case 'inbox': {
      const text = String(params.text ?? '').trim();
      if (!text) return send(res, { ok: false, error: 'Không có nội dung.' });
      const h = bam(text);
      const trung = db.inbox.find(i => i.hash === h && Date.now() - i.at < 10 * 60 * 1000);
      if (trung) return send(res, { ok: true, id: trung.id, trung: true });
      const id = 'in_' + (++seq);
      db.inbox.push({ id, at: Date.now(), src: String(params.src || 'shortcut'), text, status: 'moi', hash: h });
      return send(res, { ok: true, id, trung: false });
    }

    case 'ack': {
      if (db.ackLoi) return send(res, { ok: false, error: 'Giả vờ hỏng để kiểm thử.' });
      const want = new Set((params.ids || []).map(String));
      let n = 0;
      for (const it of db.inbox) if (want.has(it.id) && it.status !== 'xong') { it.status = 'xong'; n++; }
      // db.ackCham: giả lập Apps Script trả lời chậm, để kiểm thử chứng minh
      // được rằng màn hình KHÔNG đứng chờ lệnh đánh dấu này.
      if (db.ackCham) return setTimeout(() => send(res, { ok: true, updated: n }), db.ackCham);
      return send(res, { ok: true, updated: n });
    }

    // chỉ dùng cho kiểm thử: bắt lệnh 'ack' hỏng, để thử hàng chờ đánh dấu lại
    case '__ackLoi': {
      db.ackLoi = !!params.on;
      return send(res, { ok: true, ackLoi: db.ackLoi });
    }

    // chỉ dùng cho kiểm thử: bắt lệnh 'ack' trả lời chậm bao nhiêu mili giây
    case '__chamAck': {
      db.ackCham = Number(params.ms) || 0;
      return send(res, { ok: true, ackCham: db.ackCham });
    }

    // chỉ dùng cho kiểm thử: giả lập người dùng xoá hàng trong Google Sheet
    case '__xoaHang': {
      const want = new Set((params.ids || []).map(String));
      const before = db.mirror.length;
      db.mirror = db.mirror.filter(id => !want.has(id));
      return send(res, { ok: true, removed: before - db.mirror.length, mirrorRows: db.mirror.length });
    }

    // chỉ dùng cho kiểm thử: đọc và đặt lại bộ đếm hành động
    case '__dem': {
      const ban = { ...dem };
      if (params.reset) for (const k of Object.keys(dem)) delete dem[k];
      return send(res, { ok: true, dem: ban });
    }

    // chỉ dùng cho kiểm thử: giả lập bản Apps Script cũ / mới
    case '__scriptCu':
      db.scriptCu = params.on === true || params.on === 'true';
      return send(res, { ok: true, scriptCu: !!db.scriptCu });

    // chỉ dùng cho kiểm thử: giả lập một máy khác vừa ghi đè bản sao lưu
    case '__doiBackup':
      db.backupAt = Date.now() + 1000;
      return send(res, { ok: true, backupAt: db.backupAt });

    // giả lập bảng tính hỏng / lỡ tay xoá sạch
    case '__xoaSach':
      db.mirror = [];
      return send(res, { ok: true, mirrorRows: 0 });

    default:
      return send(res, { ok: false, error: 'Hành động không hợp lệ: ' + params.action });
  }
}

createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    return res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
    }).end();
  }
  const url = new URL(req.url, 'http://x');
  if (req.method === 'GET') {
    return handle(req, res, Object.fromEntries(url.searchParams));
  }
  let body = '';
  req.on('data', c => { body += c; if (body.length > 8e6) req.destroy(); });
  req.on('end', () => {
    let params = {};
    try { params = JSON.parse(body); }
    catch { params = Object.fromEntries(new URLSearchParams(body)); }
    handle(req, res, params);
  });
}).listen(PORT, '127.0.0.1', () => {
  console.log(`mock Apps Script: http://127.0.0.1:${PORT}/exec   token=${TOKEN}`);
});
