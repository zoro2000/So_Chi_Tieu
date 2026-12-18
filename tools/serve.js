/* ============================================================
   serve.js — máy chủ tĩnh để chạy thử trên máy tính / mạng LAN
   Chạy:  npm run serve      (mặc định cổng 8080)
          npm run serve -- 3000
   ============================================================ */

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve, normalize } from 'node:path';
import { networkInterfaces } from 'node:os';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2]) || 8080;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.wasm': 'application/wasm', '.traineddata': 'application/octet-stream',
  '.gz': 'application/gzip',
};

const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(ROOT, p));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end('Forbidden'); return; }

    const st = await stat(file).catch(() => null);
    if (!st || !st.isFile()) {
      // Chỉ các đường dẫn KHÔNG có phần mở rộng mới quay về index.html;
      // tệp thiếu thật sự phải trả 404 để lỗi lộ ra ngay.
      if (extname(file)) { res.writeHead(404).end('404 ' + p); return; }
      const idx = await readFile(join(ROOT, 'index.html'));
      res.writeHead(200, { 'content-type': MIME['.html'] }).end(idx);
      return;
    }
    const body = await readFile(file);
    res.writeHead(200, {
      'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-cache',
      'service-worker-allowed': '/',
    }).end(body);
  } catch (err) {
    res.writeHead(500).end('Lỗi: ' + err.message);
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(networkInterfaces()).flat()
    .filter(n => n && n.family === 'IPv4' && !n.internal).map(n => n.address);
  console.log(`\n  Sổ Chi Tiêu đang chạy:\n`);
  console.log(`    Máy này      http://localhost:${PORT}`);
  ips.forEach(ip => console.log(`    Điện thoại   http://${ip}:${PORT}`));
  console.log(`\n  (Ctrl+C để dừng)\n`);
  console.log(`  Lưu ý: iPhone chỉ cài được app lên Màn hình chính qua HTTPS.`);
  console.log(`  Dùng địa chỉ LAN ở trên để xem thử; muốn cài thật thì đưa thư mục này lên GitHub Pages.\n`);
});
