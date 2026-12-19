/* ============================================================
   sync.js — đồng bộ với Google Sheet / Drive của chính bạn,
   qua một Google Apps Script do bạn tự tạo (miễn phí, không
   cần tài khoản lập trình viên, không API key).

   Luồng:
     Phím tắt iOS  ──POST text──►  Apps Script  ──►  tab "HopThuDen"
     App           ──GET pull──►   lấy hộp thư + bản sao lưu
     App           ──POST push──►  ghi lại toàn bộ sổ vào Drive + Sheet

   Vì sao qua Apps Script: nó chạy bằng chính tài khoản Google của bạn,
   nên không phải đăng nhập OAuth trong app, không phải tạo API key,
   và cả Phím tắt lẫn app đều gọi được cùng một địa chỉ.
   ============================================================ */

import * as store from './store.js';

const TIMEOUT = 25000;

/* ---------------- cấu hình ---------------- */
export function cfg() {
  return store.state.settings.sync || { url: '', token: '', auto: true, lastAt: 0, lastErr: '' };
}
export const isOn = () => !!(cfg().url && cfg().token);

export async function saveCfg(patch) {
  await store.savePrefs({ sync: { ...cfg(), ...patch } });
}

/** https ở thật; cho phép http://localhost khi chạy thử trên máy */
export function isAllowedUrl(url) {
  return /^https:\/\/\S+$/i.test(url)
      || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/\S*$/i.test(url);
}

/* ---------------- gọi mạng ---------------- */
function withTimeout(ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  return { signal: c.signal, done: () => clearTimeout(t) };
}

async function call(payload, { method = 'POST' } = {}) {
  const { url, token } = cfg();
  if (!url || !token) throw new Error('Chưa cài đặt đồng bộ.');
  if (!isAllowedUrl(url)) throw new Error('Địa chỉ đồng bộ phải bắt đầu bằng https://');

  const t = withTimeout(TIMEOUT);
  let res;
  try {
    if (method === 'GET') {
      const q = new URLSearchParams({ ...payload, token });
      res = await fetch(url + (url.includes('?') ? '&' : '?') + q.toString(),
        { method: 'GET', signal: t.signal, redirect: 'follow' });
    } else {
      // Content-Type text/plain để tránh preflight CORS — Apps Script không trả lời OPTIONS.
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ ...payload, token }),
        signal: t.signal,
        redirect: 'follow',
      });
    }
  } catch (err) {
    throw new Error(err.name === 'AbortError'
      ? 'Google không trả lời (quá 25 giây).'
      : 'Không kết nối được tới Google. Kiểm tra mạng và địa chỉ đồng bộ.');
  } finally { t.done(); }

  const text = await res.text();
  let data;
  try { data = JSON.parse(text); }
  catch {
    if (/accounts\.google\.com|Sign in|Đăng nhập/i.test(text)) {
      throw new Error('Apps Script đang yêu cầu đăng nhập. Hãy triển khai lại với quyền truy cập "Bất kỳ ai".');
    }
    throw new Error('Google trả về dữ liệu lạ (' + res.status + '). Kiểm tra lại địa chỉ /exec.');
  }
  if (!data.ok) {
    const err = new Error(data.error || 'Apps Script báo lỗi.');
    if (data.code) { err.code = data.code; err.info = data; }
    throw err;
  }
  return data;
}

/* ---------------- các thao tác ---------------- */

/** Kiểm tra kết nối */
export const ping = () => call({ action: 'ping' }, { method: 'GET' });

/** Lấy bản sao lưu + hộp thư đến từ Google.
 *  Dùng POST để mã bảo vệ không đi trong URL (nhật ký máy chủ giữ URL lại). */
export const pull = () => call({ action: 'pull' });

/** Đẩy toàn bộ sổ lên Google.
 *  @param {boolean} force bỏ qua chốt chống teo của Apps Script */
export async function push(force = false) {
  const data = await store.exportAll();
  const r = await call({ action: 'push', data, force });
  await saveCfg({ lastAt: Date.now(), lastErr: '' });
  return r;
}

/** Đánh dấu các mục trong hộp thư đã xử lý xong */
export const ack = (ids) => call({ action: 'ack', ids });

/** Gửi một đoạn text vào hộp thư (dùng để thử phím tắt ngay trong app) */
export const sendInbox = (text, src = 'app') => call({ action: 'inbox', text, src });

/**
 * Người quyết định có xoá theo Google Sheet hay không.
 * App đăng ký hàm này; sync.js chỉ gọi, không tự quyết.
 * @type {null | ((info:{ids:string[],mirrorRows:number,backupRows:number}, opt:{silent:boolean}) => Promise<number>)}
 */
let deleteHandler = null;
export function setDeleteHandler(fn) { deleteHandler = fn; }

/**
 * Người quyết định khi Apps Script từ chối ghi đè vì sổ teo đi bất thường.
 * Trả về true nghĩa là "đúng ý tôi, cứ ghi đè".
 * @type {null | ((info:{moi:number,cu:number}, opt:{silent:boolean}) => Promise<boolean>)}
 */
let shrinkHandler = null;
export function setShrinkHandler(fn) { shrinkHandler = fn; }

/** Đẩy lên, nếu bị chặn vì teo thì hỏi lại rồi đẩy tiếp */
async function pushCoHoi(force, silent) {
  try {
    return await push(force);
  } catch (err) {
    if (err.code !== 'SHRINK') throw err;
    if (!shrinkHandler || silent) throw err;
    const dongY = await shrinkHandler(err.info, { silent });
    if (!dongY) throw err;
    return await push(true);
  }
}

/**
 * Đồng bộ đầy đủ: kéo về → hợp nhất → xử lý hàng bị xoá ở Sheet → đẩy lên.
 *
 * Thứ tự quan trọng: phải xoá TRƯỚC khi đẩy, vì mỗi lần đẩy là tab GiaoDich
 * bị ghi đè toàn bộ — đẩy trước thì hàng vừa xoá sẽ mọc lại.
 */
export async function syncNow({ silent = false } = {}) {
  try {
    const remote = await pull();
    let merged = null;
    if (remote.data && remote.data.app === 'so-chi-tieu') {
      merged = await store.mergeRemote(remote.data);
    }

    const pending = remote.deleted?.ids?.length || 0;
    let removed = 0;
    if (deleteHandler && pending) {
      removed = (await deleteHandler(remote.deleted, { silent })) || 0;
    }

    // Có hàng người dùng đã xoá trong Sheet mà ta chưa xử lý (chốt an toàn
    // chặn lại, chờ xác nhận) -> KHÔNG đẩy lên. Đẩy lên là ghi đè tab
    // GiaoDich, tức là lặng lẽ phục hồi đúng những hàng họ vừa xoá.
    const hold = pending > 0 && removed === 0;
    // Việc xoá mà chính người dùng vừa duyệt thì không cần chốt chống teo chặn lại nữa.
    if (!hold) await pushCoHoi(removed > 0, silent);

    await saveCfg({ lastAt: Date.now(), lastErr: '' });
    return {
      merged, inbox: remote.inbox || [], pushed: !hold, held: hold,
      removed, deleted: remote.deleted,
    };
  } catch (err) {
    await saveCfg({ lastErr: err.message });
    if (!silent) throw err;
    console.warn('Đồng bộ:', err.message);
    return { merged: null, inbox: [], pushed: false, error: err.message };
  }
}

/* ---------------- đẩy tự động, có hãm ---------------- */
let timer = null;
let lastHash = '';

export function schedulePush(delay = 6000) {
  if (!isOn() || !cfg().auto) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const data = await store.exportAll();
      const h = String(data.transactions.length) + ':' +
        data.transactions.reduce((a, t) => a + (t.updatedAt || 0), 0) + ':' +
        data.categories.length + ':' + (data.tombstones?.length || 0);
      if (h === lastHash) return;          // chưa có gì đổi

      // Kéo về trước khi đẩy, nếu không việc người dùng xoá hàng trong
      // Google Sheet sẽ bị bản đẩy lên ghi đè mất.
      if (deleteHandler) {
        try {
          const remote = await pull();
          const pending = remote.deleted?.ids?.length || 0;
          if (pending) {
            const removed = (await deleteHandler(remote.deleted, { silent: true })) || 0;
            if (!removed) return;   // chốt an toàn chặn -> hoãn đẩy, đừng ghi đè Sheet
          }
        } catch { /* kéo về lỗi thì vẫn đẩy, lần sau bắt lại */ }
      }

      const r = await call({ action: 'push', data: await store.exportAll(), force: false })
        .catch(err => { if (err.code === 'SHRINK') return null; throw err; });
      if (!r) return;        // bị chặn vì teo -> để lần đồng bộ có mặt người dùng xử lý
      lastHash = h;
      await saveCfg({ lastAt: Date.now(), lastErr: '' });
    } catch (err) {
      await saveCfg({ lastErr: err.message });
      console.warn('Đẩy dữ liệu lên Google thất bại:', err.message);
    }
  }, delay);
}

export function resetHash() { lastHash = ''; }
