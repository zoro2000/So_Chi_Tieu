/* ============================================================
   test-version.js — số phiên bản phải khớp ở MỌI nơi
   ------------------------------------------------------------
   Người dùng nhìn số phiên bản ở Cài đặt để biết iPhone đã nuốt
   bản mới chưa. Nếu số đó lệch với sw.js thì nó nói dối, mà lời
   nói dối ấy còn tệ hơn là không hiện gì cả. Bài kiểm thử này
   chạy trước mọi bài khác (npm test) nên quên là biết ngay.

        node tools/test-version.js
   ============================================================ */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const GOC = join(dirname(fileURLToPath(import.meta.url)), '..');
const doc = (p) => readFileSync(join(GOC, p), 'utf8');

let dat = 0, hong = 0;
const ok = (ten, dung, chiTiet = '') => {
  if (dung) { dat++; console.log('  ✓ ' + ten); }
  else { hong++; console.log('  ✗ ' + ten + (chiTiet ? '\n      ' + chiTiet : '')); }
};

console.log('\nPhiên bản app\n');

const version  = doc('js/version.js');
const sw       = doc('sw.js');
const settings = doc('js/views/settings.js');
const pkg      = JSON.parse(doc('package.json'));

const mApp = version.match(/APP_VERSION\s*=\s*'([^']+)'/);
ok('js/version.js có APP_VERSION', !!mApp);
const v = mApp ? mApp[1] : '';

ok('APP_VERSION đúng dạng x.y.z (không kèm chữ v)', /^\d+\.\d+\.\d+$/.test(v), 'đang là: ' + v);

const mSw = sw.match(/VERSION\s*=\s*'([^']+)'/);
ok('sw.js VERSION khớp APP_VERSION', mSw && mSw[1] === 'v' + v,
   `sw.js = ${mSw ? mSw[1] : '(không thấy)'} · version.js = v${v}`);

ok('package.json version khớp', pkg.version === v,
   `package.json = ${pkg.version} · version.js = ${v}`);

/* Thiếu dòng này trong SHELL thì mở app lúc mất mạng sẽ trắng màn hình:
   settings.js nhập version.js, mà service worker lại không có nó trong kho. */
ok("sw.js nạp sẵn 'js/version.js' vào bộ nhớ đệm", /'js\/version\.js'/.test(sw));

const mNgay = version.match(/APP_RELEASED\s*=\s*'([^']+)'/);
ok('APP_RELEASED đúng dạng YYYY-MM-DD', mNgay && /^\d{4}-\d{2}-\d{2}$/.test(mNgay[1]),
   'đang là: ' + (mNgay ? mNgay[1] : '(không thấy)'));

/* Số có đúng mà màn hình Cài đặt không hiện thì cũng bằng không. */
ok('Cài đặt nhập APP_VERSION từ version.js',
   /import\s*\{[^}]*APP_VERSION[^}]*\}\s*from\s*'\.\.\/version\.js'/.test(settings));
ok('Cài đặt in APP_VERSION ra mục "Phiên bản & giấy phép"',
   /Phiên bản &amp; giấy phép/.test(settings) && /\$\{esc\(APP_VERSION\)\}/.test(settings));

console.log(`\n${dat}/${dat + hong} đạt` + (hong ? ` — ${hong} HỎNG\n` : '\n'));
process.exit(hong ? 1 : 0);
