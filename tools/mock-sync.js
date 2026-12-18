/* ============================================================
   mock-sync.js — máy chủ giả, bắt chước đúng giao thức của
   google-apps-script/Code.gs để kiểm thử đồng bộ mà không cần
   tài khoản Google.
   Chạy:  node tools/mock-sync.js [cổng] [token]
   ============================================================ */

import { createServer } from 'node:http';

const PORT = Number(process.argv[2]) || 8111;
const TOKEN = process.argv[3] || 'token-thu-nghiem-123456789';

const db = { backup: null, inbox: [] };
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

function handle(req, res, params) {
  if (String(params.token || '') !== TOKEN) {
    return send(res, { ok: false, error: 'Mã bảo vệ (token) không đúng.' });
  }
  const pending = () => db.inbox.filter(i => i.status !== 'xong');

  switch (params.action) {
    case 'ping':
      return send(res, {
        ok: true, version: 2, sheet: 'Sổ Chi Tiêu (giả lập)',
        inboxCho: pending().length,
        giaoDichDaLuu: db.backup?.transactions?.length || 0,
        capNhatLuc: db.backup?.exportedAt || null,
      });

    case 'pull':
      return send(res, {
        ok: true, data: db.backup,
        inbox: pending().map(({ id, at, src, text }) => ({ id, at, src, text })),
      });

    case 'push': {
      const d = params.data;
      if (!d || d.app !== 'so-chi-tieu') return send(res, { ok: false, error: 'Dữ liệu không đúng định dạng.' });
      db.backup = d;
      return send(res, { ok: true, saved: (d.transactions || []).length });
    }

    case 'inbox': {
      const text = String(params.text ?? '').trim();
      if (!text) return send(res, { ok: false, error: 'Không có nội dung.' });
      const id = 'in_' + (++seq);
      db.inbox.push({ id, at: Date.now(), src: String(params.src || 'shortcut'), text, status: 'moi' });
      return send(res, { ok: true, id });
    }

    case 'ack': {
      const want = new Set((params.ids || []).map(String));
      let n = 0;
      for (const it of db.inbox) if (want.has(it.id) && it.status !== 'xong') { it.status = 'xong'; n++; }
      return send(res, { ok: true, updated: n });
    }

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
