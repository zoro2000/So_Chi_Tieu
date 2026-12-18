/* ============================================================
   test-ocr.js — kiểm thử đường quét ảnh thật:
   vẽ một biên lai chuyển khoản giả → OCR bằng Tesseract.js
   → bóc tách → đoán hạng mục.
   Chạy:  node tools/test-ocr.js [cổng]
   (Lần đầu cần mạng để tải bộ nhận dạng tiếng Việt.)
   ============================================================ */

import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, '.smoke');
mkdirSync(OUT, { recursive: true });
const PORT = Number(process.argv[2]) || 8099;
const CDP = 9226;

const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => existsSync(p));
if (!CHROME) { console.error('Không tìm thấy Chrome'); process.exit(2); }

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP}`,
  `--user-data-dir=${resolve(tmpdir(), 'so-chi-tieu-ocr')}`, '--no-first-run', '--disable-gpu',
  '--window-size=430,932', 'about:blank'], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let id = 0;
const rpc = (ws, m, p = {}, s) => new Promise((res, rej) => {
  const i = ++id;
  const h = e => { const x = JSON.parse(e.data); if (x.id !== i) return; ws.removeEventListener('message', h); x.error ? rej(new Error(x.error.message)) : res(x.result); };
  ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method: m, params: p, sessionId: s }));
});

/* Biên lai giả — vẽ bằng canvas ngay trong trang, giống ảnh chụp màn hình app ngân hàng */
const DRAW = `
(() => {
  const W = 760, H = 1180, s = 2;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#0b7a3b'; x.fillRect(0, 0, W, 190);
  x.fillStyle = '#ffffff';
  x.font = '600 ' + (19 * s) + 'px Arial';
  x.textAlign = 'center';
  x.fillText('Chuyen tien thanh cong', W / 2, 86);
  x.font = '700 ' + (26 * s) + 'px Arial';
  x.fillText('-1.250.000 VND', W / 2, 146);

  x.textAlign = 'left';
  const rows = [
    ['Thoi gian', '18/12/2026 14:32:07'],
    ['Nguoi nhan', 'NGUYEN THI MAI'],
    ['Ngan hang', 'Vietcombank'],
    ['So tai khoan', '0071000456789'],
    ['Noi dung', 'Thanh toan tien dien thang 12'],
    ['Phi giao dich', '0 VND'],
    ['Ma giao dich', 'FT26352819004'],
    ['So du kha dung', '28.470.500 VND'],
  ];
  let y = 300;
  for (const [k, v] of rows) {
    x.fillStyle = '#8a8a8e'; x.font = '400 ' + (15 * s) + 'px Arial';
    x.fillText(k, 48, y);
    x.fillStyle = '#111111'; x.font = '600 ' + (17 * s) + 'px Arial';
    x.fillText(v, 48, y + 44);
    x.strokeStyle = '#e6e6e9'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(48, y + 76); x.lineTo(W - 48, y + 76); x.stroke();
    y += 110;
  }
  window.__receipt = c;
  return c.toDataURL('image/png').length;
})()
`;

const RUN = `
(async () => {
  const ocr = await import('./js/ocr.js');
  const { parseAll } = await import('./js/parser.js');
  const { guessForParsed, seedCategories } = await import('./js/categories.js');

  const blob = await new Promise(r => window.__receipt.toBlob(r, 'image/png'));
  const t0 = performance.now();
  const res = await ocr.recognize(blob, { lang: 'vie+eng' });
  const ms = Math.round(performance.now() - t0);

  const found = parseAll(res.text);
  const cats = seedCategories();
  return {
    ms, text: res.text,
    conf: res.confidence,
    found: found.map(f => ({
      amount: f.amount, direction: f.direction, note: f.note,
      date: new Date(f.ts).toISOString().slice(0, 10),
      bank: f.bank, confidence: f.confidence,
      cat: (guessForParsed(f, cats, []) || {}).categoryId || null,
    })),
  };
})()
`;

(async () => {
  let wsUrl;
  for (let i = 0; i < 80; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${CDP}/json/version`)).json()).webSocketDebuggerUrl; break; }
    catch { await sleep(250); }
  }
  const ws = new WebSocket(wsUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const { targetId } = await rpc(ws, 'Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await rpc(ws, 'Target.attachToTarget', { targetId, flatten: true });
  await rpc(ws, 'Page.enable', {}, sessionId);
  await rpc(ws, 'Runtime.enable', {}, sessionId);
  await rpc(ws, 'Page.navigate', { url: `http://localhost:${PORT}/` }, sessionId);
  await sleep(2500);

  const ev = async (expr) => {
    const r = await rpc(ws, 'Runtime.evaluate',
      { expression: expr, awaitPromise: true, returnByValue: true, timeout: 300000 }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };

  console.log('\n── vẽ biên lai giả ──');
  await ev(DRAW);
  const png = await ev(`window.__receipt.toDataURL('image/png')`);
  writeFileSync(resolve(OUT, 'ocr-input.png'), Buffer.from(png.split(',')[1], 'base64'));
  console.log('  ✓ .smoke/ocr-input.png');

  console.log('\n── chạy OCR (lần đầu phải tải ~12 MB dữ liệu tiếng Việt) ──');
  const r = await ev(RUN);
  console.log(`  OCR xong trong ${(r.ms / 1000).toFixed(1)}s, độ tin cậy ${(r.conf * 100).toFixed(0)}%`);
  console.log('\n  ── chữ đọc được ──');
  console.log(r.text.split('\n').map(l => '    ' + l).join('\n'));
  console.log('\n  ── bóc tách ──');
  console.log('   ', JSON.stringify(r.found, null, 2).split('\n').join('\n    '));

  let fail = 0;
  const f = r.found[0];
  const ok = (n, c) => { console.log(`  ${c ? '✓' : '✗'} ${n}`); if (!c) fail++; };
  console.log('');
  ok('tìm được đúng 1 giao dịch', r.found.length === 1);
  ok('số tiền = 1.250.000 (không nhầm số dư 28.470.500)', f?.amount === 1250000);
  ok('nhận ra là khoản CHI', f?.direction === 'expense');
  ok('ngày = 2026-12-18', f?.date === '2026-12-18');
  ok('đoán đúng hạng mục Điện nước', f?.cat === 'c_utility');

  await rpc(ws, 'Target.closeTarget', { targetId });
  ws.close(); chrome.kill();
  console.log(`\n${fail ? '❌' : '✅'} ${fail ? fail + ' lỗi' : 'OCR hoạt động đúng'}\n`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('\n💥', e.message); chrome.kill(); process.exit(3); });
