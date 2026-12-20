/* ============================================================
   test-update.js — app có tự lên bản mới không?

   Dựng lại đúng cảnh người dùng gặp trên iPhone:
     · máy chủ trả Cache-Control: max-age=600 y như GitHub Pages
     · app đã được "Thêm vào Màn hình chính", service worker đang giữ bản cũ
     · người làm ra bản mới, đẩy lên, rồi người dùng mở app

   Phải thấy: app TỰ tải lại và chạy bản mới, không cần thoát app.

   Chạy:  node tools/test-update.js
   ============================================================ */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8123;

let pass = 0; const problems = [];
const ok = (ten, dung, chiTiet = '') => {
  if (dung) { pass++; console.log(`  ✓ ${ten}`); }
  else { problems.push(ten); console.log(`  ✗ ${ten}${chiTiet ? ' — ' + chiTiet : ''}`); }
};

/* ---- máy chủ bắt chước GitHub Pages, có thể "phát hành bản mới" ---- */
const thay = new Map();          // đường dẫn -> nội dung ghi đè
let demTai = {};                 // đếm số lần mỗi tệp thật sự bị hỏi tới

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png' };

const web = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  demTai[p] = (demTai[p] || 0) + 1;
  let body = thay.get(p);
  if (body == null) {
    const f = normalize(join(ROOT, p));
    if (!f.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    body = await readFile(f).catch(() => null);
    if (body == null) { res.writeHead(404).end('not found'); return; }
  }
  res.writeHead(200, {
    'Content-Type': MIME[extname(p)] || 'application/octet-stream',
    // ĐÂY là cái bẫy: y hệt GitHub Pages, Safari được phép giữ 10 phút
    'Cache-Control': 'max-age=600',
  });
  res.end(body);
});
await new Promise(r => web.listen(PORT, r));

const B = await launch({ port: 9340, profile: 'update' });
const url = `http://127.0.0.1:${PORT}/index.html`;

try {
  console.log('\n── lần cài đặt đầu tiên ──');
  await B.go(url, 1200);
  await B.ev(`new Promise(r => { const t = setInterval(() => {
      if (window.__app?.store?.state?.ready) { clearInterval(t); r(1); } }, 100); })`);
  // chờ service worker giành quyền điều khiển trang
  await B.ev(`navigator.serviceWorker.ready.then(() => 1)`);
  await sleep(800);
  await B.go(url, 1800);          // tải lại: giờ trang do service worker phục vụ
  await B.ev(`new Promise(r => { const t = setInterval(() => {
      if (window.__app?.store?.state?.ready) { clearInterval(t); r(1); } }, 100); })`);

  const banDau = await B.ev(`(async () => (await import('./js/version.js')).APP_VERSION)()`);
  ok('app chạy được và có service worker điều khiển',
     !!banDau && (await B.ev('!!navigator.serviceWorker.controller')), String(banDau));

  /* ---- phát hành "bản mới" ---- */
  console.log('\n── phát hành bản mới trong lúc app đang mở ──');
  const swCu = await readFile(resolve(ROOT, 'sw.js'), 'utf8');
  const verCu = await readFile(resolve(ROOT, 'js/version.js'), 'utf8');
  thay.set('/sw.js', swCu.replace(/const VERSION = '[^']+'/, "const VERSION = 'v9.9.9'"));
  thay.set('/js/version.js', verCu.replace(/APP_VERSION\s*=\s*'[^']+'/, "APP_VERSION  = '9.9.9'"));

  // đánh dấu trang hiện tại; dấu này mất đi nghĩa là trang ĐÃ tự tải lại
  await B.ev(`window.__dauCu = 1; 1`);
  demTai = {};
  await B.ev(`navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => 1)`);

  let daTaiLai = false;
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    const con = await B.ev('window.__dauCu || 0').catch(() => 0);
    if (!con) { daTaiLai = true; break; }
  }
  ok('app TỰ tải lại, không cần thoát ra mở lại', daTaiLai);

  await B.ev(`new Promise(r => { const t = setInterval(() => {
      if (window.__app?.store?.state?.ready) { clearInterval(t); r(1); } }, 100); })`);
  const banSau = await B.ev(`(async () => (await import('./js/version.js')).APP_VERSION)()`);
  ok('và chạy đúng mã của bản mới', banSau === '9.9.9', `thấy ${banSau}`);

  const kho = await B.ev(`caches.keys()`);
  ok('kho bộ nhớ đệm đã đổi sang bản mới',
     kho.includes('so-chi-tieu-v9.9.9') && !kho.includes('so-chi-tieu-v' + banDau),
     JSON.stringify(kho));

  /* Bẫy bộ đệm HTTP: version.js đã nằm trong bộ đệm của trình duyệt với
     max-age=600 từ lần tải đầu. Nếu lúc cài không ép lấy từ mạng, nó sẽ
     nhặt lại đúng bản cũ đó — số phiên bản sẽ vẫn là bản cũ. */
  ok('vượt qua được bộ đệm HTTP 10 phút của trình duyệt', banSau === '9.9.9',
     'nếu hỏng: xem cache:"reload" trong sw.js');

  /* ---- không được cướp việc đang làm ---- */
  console.log('\n── đang dở việc thì phải chờ ──');
  ok('đang mở popup thì coi là bận',
     await B.ev(`(() => { const r = document.getElementById('sheet-root');
        r.innerHTML = '<div class="scrim"></div>';
        const ban = window.__app.dangBan();
        r.innerHTML = '';
        return ban === true && window.__app.dangBan() === false; })()`));

  // Đặt dấu lên trang, mở popup, rồi bảo app lên bản mới. Dấu còn nguyên
  // nghĩa là nó đã biết chờ.
  await B.ev(`window.__dauMoi = 1;
      document.getElementById('sheet-root').innerHTML = '<div class="scrim"></div>';
      window.__app.taiLaiKhiRanh(); 1`);
  await sleep(2500);
  const conNguyen = await B.ev('window.__dauMoi || 0');
  const coBao = await B.ev(`/bản mới/.test(document.getElementById('toast-root').textContent)`);
  ok('popup đang mở thì KHÔNG tải lại, chỉ nhắc một câu',
     conNguyen === 1 && coBao === true, `dấu=${conNguyen} báo=${coBao}`);

  await B.ev(`document.getElementById('sheet-root').innerHTML = ''; 1`);
  let daTaiSau = false;
  for (let i = 0; i < 12; i++) {
    await sleep(500);
    if (!(await B.ev('window.__dauMoi || 0').catch(() => 0))) { daTaiSau = true; break; }
  }
  ok('đóng popup xong thì tự tải lại ngay', daTaiSau);

  const loi = B.logs.filter(l => !/favicon|404/i.test(l));
  ok('không có ngoại lệ JavaScript', loi.length === 0, loi.join(' | '));
} finally {
  await B.close();
  web.close();
}

console.log(problems.length ? `\n❌  ${pass} đạt, ${problems.length} HỎNG\n` : `\n✅  ${pass} đạt\n`);
process.exit(problems.length ? 1 : 0);
