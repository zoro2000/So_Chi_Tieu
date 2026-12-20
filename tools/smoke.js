/* ============================================================
   smoke.js — chạy app thật trong Chrome headless, nạp dữ liệu mẫu,
   chụp ảnh từng màn hình và báo mọi lỗi JavaScript.
   Chạy:  node tools/smoke.js [cổng]
   ============================================================ */

import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = resolve(ROOT, '.smoke');
const PORT = Number(process.argv[2]) || 8099;
const CDP = 9223;
const URL_APP = `http://localhost:${PORT}/`;

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(p => existsSync(p));
if (!CHROME) { console.error('Không tìm thấy Chrome'); process.exit(2); }

mkdirSync(SHOTS, { recursive: true });
const PROFILE = resolve(tmpdir(), 'so-chi-tieu-smoke');
rmSync(PROFILE, { recursive: true, force: true });

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP}`, `--user-data-dir=${PROFILE}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu',
  '--window-size=430,932', '--force-device-scale-factor=2',
  '--hide-scrollbars', '--disable-extensions',
  'about:blank',
], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function cdpURL() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${CDP}/json/version`);
      return (await r.json()).webSocketDebuggerUrl;
    } catch { await sleep(250); }
  }
  throw new Error('Chrome không mở được cổng gỡ lỗi');
}

let id = 0;
function rpc(ws, method, params = {}, sessionId) {
  const msgId = ++id;
  return new Promise((res, rej) => {
    const onMsg = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id !== msgId) return;
      ws.removeEventListener('message', onMsg);
      m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result);
    };
    ws.addEventListener('message', onMsg);
    ws.send(JSON.stringify({ id: msgId, method, params, sessionId }));
  });
}

const problems = [];
let pass = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { problems.push(name + (detail ? ' — ' + detail : '')); console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
};

const SEED = `
(async () => {
  const S = window.__app.store;
  const cats = S.state.categories.filter(c => c.type === 'expense' && !c.isOther);
  const pick = n => cats[n % cats.length].id;
  const now = new Date();
  const drafts = [];
  let k = 0;
  for (let back = 0; back < 7; back++) {
    const base = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const days = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
    const nTx = 14 + (back * 3) % 9;
    for (let i = 0; i < nTx; i++) {
      k++;
      const d = new Date(base.getFullYear(), base.getMonth(), 1 + (i * 2 + back) % days, 9 + i % 11, (i * 7) % 60);
      if (d > now) continue;
      drafts.push({
        amount: Math.round((25 + ((k * 37) % 180)) * 1000 * (1 + (k % 5) * 0.6)),
        direction: 'expense', categoryId: pick(k * 3 + back), ts: d.getTime(),
        note: ['An trua', 'Do xang', 'Sieu thi cuoi tuan', 'Ca phe', 'Tien dien', 'Mua sam online', 'Thuoc'][k % 7],
        source: 'manual', bank: ['Vietcombank', 'Techcombank', 'MB Bank'][k % 3],
      });
    }
    drafts.push({
      amount: 18000000 + back * 250000, direction: 'income',
      categoryId: S.state.categories.find(c => c.id === 'i_salary').id,
      ts: new Date(base.getFullYear(), base.getMonth(), 5, 9, 0).getTime(),
      note: 'Cong ty tra luong', source: 'manual',
    });
  }
  // một khoản chưa phân loại trong tháng này
  drafts.push({ amount: 2000000, direction: 'expense', categoryId: null, ts: Date.now() - 36e5,
                note: 'CK', source: 'ocr', raw: 'ACB -2,000,000VND ND: CK' });
  await S.addMany(drafts);
  // đặt ngân sách cho 2 hạng mục
  const food = S.catById('c_food'); if (food) { food.budget = 3000000; await S.saveCategory(food); }
  const tr = S.catById('c_transport'); if (tr) { tr.budget = 1200000; await S.saveCategory(tr); }
  return drafts.length;
})()
`;

(async () => {
  const wsUrl = await cdpURL();
  const ws = new WebSocket(wsUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));

  const { targetId } = await rpc(ws, 'Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await rpc(ws, 'Target.attachToTarget', { targetId, flatten: true });

  const logs = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
      logs.push(m.params.type.toUpperCase() + ': ' + m.params.args.map(a => a.value ?? a.description ?? '').join(' '));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      logs.push('EXCEPTION: ' + (d.exception?.description || d.text));
    }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      logs.push('LOG: ' + m.params.entry.text + ' @ ' + (m.params.entry.url || ''));
    }
  });

  await rpc(ws, 'Browser.grantPermissions', {
    origin: URL_APP.replace(/\/$/, ''),
    permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
  }).catch(() => {});
  await rpc(ws, 'Runtime.enable', {}, sessionId);
  await rpc(ws, 'Log.enable', {}, sessionId);
  await rpc(ws, 'Page.enable', {}, sessionId);
  await rpc(ws, 'Emulation.setDeviceMetricsOverride',
    { width: 430, height: 932, deviceScaleFactor: 2, mobile: true }, sessionId);

  console.log('\n── nạp app ──');
  await rpc(ws, 'Page.navigate', { url: URL_APP }, sessionId);
  await sleep(2500);

  const evalJS = async (expr, awaitPromise = true) => {
    const r = await rpc(ws, 'Runtime.evaluate',
      { expression: expr, awaitPromise, returnByValue: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };

  ok('app khởi động được', await evalJS('!!window.__app'));
  ok('kho dữ liệu sẵn sàng', await evalJS('window.__app.store.state.ready'));
  ok('có hạng mục mặc định', (await evalJS('window.__app.store.state.categories.length')) >= 25);

  console.log('\n── nạp dữ liệu mẫu ──');
  const n = await evalJS(SEED);
  ok(`tạo ${n} giao dịch mẫu`, n > 80);

  const shot = async (name) => {
    const r = await rpc(ws, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, sessionId);
    writeFileSync(resolve(SHOTS, name + '.png'), Buffer.from(r.data, 'base64'));
  };

  console.log('\n── duyệt từng màn hình ──');
  for (const route of ['overview', 'tx', 'reports', 'scan', 'settings']) {
    await evalJS(`window.__app.navigate('${route}')`, false);
    await sleep(900);
    const html = await evalJS('document.getElementById("view").innerHTML.length');
    ok(`màn hình "${route}" có nội dung`, html > 400, `${html} ký tự`);
    await shot('1-' + route);
  }

  // báo cáo: thử cả 3 thẻ
  await evalJS(`window.__app.navigate('reports')`, false); await sleep(700);
  for (const tab of ['category', 'year', 'month']) {
    await evalJS(`document.querySelector('[data-tab="${tab}"]').click()`, false);
    await sleep(900);
    const len = await evalJS('document.getElementById("view").innerHTML.length');
    ok(`báo cáo "${tab}" hiển thị`, len > 800, `${len} ký tự`);
    await shot('2-report-' + tab);
  }

  // báo cáo: biểu đồ chi theo từng ngày của tháng đang chọn
  console.log('\n── chi theo từng ngày (Báo cáo) ──');
  const cardNgay = `[...document.querySelectorAll('#view section.card')]
      .find(c => c.querySelector('.card-title')?.textContent.trim() === 'Chi theo từng ngày')`;
  ok('Báo cáo có thẻ "Chi theo từng ngày"', await evalJS(`!!(${cardNgay})`));

  const soCot = await evalJS(`(${cardNgay}).querySelectorAll('svg.viz .hit').length`);
  const soNgay = await evalJS(`(() => { const [y, m] = window.__app.app.month.split('-').map(Number);
      return new Date(y, m, 0).getDate(); })()`);
  ok('đủ một cột cho mỗi ngày trong tháng', soCot === soNgay, `${soCot} cột / ${soNgay} ngày`);
  ok('có đường trung bình mỗi ngày', await evalJS(`!!(${cardNgay}).querySelector('svg.viz .refline')`));
  ok('có bảng số liệu theo ngày', await evalJS(`!!(${cardNgay}).querySelector('[data-toggle-table]')`));
  ok('ngày chưa tới được ghi chú riêng',
     await evalJS(`[...(${cardNgay}).querySelectorAll('svg.viz .hit')]
        .some(h => h.dataset.extra === 'chưa tới ngày này' || h.dataset.extra === 'không chi tiêu')`));

  // đổi tháng -> biểu đồ phải vẽ lại theo tháng mới
  const thangCu = await evalJS('window.__app.app.month');
  await evalJS(`document.querySelector('#view [data-mstep="-1"]').click()`, false);
  await sleep(900);
  const thangMoi = await evalJS('window.__app.app.month');
  ok('bấm ◀ đổi sang tháng trước', thangMoi !== thangCu, `${thangCu} → ${thangMoi}`);
  const soCot2 = await evalJS(`(${cardNgay}).querySelectorAll('svg.viz .hit').length`);
  const soNgay2 = await evalJS(`(() => { const [y, m] = window.__app.app.month.split('-').map(Number);
      return new Date(y, m, 0).getDate(); })()`);
  ok('biểu đồ vẽ lại đúng số ngày của tháng mới', soCot2 === soNgay2, `${soCot2} cột / ${soNgay2} ngày`);
  ok('tiêu đề thẻ đổi theo tháng đang chọn',
     await evalJS(`(${cardNgay}).querySelector('.card-sub').textContent
        .includes('Tháng ' + Number(window.__app.app.month.slice(5)))`));
  await shot('2-report-ngay');
  await evalJS(`document.querySelector('#view [data-mstep="1"]').click()`, false);
  await sleep(700);

  /* ── số phiên bản ở Cài đặt ──
     test-version.js đã so các tệp với nhau, nhưng chỉ chạy thật trong trình
     duyệt mới biết con số có đến được mắt người dùng hay không. */
  console.log('\n── phiên bản ở Cài đặt ──');
  await evalJS(`window.__app.navigate('settings')`, false); await sleep(900);
  const mucVer = `[...document.querySelectorAll('#view details.faq')]
      .find(d => d.querySelector('summary')?.textContent.includes('Phiên bản'))`;
  ok('Cài đặt có mục "Phiên bản & giấy phép"', await evalJS(`!!(${mucVer})`));
  await evalJS(`(${mucVer}).open = true`, false); await sleep(300);
  const chuVer = await evalJS(`(${mucVer}).querySelector('[data-appver]')?.textContent || ''`);
  const verThat = await evalJS(`(async () => (await import('./js/version.js')).APP_VERSION)()`);
  ok('hiện đúng số phiên bản đang chạy', chuVer.includes('v' + verThat),
     `thấy "${chuVer.replace(/\s+/g, ' ').trim()}" · version.js = ${verThat}`);
  ok('không còn số phiên bản cứng cũ',
     !(await evalJS(`/Sổ Chi Tiêu 1\\.0\\b/.test(document.getElementById('view').textContent)`)));
  await evalJS(`(${mucVer}).scrollIntoView({ block: 'center' })`, false); await sleep(400);
  await shot('3-phien-ban');

  /* ── vuốt trái một dòng: Sửa / Xoá, và hoàn tác ── */
  console.log('\n── vuốt trái để sửa / xoá ──');
  await evalJS(`window.__app.navigate('tx')`, false); await sleep(1000);

  // cử chỉ vuốt thật: dựng lại chuỗi chạm trên đúng toạ độ của dòng đầu tiên
  const VUOT = `async function vuotTrai(hang, xa) {
      const r = hang.getBoundingClientRect();
      const y = Math.round(r.top + r.height / 2);
      const x0 = Math.round(r.right - 30);
      const mk = (x) => new Touch({ identifier: 7, target: hang, clientX: x, clientY: y });
      const ev = (n, t) => hang.dispatchEvent(new TouchEvent(n, {
        touches: n === 'touchend' ? [] : [t], changedTouches: [t], bubbles: true, cancelable: true }));
      ev('touchstart', mk(x0));
      for (let i = 1; i <= 10; i++) {
        ev('touchmove', mk(x0 - xa * i / 10));
        await new Promise(r2 => setTimeout(r2, 12));
      }
      ev('touchend', mk(x0 - xa));
      await new Promise(r2 => setTimeout(r2, 320));
    }`;

  const moRa = await evalJS(`(async()=>{
      ${VUOT}
      const hang = document.querySelector('#view [data-swipe]');
      if (!hang) return { loi: 'không thấy dòng nào' };
      await vuotTrai(hang, 120);
      const row = hang.querySelector('.list-row');
      return { mo: hang.classList.contains('mo'),
               dich: Math.round(row.getBoundingClientRect().left - hang.getBoundingClientRect().left),
               coNut: !!hang.querySelector('[data-xoa]') && !!hang.querySelector('[data-sua]') };
    })()`);
  ok('vuốt trái thì dòng dịch sang và lộ hai nút',
     moRa.mo === true && moRa.coNut === true && moRa.dich <= -150, JSON.stringify(moRa));

  // dòng đang mở: chạm vào nó là đóng lại, KHÔNG bật ra form sửa
  const chamDong = await evalJS(`(async()=>{
      const hang = document.querySelector('#view [data-swipe]');
      await new Promise(r => setTimeout(r, 450));   // qua khỏi chốt chặn chạm-giả
      hang.querySelector('.list-row').click();
      await new Promise(r => setTimeout(r, 350));
      return { mo: hang.classList.contains('mo'),
               form: !!document.querySelector('#sheet-root .sheet') };
    })()`);
  ok('chạm vào dòng đang mở thì đóng lại, không mở form sửa',
     chamDong.mo === false && chamDong.form === false, JSON.stringify(chamDong));

  // vuốt nhẹ chưa tới ngưỡng -> phải đàn về chỗ cũ
  const nhe = await evalJS(`(async()=>{
      ${VUOT}
      const hang = document.querySelector('#view [data-swipe]');
      await vuotTrai(hang, 25);
      return hang.classList.contains('mo');
    })()`);
  ok('vuốt nhẹ chưa tới ngưỡng thì đàn về chỗ cũ', nhe === false);

  // vuốt DỌC trên dòng -> không được kéo ngang (nếu không thì hỏng việc cuộn)
  const doc = await evalJS(`(async()=>{
      window.__app.swipe.dongHet();
      await new Promise(r => setTimeout(r, 300));
      const hang = document.querySelector('#view [data-swipe]');
      const r = hang.getBoundingClientRect();
      const x = Math.round(r.right - 30), y0 = Math.round(r.top + r.height / 2);
      const mk = (yy) => new Touch({ identifier: 8, target: hang, clientX: x, clientY: yy });
      const ev = (n, t) => hang.dispatchEvent(new TouchEvent(n, {
        touches: n === 'touchend' ? [] : [t], changedTouches: [t], bubbles: true, cancelable: true }));
      ev('touchstart', mk(y0));
      for (let i = 1; i <= 10; i++) { ev('touchmove', mk(y0 - 12 * i)); await new Promise(r2=>setTimeout(r2,10)); }
      ev('touchend', mk(y0 - 120));
      await new Promise(r2 => setTimeout(r2, 300));
      return hang.querySelector('.list-row').style.transform || 'none';
    })()`);
  ok('vuốt dọc trên dòng thì không kéo ngang', /^(none|translateX\(0)/.test(doc), doc);
  // mở lại một dòng rồi mới chụp, để ảnh cho thấy đúng hai nút
  await evalJS(`(async()=>{ ${VUOT}
      await vuotTrai(document.querySelector('#view [data-swipe]'), 120); })()`);
  await shot('4-vuot-trai');

  // xoá rồi hoàn tác
  const xoa = await evalJS(`(async()=>{
      ${VUOT}
      document.getElementById('toast-root').innerHTML = '';
      const hang = document.querySelector('#view [data-swipe]');
      const id = hang.querySelector('[data-tx]').dataset.tx;
      const truoc = (await window.__app.store.allTx()).length;
      await vuotTrai(hang, 120);
      document.querySelector('#view [data-xoa]').click();
      await new Promise(r => setTimeout(r, 700));
      const sau = (await window.__app.store.allTx()).length;
      const con = !!(await window.__app.store.getTx(id));
      return { id, truoc, sau, con, bao: document.getElementById('toast-root').textContent,
               coNut: !!document.querySelector('.toast-btn') };
    })()`);
  ok('bấm Xoá thì giao dịch biến mất ngay', xoa.sau === xoa.truoc - 1 && xoa.con === false,
     JSON.stringify(xoa));
  ok('và hiện lời báo kèm nút Hoàn tác', /Hoàn tác/.test(xoa.bao || '') && xoa.coNut === true,
     JSON.stringify(xoa.bao));
  await shot('5-hoan-tac');

  const hoan = await evalJS(`(async()=>{
      document.querySelector('.toast-btn').click();
      await new Promise(r => setTimeout(r, 800));
      const t = await window.__app.store.getTx(${JSON.stringify(xoa.id)});
      const bia = await window.__app.store.state;
      return { song: !!t, soLuong: (await window.__app.store.allTx()).length };
    })()`);
  ok('bấm Hoàn tác thì giao dịch sống lại', hoan.song === true && hoan.soLuong === xoa.truoc,
     JSON.stringify(hoan));

  // bia mộ phải bị gỡ, nếu không lần đồng bộ sau sẽ giết nó lần nữa
  const biaMo = await evalJS(`(async()=>{
      const d = await window.__app.store.exportAll();
      return (d.tombstones || []).some(b => b.key === 'tx:' + ${JSON.stringify(xoa.id)});
    })()`);
  ok('bia mộ đã được gỡ, đồng bộ sau không xoá lại', biaMo === false);

  await evalJS(`window.__app.navigate('overview')`, false); await sleep(600);

  // kiểm tra biểu đồ
  await evalJS(`window.__app.navigate('overview')`, false); await sleep(900);
  ok('có biểu đồ SVG', (await evalJS('document.querySelectorAll("svg.viz").length')) >= 3);
  ok('thanh xếp hạng vẽ đúng bề rộng',
     await evalJS(`[...document.querySelectorAll('.rank-row')].every(r => {
        const f = r.querySelector('.fill'), t = r.querySelector('.track');
        const w = f.getBoundingClientRect().width, tw = t.getBoundingClientRect().width;
        return w > 2 && w <= tw + 1; })`));
  ok('có bảng số liệu kèm theo', (await evalJS('document.querySelectorAll("[data-toggle-table]").length')) >= 3);
  ok('không có nhãn SVG bị tràn',
     await evalJS(`[...document.querySelectorAll('svg.viz text')].every(t => {
        const b = t.getBBox(), vb = t.ownerSVGElement.viewBox.baseVal;
        return b.x >= -2 && b.x + b.width <= vb.width + 2 && b.y >= -6 && b.y + b.height <= vb.height + 4; })`));

  // danh sách giao dịch: tiêu đề ngày không được đè lên dòng giao dịch
  await evalJS(`window.__app.navigate('tx')`, false); await sleep(900);
  ok('tiêu đề ngày không che dòng giao dịch',
     await evalJS(`[...document.querySelectorAll('.day-head')].every(h => {
        const row = h.parentElement.querySelector('.list .list-row');
        return !row || h.getBoundingClientRect().bottom <= row.getBoundingClientRect().top + 1; })`));
  ok('danh sách gom nhóm theo ngày', (await evalJS('document.querySelectorAll(".day-head").length')) >= 2);
  await shot('1b-tx-list');
  await evalJS(`window.__app.navigate('overview')`, false); await sleep(900);

  // popup phân loại
  await evalJS(`document.querySelector('[data-act="classify"]')?.click()`, false);
  await sleep(1100);
  ok('popup hỏi hạng mục mở được', await evalJS(`!!document.querySelector('.sheet .chipgrid')`));
  ok('nút Lưu bị khoá khi chưa chọn hạng mục',
     await evalJS(`document.querySelector('.sheet [data-save]')?.disabled === true`));
  await shot('3-popup-hang-muc');
  await evalJS(`document.querySelector('.sheet [data-cat]').click()`, false);
  await sleep(250);
  ok('chọn hạng mục xong thì mở khoá nút Lưu',
     await evalJS(`document.querySelector('.sheet [data-save]')?.disabled === false`));
  await evalJS(`document.querySelector('.sheet [data-save]').click()`, false);
  await sleep(1200);
  ok('lưu xong popup đóng lại', await evalJS(`!document.querySelector('.sheet')`));

  // deep link kiểu Shortcut
  console.log('\n── deep link từ Shortcuts ──');
  const link = URL_APP + '#add?src=shortcut&t=' + encodeURIComponent(
    'VCB: SD TK 0071000123456 -250,000VND luc 18-12-2026 12:04. SD 4,812,000VND. Ref 073821.ND CHUYEN TIEN AN TRUA');
  await rpc(ws, 'Page.navigate', { url: link }, sessionId);
  await sleep(3000);
  ok('deep link mở popup xác nhận', await evalJS(`!!document.querySelector('.sheet')`));
  ok('đọc đúng số tiền 250.000',
     await evalJS(`(document.querySelector('.receipt .amount')?.textContent||'').includes('250.000')`));
  await shot('4-deeplink');

  // chế độ tối
  await evalJS(`document.querySelector('.scrim')?.click()`, false); await sleep(500);
  await evalJS(`(async()=>{await window.__app.store.savePrefs({theme:'dark'});window.__app.ctx.applyTheme();await window.__app.ctx.refresh();})()`);
  await sleep(900);
  await shot('5-dark');
  ok('bật được chế độ tối', (await evalJS(`document.documentElement.getAttribute('data-theme')`)) === 'dark');

  // nút ghi biên lai nhanh + luồng dán
  console.log('\n── ghi biên lai nhanh ──');
  await evalJS(`window.__app.navigate('overview')`, false); await sleep(900);
  ok('có nút "Dán biên lai vừa chép"', await evalJS(`!!document.querySelector('[data-act="paste"]')`));
  ok('có nút "Đọc ảnh chụp màn hình"', await evalJS(`!!document.querySelector('[data-act="photo"]')`));

  // các nút trên thanh tiêu đề nằm NGOÀI #view — phải được gắn sự kiện
  for (const [route, label] of [['overview', 'Tổng quan'], ['tx', 'Giao dịch']]) {
    await evalJS(`window.__app.navigate('${route}')`, false); await sleep(800);
    const r = await evalJS(`(async()=>{
      const b = document.querySelector('#appbar-actions [data-act="add"]');
      if (!b) return { co: false };
      b.click();
      await new Promise(r => setTimeout(r, 700));
      const sh = document.querySelector('.sheet');
      const mo = !!sh;
      sh?.querySelector('[data-act="left"]')?.click();
      await new Promise(r => setTimeout(r, 500));
      return { co: true, mo };
    })()`);
    ok(`nút + trên thanh tiêu đề "${label}" mở được form`, r.co && r.mo, JSON.stringify(r));
  }
  await evalJS(`window.__app.navigate('overview')`, false); await sleep(800);

  /* ── làm mới: nút trên thanh tiêu đề + vuốt xuống ── */
  console.log('\n── làm mới dữ liệu ──');

  // nút phải có mặt ở MỌI màn hình, vì setActions() của từng view không đụng tới nó
  let duNut = true;
  for (const route of ['overview', 'tx', 'scan', 'reports', 'settings']) {
    await evalJS(`window.__app.navigate('${route}')`, false); await sleep(700);
    if (!(await evalJS(`!!document.getElementById('btn-reload')`))) duNut = false;
  }
  ok('nút làm mới có ở mọi màn hình', duNut);

  await evalJS(`window.__app.navigate('overview')`, false); await sleep(900);

  const bamMoi = await evalJS(`(async()=>{
      document.getElementById('toast-root').innerHTML = '';
      document.getElementById('btn-reload').click();
      // đọc ngay, không chờ: khi chưa bật đồng bộ thì việc làm mới xong trong chớp mắt
      const quay = document.getElementById('btn-reload').classList.contains('busy');
      await new Promise(r => setTimeout(r, 1500));
      return { quay, bao: document.getElementById('toast-root').textContent,
               het: !document.getElementById('btn-reload').classList.contains('busy') };
    })()`);
  ok('bấm nút làm mới thì chạy và báo lại', /làm mới/i.test(bamMoi.bao || ''), JSON.stringify(bamMoi));
  ok('nút quay khi đang chạy rồi dừng', bamMoi.quay && bamMoi.het, JSON.stringify(bamMoi));

  // cử chỉ vuốt: dựng lại chuỗi chạm thật để chắc chắn ngưỡng và hướng đều đúng
  const KEO = `async function keo(tuY, denY, lech = 0) {
      const mk = (y, x) => new Touch({ identifier: 1, target: document.body, clientX: 40 + x, clientY: y });
      const ev = (n, t, huy) => document.dispatchEvent(
        new TouchEvent(n, { touches: n === 'touchend' ? [] : [t], changedTouches: [t],
                            bubbles: true, cancelable: huy }));
      ev('touchstart', mk(tuY, 0), true);
      const buoc = 10;
      for (let i = 1; i <= buoc; i++) {
        ev('touchmove', mk(tuY + (denY - tuY) * i / buoc, lech * i / buoc), true);
        await new Promise(r => setTimeout(r, 12));
      }
      ev('touchend', mk(denY, lech), true);
    }`;

  const vuot = await evalJS(`(async()=>{
      ${KEO}
      window.scrollTo(0, 0);
      await new Promise(r => setTimeout(r, 150));
      document.getElementById('toast-root').innerHTML = '';
      await keo(90, 330);                                  // kéo xuống 240px -> quá ngưỡng
      const chay = document.getElementById('ptr').classList.contains('dang-chay');
      const nut  = document.getElementById('btn-reload').classList.contains('busy');
      await new Promise(r => setTimeout(r, 1600));
      return { chay, nut, bao: document.getElementById('toast-root').textContent,
               het: !document.getElementById('ptr').classList.contains('dang-chay') };
    })()`);
  ok('vuốt xuống quá ngưỡng thì làm mới', /làm mới/i.test(vuot.bao || ''), JSON.stringify(vuot));
  ok('có vòng xoay trong lúc vuốt làm mới', vuot.chay === true && vuot.het === true, JSON.stringify(vuot));
  ok('nút làm mới cũng quay theo (cùng một đường)', vuot.nut === true, JSON.stringify(vuot));

  const ngan = await evalJS(`(async()=>{
      ${KEO}
      window.scrollTo(0, 0);
      await new Promise(r => setTimeout(r, 150));
      document.getElementById('toast-root').innerHTML = '';
      await keo(90, 115);                                  // chỉ 25px -> chưa tới ngưỡng
      await new Promise(r => setTimeout(r, 900));
      return document.getElementById('toast-root').textContent;
    })()`);
  ok('kéo nhẹ chưa tới ngưỡng thì không làm gì', !/làm mới/i.test(ngan || ''), JSON.stringify(ngan));

  const ngang = await evalJS(`(async()=>{
      ${KEO}
      window.scrollTo(0, 0);
      await new Promise(r => setTimeout(r, 150));
      document.getElementById('toast-root').innerHTML = '';
      await keo(90, 330, 400);                             // xuống 240px nhưng ngang 400px
      await new Promise(r => setTimeout(r, 900));
      return document.getElementById('toast-root').textContent;
    })()`);
  ok('vuốt chéo/ngang thì không bị cướp cử chỉ', !/làm mới/i.test(ngang || ''), JSON.stringify(ngang));

  const giua = await evalJS(`(async()=>{
      ${KEO}
      window.scrollTo(0, 400);
      await new Promise(r => setTimeout(r, 200));
      const y = window.scrollY;
      document.getElementById('toast-root').innerHTML = '';
      await keo(90, 330);
      await new Promise(r => setTimeout(r, 900));
      window.scrollTo(0, 0);
      return { y, bao: document.getElementById('toast-root').textContent };
    })()`);
  ok('đang ở giữa trang thì vuốt xuống chỉ là cuộn', giua.y === 0 || !/làm mới/i.test(giua.bao || ''),
     JSON.stringify(giua));

  await evalJS(`window.scrollTo(0,0)`, false); await sleep(400);

  const pasteRes = await evalJS(`(async()=>{
      const SAMPLE = 'VCB: SD TK 007100099 -317,000VND luc 17-12-2026 19:10. SD 2,100,000VND. Ref 91.ND GRAB DI LAM';
      await navigator.clipboard.writeText(SAMPLE);
      const cap = await import('./js/capture.js');
      cap.pasteFlow({});
      await new Promise(r => setTimeout(r, 1000));
      const amt = document.querySelector('.receipt .amount')?.textContent || '';
      const chosen = document.querySelector('.sheet [data-cat][aria-pressed="true"]');
      const out = {
        sheet: !!document.querySelector('.sheet'),
        amount: amt.replace(/\\s+/g, ' ').trim(),
        guessed: chosen ? chosen.textContent.trim() : null,
      };
      document.querySelector('.scrim')?.click();
      await new Promise(r => setTimeout(r, 600));
      out.closed = !document.querySelector('.sheet');
      return out;})()`);
  ok('dán từ bộ nhớ tạm mở được popup', pasteRes.sheet, JSON.stringify(pasteRes));
  ok('đọc đúng 317.000 (không lấy số dư)', pasteRes.amount.includes('317.000'), pasteRes.amount);
  ok('tự đoán hạng mục Đi lại', /Đi lại/.test(pasteRes.guessed || ''), String(pasteRes.guessed));
  ok('huỷ thì popup đóng lại', pasteRes.closed === true);

  // sao lưu / khôi phục / luật tự học / hạng mục
  console.log('\n── dữ liệu ──');
  const dump = await evalJS(`(async()=>{const d = await window.__app.store.exportAll();
     return {tx:d.transactions.length, cat:d.categories.length, app:d.app};})()`);
  ok('xuất được tệp sao lưu', dump.app === 'so-chi-tieu' && dump.tx > 80, JSON.stringify(dump));

  ok('khôi phục bỏ qua giao dịch trùng mã', (await evalJS(
    `(async()=>{const S=window.__app.store; const d=await S.exportAll();
      const r=await S.importAll(d,{merge:true}); return r.skipped;})()`)) === dump.tx);

  ok('xuất CSV có đủ dòng', (await evalJS(
    `(async()=>{const c=await window.__app.store.exportCSV(); return c.split('\\r\\n').length;})()`)) >= dump.tx);

  ok('thêm & xoá hạng mục an toàn', await evalJS(`(async()=>{
      const S=window.__app.store; const {makeCategory}=await import('./js/categories.js');
      const c=makeCategory({name:'Thử nghiệm',type:'expense'}); await S.saveCategory(c);
      const t=await S.addTx({amount:12345,direction:'expense',categoryId:c.id,ts:Date.now(),note:'thu'});
      await S.deleteCategory(c.id);
      const moved=await S.getTx(t.id);
      await S.deleteTx(t.id);
      return moved.categoryId==='c_other';})()`));

  ok('luật tự học áp dụng cho lần sau', await evalJS(`(async()=>{
      const S=window.__app.store;
      await S.learnRule('karaoke voi ban be','c_fun');
      const g=S.guess({direction:'expense',content:'CK karaoke voi ban be toi nay',counterparty:'',searchText:''});
      return g && g.categoryId==='c_fun' && g.via==='rule';})()`));

  // lỗi console
  console.log('\n── nhật ký trình duyệt ──');
  const real = logs.filter(l => !/favicon|sw\.js|ServiceWorker|manifest|navigator\.vibrate/i.test(l));
  ok('không có lỗi JavaScript', real.length === 0, real.slice(0, 6).join(' | '));

  await rpc(ws, 'Target.closeTarget', { targetId });
  ws.close();
  chrome.kill();

  console.log(`\n${problems.length ? '❌' : '✅'}  ${pass} đạt${problems.length ? `, ${problems.length} lỗi:\n   - ` + problems.join('\n   - ') : ''}`);
  console.log(`\n  Ảnh chụp: ${SHOTS}\n`);
  process.exit(problems.length ? 1 : 0);
})().catch(err => {
  console.error('\n💥', err);
  chrome.kill();
  process.exit(3);
});
