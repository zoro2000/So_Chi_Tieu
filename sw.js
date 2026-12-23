/* ============================================================
   sw.js — service worker: cho phép mở app khi không có mạng
   ============================================================ */

const VERSION = 'v1.14.1';
const CACHE = 'so-chi-tieu-' + VERSION;

const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/app.js',
  'js/util.js',
  'js/version.js',
  'js/db.js',
  'js/store.js',
  'js/parser.js',
  'js/categories.js',
  'js/charts.js',
  'js/ui.js',
  'js/ocr.js',
  'js/capture.js',
  'js/sync.js',
  'js/swipe.js',
  'js/lock.js',
  'js/pull.js',
  'js/views/overview.js',
  'js/views/transactions.js',
  'js/views/scan.js',
  'js/views/reports.js',
  'js/views/settings.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    /* cache:'reload' là BẮT BUỘC, không phải cho chắc.
       GitHub Pages trả về Cache-Control: max-age=600, nghĩa là Safari giữ mỗi
       tệp trong bộ đệm HTTP của nó 10 phút. Nếu cài bản mới mà không nói rõ
       "lấy từ mạng", chính lúc cài lại nhặt phải tệp cũ còn trong bộ đệm đó —
       service worker lên phiên bản mới nhưng bên trong vẫn là mã cũ.
       Lấy từng tệp thay vì addAll: thiếu một tệp thì vẫn cài được. */
    await Promise.all(SHELL.map(async (u) => {
      try {
        const res = await fetch(u, { cache: 'reload' });
        if (res && res.ok) await c.put(u, res);
      } catch { /* mất mạng giữa chừng: tệp này để lần sau */ }
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Dữ liệu OCR tải từ CDN: lưu lại để lần sau dùng offline
  const isOcrAsset = /tesseract|traineddata|tesseract\.js|unpkg|jsdelivr/i.test(url.href);

  if (url.origin === location.origin) {
    /* Tài nguyên của app: trả bản đã lưu NGAY (mở app không cần chờ mạng),
       đồng thời lấy bản mới về để dành cho lần sau — stale-while-revalidate.
       Hệ quả phải biết: lần mở này luôn là mã của lần trước. Bản mới chỉ thực
       sự chạy sau khi service worker mới cài xong và trang được tải lại; việc
       tải lại đó do theoDoiBanMoi() trong app.js lo, tự động. */
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req, { ignoreSearch: url.pathname.endsWith('/') });
      const net = fetch(req).then(res => {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => null);
      return cached || (await net) || cache.match('index.html');
    })());
    return;
  }

  if (isOcrAsset) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
        return res;
      } catch {
        return new Response('', { status: 504 });
      }
    })());
  }
});
