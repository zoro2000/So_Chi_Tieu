/* ============================================================
   test-lock.js — khoá app bằng mã PIN / Face ID

   Face ID thử được thật: Chrome có "bộ xác thực ảo" qua giao thức CDP,
   đóng đúng vai con chip trong iPhone. Nên đường WebAuthn không phải
   đoán mò, dù máy chạy kiểm thử chẳng có Face ID nào.

   Địa chỉ phải là localhost chứ không phải 127.0.0.1: WebAuthn đòi tên
   miền hợp lệ làm "chủ thể", mà địa chỉ IP thì không phải tên miền.

   Chạy:  node tools/test-lock.js
   ============================================================ */

import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.js';
import { writeFileSync, mkdirSync } from 'node:fs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8131;
const URL_ = `http://localhost:${PORT}/index.html`;
const PIN = '481592';

let pass = 0; const problems = [];
const ok = (ten, dung, chiTiet = '') => {
  if (dung) { pass++; console.log(`  ✓ ${ten}`); }
  else { problems.push(ten); console.log(`  ✗ ${ten}${chiTiet ? ' — ' + chiTiet : ''}`); }
};

const web = spawn(process.execPath, [resolve(ROOT, 'tools/serve.js'), String(PORT)], { stdio: 'ignore' });
await sleep(700);

const B = await launch({ port: 9350, profile: 'lock' });
const sanSang = () => B.ev(`new Promise(r => { const t = setInterval(() => {
    if (window.__app?.store?.state?.ready) { clearInterval(t); r(1); } }, 100); })`);
const coKhoa = () => B.ev(`!!document.getElementById('lock-root')`);
const go = async (pin) => {
  for (const c of pin) {
    await B.ev(`document.querySelector('#lock-root [data-key="${c}"]').click(); 1`, false);
    await sleep(60);
  }
  await sleep(700);     // PBKDF2 210k vòng mất một nhịp
};

try {
  console.log('\n── chưa bật thì không có gì đổi ──');
  await B.go(URL_, 1500);
  await sanSang();
  ok('mặc định KHÔNG khoá, mở app là vào thẳng', (await coKhoa()) === false);

  console.log('\n── bật khoá bằng mã PIN ──');
  await B.ev(`window.__app.lock.batKhoa('${PIN}')`);
  ok('đã bật', await B.ev('window.__app.lock.daBat()'));
  ok('mã PIN KHÔNG nằm dạng chữ trong máy',
     !(await B.ev(`localStorage.getItem('so-chi-tieu-khoa').includes('${PIN}')`)));

  await B.go(URL_, 1500);
  ok('mở lại app thì bị chặn ở màn hình khoá', await coKhoa());
  ok('và nội dung sổ chưa được vẽ ra',
     (await B.ev(`document.getElementById('view').innerHTML.length`)) < 50);

  // chụp lại màn hình khoá, sáng và tối, để còn nhìn bằng mắt
  mkdirSync(resolve(ROOT, '.smoke'), { recursive: true });
  await go('48');            // vài chấm cho ảnh sống động
  for (const [che, ten] of [['light', 'sang'], ['dark', 'toi']]) {
    await B.ev(`document.documentElement.dataset.theme = '${che}'; 1`, false);
    await sleep(250);
    const r = await B.rpc('Page.captureScreenshot', { format: 'png' }, B.sessionId);
    writeFileSync(resolve(ROOT, '.smoke', `6-khoa-${ten}.png`), Buffer.from(r.data, 'base64'));
  }
  await B.ev(`delete document.documentElement.dataset.theme; 1`, false);
  await go('xx');            // xoá hai chấm vừa gõ, trả về trạng thái sạch

  console.log('\n── nhập sai / nhập đúng ──');
  await go('000000');
  ok('mã sai thì vẫn khoá', await coKhoa());
  ok('và báo sai rõ ràng',
     /không đúng/i.test(await B.ev(`document.querySelector('[data-sub]').textContent`)));

  await go(PIN);
  ok('mã đúng thì mở được', (await coKhoa()) === false);
  await sanSang();
  ok('mở xong thì sổ hiện ra',
     (await B.ev(`document.getElementById('view').innerHTML.length`)) > 400);

  console.log('\n── sai nhiều lần thì phải chờ ──');
  await B.go(URL_, 1500);
  for (let i = 0; i < 5; i++) await go('000000');
  ok('sai 5 lần thì bị bắt chờ', (await B.ev('window.__app.lock.conChoBaoLau()')) > 0);
  ok('màn hình nói rõ còn phải chờ bao lâu',
     /thử lại sau/i.test(await B.ev(`document.querySelector('[data-sub]').textContent`)));
  await go(PIN);
  ok('đang trong giờ phạt thì mã đúng cũng không vào được', await coKhoa());

  // đặt lại mã PIN để xoá bộ đếm sai, rồi vào tiếp
  await B.ev(`window.__app.lock.batKhoa('${PIN}')`);
  await go(PIN);
  ok('hết phạt thì mã đúng vào được', (await coKhoa()) === false);

  console.log('\n── che màn hình khi lui xuống nền ──');
  await B.ev(`window.__app.lock.datTreHan(60000); 1`);
  await B.ev(`Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange')); 1`, false);
  await sleep(400);
  ok('vừa rời app là che ngay (ảnh trong bộ chuyển app không lộ gì)', await coKhoa());

  await B.ev(`Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange')); 1`, false);
  await sleep(500);
  ok('quay lại ngay thì gỡ tấm che, không bắt nhập lại', (await coKhoa()) === false);

  await B.ev(`window.__app.lock.datTreHan(0); 1`);
  await B.ev(`Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange')); 1`, false);
  await sleep(300);
  await B.ev(`Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange')); 1`, false);
  await sleep(500);
  ok('đặt "khoá ngay" thì quay lại là phải mở khoá lại', await coKhoa());
  await go(PIN);

  /* ---------- Face ID, bằng con chip giả của Chrome ---------- */
  console.log('\n── Face ID (bộ xác thực ảo) ──');
  await B.rpc('WebAuthn.enable', {}, B.sessionId);
  const { authenticatorId } = await B.rpc('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2', transport: 'internal',
      hasResidentKey: false, hasUserVerification: true,
      isUserVerified: true, automaticPresenceSimulation: true,
    },
  }, B.sessionId);
  ok('dựng được bộ xác thực ảo', !!authenticatorId);

  await B.ev(`window.__app.lock.datTreHan(60000); 1`);
  const dangKy = await B.ev(`window.__app.lock.dangKyFaceId().then(() => 'xong', e => 'loi: ' + e.message)`);
  ok('đăng ký Face ID thành công', dangKy === 'xong', String(dangKy));
  ok('app nhớ là đã có Face ID', await B.ev('window.__app.lock.coFaceId()'));

  /* Face ID mở rất nhanh, nên phải dò ngay từ nhịp đầu mới thấy màn hình
     khoá. Chờ 1,5 giây rồi mới nhìn là nó mở xong từ lâu — lần đầu viết
     bài này tôi mắc đúng lỗi đó và tưởng sản phẩm hỏng. */
  await B.go(URL_, 60);
  let thayKhoa = false;
  for (let i = 0; i < 24 && !thayKhoa; i++) { thayKhoa = await coKhoa(); if (!thayKhoa) await sleep(25); }
  ok('màn hình khoá vẫn hiện ra trước đã', thayKhoa);
  await sleep(2500);          // màn hình khoá tự thử Face ID một lần
  ok('rồi Face ID tự mở, không phải gõ mã PIN', (await coKhoa()) === false);

  console.log('\n── tắt khoá ──');
  await B.ev(`window.__app.lock.tatKhoa(); 1`);
  await B.go(URL_, 1500);
  await sanSang();
  ok('tắt rồi thì mở app vào thẳng', (await coKhoa()) === false);
  ok('không còn dấu vết cấu hình khoá',
     (await B.ev(`localStorage.getItem('so-chi-tieu-khoa')`)) === null);

  const loi = B.logs.filter(l => !/favicon|404|sw\.js/i.test(l));
  ok('không có ngoại lệ JavaScript', loi.length === 0, loi.slice(0, 2).join(' | '));
} catch (err) {
  console.error('\n💥', err.message);
  problems.push('ngoại lệ: ' + err.message);
} finally {
  await B.close();
  web.kill();
}

console.log(problems.length
  ? `\n❌  ${pass} đạt, ${problems.length} HỎNG:\n   - ` + problems.join('\n   - ') + '\n'
  : `\n✅  ${pass} đạt\n`);
process.exit(problems.length ? 1 : 0);
