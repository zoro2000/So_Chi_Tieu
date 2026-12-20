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

/* ---------------- làm mới nhẹ ---------------- */

/** Quá mốc này mà chẳng thấy dấu hiệu gì đổi thì vẫn đối chiếu đầy đủ một lần. */
const FULL_MS = 6 * 60 * 60 * 1000;

/** Ghi lại mốc "phía Google đang như thế nào" để lần sau so cho rẻ. */
async function ghiMoc({ backupAt, mirrorRows, full = false } = {}) {
  const patch = {};
  if (backupAt != null) patch.backupAt = Number(backupAt) || 0;
  if (mirrorRows != null && Number(mirrorRows) >= 0) patch.mirrorRows = Number(mirrorRows);
  if (full) patch.fullAt = Date.now();
  if (Object.keys(patch).length) await saveCfg(patch);
}

/**
 * Chỉ hỏi hộp thư — KHÔNG tải bản sao lưu về.
 *
 * Chi phí của pull() tăng theo số giao dịch đã tích luỹ, mà chín phần mười
 * số lần làm mới chỉ để hỏi "có biên lai mới không?". Hành động này trả lời
 * đúng câu đó, cộng hai con số O(1) đủ để biết có cần đối chiếu đầy đủ không:
 *   · tệp sao lưu đổi giờ    -> máy khác vừa ghi
 *   · tab GiaoDich lệch dòng -> ai đó vừa xoá hàng trong bảng tính
 */
let scriptCu = false;   // bản Apps Script đang triển khai chưa biết 'pullInbox'

/** Apps Script bản cũ chưa có hành động nhẹ -> nói cho người dùng biết, một lần. */
export const dungScriptCu = () => scriptCu;

export async function pullInbox() {
  if (scriptCu) return { inbox: [], mirrorRows: -1, canFull: true, vi: 'scriptCu' };

  let r;
  try {
    r = await call({ action: 'pullInbox' });
  } catch (err) {
    /* Người dùng có thể cập nhật app trước, triển khai lại script sau — hoặc
       quên hẳn bước triển khai. Bản script cũ trả về "Hành động không hợp lệ".
       Đừng để nút ↻ hỏng vì chuyện đó: lùi về đường đồng bộ đầy đủ như cũ. */
    if (!/không hợp lệ/i.test(err.message || '')) throw err;
    scriptCu = true;
    return { inbox: [], mirrorRows: -1, canFull: true, vi: 'scriptCu' };
  }

  const c = cfg();
  const doiBackup = Number(r.backupAt || 0) !== Number(c.backupAt || 0);
  const doiMirror = Number(r.mirrorRows) >= 0 && c.mirrorRows != null
                 && Number(r.mirrorRows) !== Number(c.mirrorRows);
  const quaHan = Date.now() - (c.fullAt || 0) > FULL_MS;
  await ghiMoc({ backupAt: r.backupAt });
  return {
    inbox: r.inbox || [],
    mirrorRows: Number(r.mirrorRows),
    canFull: doiBackup || doiMirror || quaHan,
    vi: doiMirror ? 'sheet' : doiBackup ? 'backup' : quaHan ? 'dinhky' : '',
  };
}

/** Đẩy toàn bộ sổ lên Google.
 *  @param {boolean} force bỏ qua chốt chống teo của Apps Script */
export async function push(force = false) {
  const data = await store.exportAll();
  const r = await call({ action: 'push', data, force });
  await saveCfg({ lastAt: Date.now(), lastErr: '' });
  await ghiMoc({ backupAt: r?.backupAt, mirrorRows: r?.mirrored });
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
    const pr = hold ? null : await pushCoHoi(removed > 0, silent);

    await saveCfg({ lastAt: Date.now(), lastErr: '' });
    // Vừa đối chiếu xong toàn bộ -> chốt lại mốc để các lần làm mới nhẹ sau
    // đó biết đường so. Khi đang hoãn (hold) thì cố ý KHÔNG chốt mốc bảng
    // chiếu, để mỗi lần làm mới vẫn thấy lệch và vẫn hỏi lại người dùng.
    await ghiMoc({
      backupAt: pr?.backupAt,
      mirrorRows: hold ? null : (pr?.mirrored ?? remote.mirrorRows),
      full: true,
    });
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

      /* Phải chắc không ai vừa xoá hàng trong Google Sheet rồi mới được đẩy,
         vì đẩy là ghi đè tab GiaoDich — đúng những hàng vừa xoá sẽ mọc lại.
         Trước đây chỗ này gọi pull() đầy đủ, tức tải cả cuốn sổ về chỉ để
         kiểm tra. Nay hỏi bằng pullInbox(): số dòng của tab lấy bằng một
         lệnh O(1), khớp với số ta ghi lần trước thì chắc chắn không ai đụng,
         khỏi tải gì. Chỉ khi lệch mới bỏ tiền ra kéo về đầy đủ. */
      if (deleteHandler) {
        try {
          const nhe = await pullInbox();
          const c = cfg();
          const nghiNgo = c.mirrorRows == null || Number(nhe.mirrorRows) !== Number(c.mirrorRows);
          if (nghiNgo) {
            const remote = await pull();
            const pending = remote.deleted?.ids?.length || 0;
            if (pending) {
              const removed = (await deleteHandler(remote.deleted, { silent: true })) || 0;
              if (!removed) return;   // chốt an toàn chặn -> hoãn đẩy, đừng ghi đè Sheet
            }
          }
        } catch { /* hỏi lỗi thì vẫn đẩy, lần sau bắt lại */ }
      }

      const r = await call({ action: 'push', data: await store.exportAll(), force: false })
        .catch(err => { if (err.code === 'SHRINK') return null; throw err; });
      if (!r) return;        // bị chặn vì teo -> để lần đồng bộ có mặt người dùng xử lý
      lastHash = h;
      await saveCfg({ lastAt: Date.now(), lastErr: '' });
      await ghiMoc({ backupAt: r.backupAt, mirrorRows: r.mirrored });
    } catch (err) {
      await saveCfg({ lastErr: err.message });
      console.warn('Đẩy dữ liệu lên Google thất bại:', err.message);
    }
  }, delay);
}

export function resetHash() { lastHash = ''; }
