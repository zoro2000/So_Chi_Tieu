/* Tiện ích dùng chung: mở Chrome headless và nói chuyện qua giao thức CDP */
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';

export const sleep = ms => new Promise(r => setTimeout(r, ms));

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(p => existsSync(p));

export async function launch({ port = 9300, profile = 'cdp', width = 430, height = 932 } = {}) {
  if (!CHROME) throw new Error('Không tìm thấy Chrome');
  const dir = resolve(tmpdir(), 'so-chi-tieu-' + profile);
  rmSync(dir, { recursive: true, force: true });
  const proc = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    `--window-size=${width},${height}`, '--hide-scrollbars', '--disable-extensions',
    'about:blank',
  ], { stdio: 'ignore' });

  let wsUrl;
  for (let i = 0; i < 80; i++) {
    try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; break; }
    catch { await sleep(250); }
  }
  if (!wsUrl) { proc.kill(); throw new Error('Chrome không mở được cổng gỡ lỗi'); }

  const ws = new WebSocket(wsUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));

  let id = 0;
  const rpc = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const i = ++id;
    const h = e => {
      const m = JSON.parse(e.data);
      if (m.id !== i) return;
      ws.removeEventListener('message', h);
      m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result);
    };
    ws.addEventListener('message', h);
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });

  const { targetId } = await rpc('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
  await rpc('Page.enable', {}, sessionId);
  await rpc('Runtime.enable', {}, sessionId);
  await rpc('Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: 2, mobile: true }, sessionId);

  const logs = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') {
      logs.push('EXCEPTION: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    }
  });

  const go = async (url, wait = 2500) => { await rpc('Page.navigate', { url }, sessionId); await sleep(wait); };
  const ev = async (expr, awaitPromise = true) => {
    const r = await rpc('Runtime.evaluate',
      { expression: expr, awaitPromise, returnByValue: true, timeout: 120000 }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const close = async () => {
    try { await rpc('Target.closeTarget', { targetId }); } catch {}
    try { ws.close(); } catch {}
    proc.kill();
  };

  return { rpc, sessionId, go, ev, close, logs, proc };
}
