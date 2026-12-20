/* ============================================================
   app.js — khởi động, điều hướng, deep link từ iOS Shortcuts
   ============================================================ */

import * as store from './store.js';
import { monthKey, addMonths, monthLabel, esc, fmtVND, $, $$, haptic } from './util.js';
import { bindTips, bindTables } from './charts.js';
import { txSheet, toast, toastAction, confirmSheet } from './ui.js';
import { parseDeepLink } from './parser.js';
import { initPull } from './pull.js';
import * as swipe from './swipe.js';
import * as lock from './lock.js';

import * as Overview from './views/overview.js';
import * as Transactions from './views/transactions.js';
import * as Scan from './views/scan.js';
import { handleIncomingText, ingestTexts, ingestMessage } from './capture.js';
import * as sync from './sync.js';
import * as Reports from './views/reports.js';
import * as Settings from './views/settings.js';

const VIEWS = {
  overview: { mod: Overview, title: 'Tổng quan' },
  tx:       { mod: Transactions, title: 'Giao dịch' },
  scan:     { mod: Scan, title: 'Quét' },
  reports:  { mod: Reports, title: 'Báo cáo' },
  settings: { mod: Settings, title: 'Cài đặt' },
};

const root = document.getElementById('view');
const bar = document.getElementById('appbar');
const barTitle = document.getElementById('appbar-title');
const barSub = document.getElementById('appbar-sub');
const barActions = document.getElementById('appbar-actions');

const app = {
  route: 'overview',
  month: monthKey(new Date()),
  busy: false,
};

/* ---------------- ctx truyền cho từng màn hình ---------------- */
const ctx = {
  root,
  get month() { return app.month; },

  setTitle(title, sub = '') {
    barTitle.textContent = title;
    barSub.textContent = sub;
    barSub.hidden = !sub;
  },
  setActions(html) { barActions.innerHTML = html; },
  setHTML(html) { root.innerHTML = html; },

  /** Bộ chuyển tháng — dùng chung ở nhiều màn hình */
  monthStepper() {
    const now = monthKey(new Date());
    const atEnd = app.month >= now;
    return `
      <div class="stepper" role="group" aria-label="Chọn tháng">
        <button type="button" data-mstep="-1" aria-label="Tháng trước">
          <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7V5z"/></svg></button>
        <span class="label">${esc(monthLabel(app.month, true))}</span>
        <button type="button" data-mstep="1" aria-label="Tháng sau"${atEnd ? ' disabled' : ''}>
          <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7V5z"/></svg></button>
        ${atEnd ? '' : `<button type="button" data-mstep="now" aria-label="Về tháng hiện tại"
            style="width:auto;padding:0 10px;font-size:13px;font-weight:600">Hôm nay</button>`}
      </div>`;
  },

  /** Gắn sự kiện click. Tìm cả trong thân màn hình lẫn trên thanh tiêu đề,
   *  vì các nút do setActions() dựng nằm ngoài #view. */
  on(sel, fn) {
    [...$$(sel, root), ...$$(sel, barActions)]
      .forEach(e => e.addEventListener('click', fn));
  },

  /** Gắn sự kiện cho mọi dòng giao dịch: chạm để sửa, vuốt trái để Sửa / Xoá */
  onRow() {
    $$('[data-tx]', root).forEach(b => b.addEventListener('click', async () => {
      const t = await store.getTx(b.dataset.tx);
      if (!t) return;
      const r = await txSheet(t);
      if (r) ctx.refresh({ keepScroll: true });
    }));

    swipe.gan(root);
    $$('[data-sua]', root).forEach(b => b.addEventListener('click', async () => {
      swipe.dongHet();
      const t = await store.getTx(b.dataset.sua);
      if (!t) return;
      if (await txSheet(t)) ctx.refresh({ keepScroll: true });
    }));
    $$('[data-xoa]', root).forEach(b => b.addEventListener('click', () => xoaCoHoanTac(b.dataset.xoa)));
  },

  go(route) { navigate(route); },
  refresh(opts = {}) { return paint(opts); },
  applyTheme,
};

/**
 * Xoá một giao dịch từ nút vuốt — xoá ngay, không hỏi lại.
 *
 * Cố ý KHÔNG dựng hộp xác nhận: hỏi trước mỗi lần xoá làm chậm việc dọn sổ,
 * mà vẫn không cứu được ai bấm nhầm (người ta bấm "Đồng ý" theo phản xạ).
 * Cho hoàn tác sau khi xoá thì vừa nhanh vừa thật sự cứu được.
 * Hộp xác nhận trong form Sửa vẫn giữ: ở đó không có đường lùi nào khác.
 */
async function xoaCoHoanTac(id) {
  const cu = await store.deleteTx(id);
  if (!cu) return;
  await paint({ keepScroll: true });
  haptic(12);
  toastAction(`Đã xoá ${fmtVND(cu.amount)}`, 'Hoàn tác', async () => {
    await store.khoiPhucTx(cu);
    await paint({ keepScroll: true });
    toast('Đã khôi phục giao dịch');
  });
}

/* ---------------- vẽ màn hình ---------------- */
async function paint({ keepScroll = false } = {}) {
  if (app.busy) return;
  app.busy = true;
  const y = keepScroll ? window.scrollY : 0;
  try {
    await VIEWS[app.route].mod.render(ctx);
  } catch (err) {
    console.error(err);
    root.innerHTML = `<div class="card"><div class="empty"><b>Có lỗi khi hiển thị</b>${esc(err?.message || '')}</div></div>`;
  } finally {
    app.busy = false;
  }
  bindTips(root);
  bindTables(root);
  requestAnimationFrame(() => window.scrollTo(0, keepScroll ? y : 0));
}

function navigate(route) {
  if (!VIEWS[route]) return;
  app.route = route;
  $$('.tab').forEach(t => t.setAttribute('aria-selected', String(t.dataset.route === route)));
  haptic(6);
  paint();
}

/* ---------------- giao diện sáng/tối ---------------- */
function applyTheme() {
  const t = store.state.settings.theme || 'auto';
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  $$('meta[name="theme-color"]').forEach(m => m.remove());
  const m = document.createElement('meta');
  m.name = 'theme-color'; m.content = dark ? '#000000' : '#f2f2f7';
  document.head.appendChild(m);
}

/* ---------------- deep link từ Shortcuts ---------------- */
async function handleHash() {
  const h = location.hash;

  // #paste — phím tắt mở app rồi bạn bấm một lần để dán (iOS bắt buộc có thao tác tay)
  if (h === '#paste') {
    history.replaceState(null, '', location.pathname + location.search);
    navigate('overview');
    setTimeout(() => {
      const b = document.querySelector('[data-act="paste"]');
      if (b) { b.scrollIntoView({ block: 'center' }); b.focus?.(); }
      toast('Bấm “Dán biên lai vừa chép” để ghi vào sổ.');
    }, 400);
    return true;
  }

  if (!h || !h.startsWith('#add')) return false;

  const link = parseDeepLink(h);
  history.replaceState(null, '', location.pathname + location.search);
  if (!link) { toast('Liên kết không hợp lệ.'); return false; }

  if (link.kind === 'text') {
    const res = await handleIncomingText(link.text, link.source);
    if (res?.saved) {
      toast(`Đã lưu ${res.saved} giao dịch`);
      navigate('overview');
    } else if (res?.dup) {
      toast('Giao dịch này đã được ghi trước đó.');
    }
    return true;
  }

  // dạng amount/note đã rõ ràng -> vẫn mở popup để chọn hạng mục nếu chưa đoán được
  const { reviewSheet } = await import('./ui.js');
  const p = link.draft;
  const dup = await store.findDuplicate(p.hash);
  if (dup) { toast('Giao dịch này đã được ghi trước đó.'); return true; }
  const guessed = store.guess(p);
  const draft = await reviewSheet(p, { guessed });
  if (draft) {
    await store.addTx({ ...draft, source: link.source });
    if (draft.learn && draft.note) await store.learnRule(draft.note, draft.categoryId);
    toast('Đã lưu giao dịch');
    navigate('overview');
  }
  return true;
}

/* ---------------- đồng bộ Google ---------------- */
let lastSyncAt = 0;
let syncing = false;

/* Chốt an toàn khi Google Sheet báo có hàng bị xoá.
   Xoá vài dòng là chuyện thường; mất cả mảng lớn thì nhiều khả năng do
   lỡ tay quét chọn, chèn cột, hay bảng tính hỏng — không xoá ngay. */
const DEL_SAFE_MAX   = 3;     // tới 3 dòng thì cứ xoá
const DEL_SAFE_RATIO = 0.2;   // hoặc tới 20% tổng số giao dịch

/**
 * Người dùng xoá hàng trong tab GiaoDich -> xoá giao dịch tương ứng.
 * @param {{ids:string[], mirrorRows:number, backupRows:number}} info
 */
async function onSheetDeleted(info, { silent }) {
  const { ids, backupRows, mirrorEmpty } = info;
  if (!ids.length) return 0;

  const ratio = backupRows ? ids.length / backupRows : 1;
  // Xoá sạch cả bảng thì luôn luôn hỏi, không bao giờ tự xoá theo.
  const risky = mirrorEmpty || (ids.length > DEL_SAFE_MAX && ratio > DEL_SAFE_RATIO);

  if (risky) {
    // Chạy ngầm thì không hỏi; cứ để đó, lần đồng bộ có mặt người dùng sẽ hỏi.
    if (silent) {
      toast(mirrorEmpty
        ? 'Tab GiaoDich đang trống — bấm ↻ để xác nhận có xoá theo không'
        : `Google Sheet thiếu ${ids.length} dòng — bấm ↻ để xác nhận`);
      return 0;
    }
    const okDel = await confirmSheet({
      title: 'Xoá ' + ids.length + ' giao dịch?',
      message: (mirrorEmpty
          ? `Tab GiaoDich trong Google Sheet đang trống, trong khi bản sao lưu vẫn có ${backupRows} giao dịch. `
          + 'Nếu đúng là bạn vừa xoá sạch bảng thì app sẽ xoá theo — cả trên máy lẫn trong bản sao lưu. '
          : `Trong Google Sheet đang thiếu ${ids.length} trên ${backupRows} dòng. `
          + 'Nếu đúng là bạn vừa xoá chúng thì app sẽ xoá theo. ')
             + 'Nếu bạn chỉ lỡ tay quét chọn, hoặc vừa chèn/xoá cột trong bảng tính, '
             + 'hãy bấm Huỷ rồi hoàn tác trong Google Sheet (Ctrl+Z) trước đã.',
      confirmLabel: 'Xoá ' + ids.length + ' giao dịch',
      danger: true,
    });
    if (!okDel) return 0;
  }

  const n = await store.deleteMany(ids);
  if (n) toast(`Đã xoá ${n} giao dịch theo Google Sheet`);
  return n;
}

/**
 * Kéo hộp thư + bản sao lưu từ Google về, ghi các biên lai mới vào sổ,
 * rồi đẩy toàn bộ sổ lên lại.
 */
export async function runSync({ silent = true, throttle = 0 } = {}) {
  if (!sync.isOn() || syncing) return null;
  if (throttle && Date.now() - lastSyncAt < throttle) return null;
  syncing = true;
  try {
    const r = await sync.syncNow({ silent });
    if (r.error) { if (!silent) toast('Đồng bộ lỗi: ' + r.error); return r; }

    let ing = null;
    if (r.inbox?.length) {
      ing = await ingestTexts(r.inbox.map(i => i.text), {
        source: 'shortcut',
        autoSave: store.state.settings.autoSaveConfident !== false,
      });
      sync.ackNgam(r.inbox.map(i => i.id));   // không await — xem lamMoiNhe
      if (ing.saved || ing.dup) toast(ingestMessage(ing));
      sync.resetHash();
      sync.schedulePush(1500);
    } else if (!silent) {
      toast('Đã làm mới. Không có biên lai mới.');
    }

    lastSyncAt = Date.now();
    if (ing?.saved || r.removed || r.merged?.txAdded || r.merged?.txUpdated || r.merged?.txRemoved) await paint();
    return { ...r, ingested: ing };
  } finally {
    syncing = false;
  }
}

/* ---------------- làm mới theo yêu cầu ---------------- */
let refreshing = false;

/**
 * Làm mới NHẸ: chỉ hỏi hộp thư, không tải bản sao lưu về.
 * Chi phí không đổi dù sổ có 50 hay 50.000 giao dịch.
 */
async function lamMoiNhe() {
  const r = await sync.pullInbox();
  let ing = null;
  if (r.inbox.length) {
    ing = await ingestTexts(r.inbox.map(i => i.text), {
      source: 'shortcut',
      autoSave: store.state.settings.autoSaveConfident !== false,
    });
    /* KHÔNG await: đánh dấu "xong" trong Sheet là việc của Google, không phải
       việc người dùng phải ngồi chờ. Bỏ nó khỏi đường chờ là bớt trọn một lượt
       gọi — đo thật trên Apps Script là ~2,3 giây — trước khi tiền hiện ra. */
    sync.ackNgam(r.inbox.map(i => i.id));
    if (ing.saved || ing.dup) toast(ingestMessage(ing));
    sync.resetHash();
    sync.schedulePush(1500);
  } else {
    sync.ackNgam();          // còn tồn đọng từ lượt trước thì nhân thể thử lại
  }
  return { ...r, ingested: ing };
}

/**
 * Làm mới ngay: kéo dữ liệu mới từ Google về rồi vẽ lại màn hình.
 * Dùng chung cho nút làm mới trên thanh tiêu đề và cử chỉ vuốt xuống,
 * nên hai đường đó không bao giờ chạy lệch nhau.
 *
 * Khác với đồng bộ nền: bỏ qua mọi bộ hãm thời gian, và không im lặng —
 * có lỗi thì báo, có hàng bị xoá ở Sheet thì hỏi luôn.
 */
export async function lamMoi() {
  if (refreshing) return 'dangChay';
  const btn = document.getElementById('btn-reload');
  refreshing = true;
  btn?.classList.add('busy');
  try {
    if (syncing) { toast('Đang đồng bộ, chờ một lát…'); return 'ban'; }

    if (!sync.isOn()) {
      await paint({ keepScroll: true });
      toast('Đã làm mới. Vào Cài đặt → Đồng bộ Google để lấy dữ liệu từ Phím tắt.');
      return 'chuaBat';
    }

    /* Hai nấc. Nấc một luôn chạy và luôn rẻ: chỉ hộp thư.
       Nấc hai — đối chiếu toàn bộ sổ với Google — chỉ chạy khi CÓ DẤU HIỆU
       cần: tệp sao lưu đổi giờ (máy khác vừa ghi), tab GiaoDich lệch số dòng
       (ai đó vừa xoá hàng), hoặc đã quá lâu chưa đối chiếu. Nhờ vậy thao tác
       thường gặp nhất — chụp biên lai xong bấm ↻ — không còn phải tải cả
       cuốn sổ về chỉ để biết có một dòng mới. */
    const nhe = await lamMoiNhe();
    await paint({ keepScroll: true });
    haptic(8);

    // Tiện thể hỏi xem có bản app mới không — đỡ phải đóng hẳn app rồi mở lại.
    try { (await navigator.serviceWorker?.getRegistration())?.update(); } catch {}

    if (!nhe.canFull) {
      if (!nhe.ingested?.saved && !nhe.ingested?.dup) toast('Đã làm mới. Không có biên lai mới.');
      return 'xong';
    }

    if (nhe.vi === 'scriptCu') {
      toast('Apps Script đang chạy bản cũ — triển khai lại để làm mới nhanh hơn.');
    } else if (!nhe.inbox.length) {
      toast(nhe.vi === 'sheet' ? 'Google Sheet có thay đổi, đang đối chiếu…'
                               : 'Đang đối chiếu với bản sao lưu…');
    }
    lastSyncAt = 0;
    sync.resetHash();
    const r = await runSync({ silent: false });
    await paint({ keepScroll: true });
    return r?.error ? 'loi' : 'xong';
  } catch (err) {
    toast('Không làm mới được: ' + (err?.message || 'lỗi không rõ'));
    return 'loi';
  } finally {
    refreshing = false;
    btn?.classList.remove('busy');
  }
}

/**
 * Apps Script từ chối ghi đè vì bản gửi lên teo đi bất thường.
 * Hỏi người dùng thay vì bỏ cuộc — nếu không thì sổ trên máy và bản sao lưu
 * sẽ lệch nhau mãi mà không có cách nào gỡ từ trong app.
 */
async function onShrink({ moi, cu }, { silent }) {
  if (silent) return false;
  return confirmSheet({
    title: 'Ghi đè bản sao lưu?',
    message: `Sổ trên máy đang có ${moi} giao dịch, còn bản sao lưu trên Google có ${cu}. `
           + 'Google đã tạm dừng để bạn xem lại. Nếu đúng là bạn vừa xoá bớt thì cứ ghi đè. '
           + 'Nếu không rõ vì sao lại ít đi, hãy bấm Huỷ rồi dùng “Khôi phục từ Google” trước.',
    confirmLabel: 'Ghi đè bằng ' + moi + ' giao dịch',
    danger: true,
  });
}

/* ---------------- khởi động ---------------- */
async function boot() {
  /* Vẽ màn hình khoá TRƯỚC MỌI THỨ KHÁC, ngay trong nhịp này.
     Chờ store.init() rồi mới khoá là đã kịp loé nội dung sổ ra màn hình. */
  if (lock.daBat()) lock.veNgay();

  try {
    await store.init();
  } catch (err) {
    document.getElementById('splash')?.classList.add('gone');
    root.innerHTML = `<div class="card"><div class="empty"><b>Không mở được kho dữ liệu</b>
      ${esc(err?.message || '')}<br><br>Nếu bạn đang dùng Safari ở chế độ Duyệt web riêng tư,
      hãy mở lại ở cửa sổ thường.</div></div>`;
    return;
  }

  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

  // thanh tab
  $$('.tab').forEach(t => t.addEventListener('click', () => navigate(t.dataset.route)));

  // nút làm mới (nằm ngoài #view nên phải nối tay ở đây) + vuốt xuống để làm mới
  document.getElementById('btn-reload')?.addEventListener('click', () => lamMoi());
  initPull(lamMoi);

  // sự kiện uỷ quyền trên vùng nội dung
  root.addEventListener('click', e => {
    const step = e.target.closest('[data-mstep]');
    if (step) {
      const v = step.dataset.mstep;
      app.month = v === 'now' ? monthKey(new Date()) : addMonths(app.month, Number(v));
      haptic(); paint();
    }
  });

  // đổ bóng thanh tiêu đề khi cuộn
  const onScroll = () => bar.classList.toggle('scrolled', window.scrollY > 4);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // dữ liệu đổi -> hẹn giờ đẩy lên Google (nếu đã bật đồng bộ)
  store.onChange(() => sync.schedulePush());
  sync.setDeleteHandler(onSheetDeleted);
  sync.setShrinkHandler(onShrink);

  window.addEventListener('hashchange', handleHash);

  /* Chưa mở khoá thì không làm gì hết: không vẽ, không chạy deep link,
     không đồng bộ. Màn hình khoá đã nằm sẵn trên cùng từ đầu hàm. */
  await lock.doi();
  theoDoiKhoa();

  const handled = await handleHash();
  if (!handled) await paint();
  else await paint();

  document.getElementById('splash')?.classList.add('gone');
  setTimeout(() => document.getElementById('splash')?.remove(), 400);

  // Hộp thư từ Phím tắt + sao lưu đám mây
  runSync({ silent: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !lock.dangKhoa()) {
      runSync({ silent: true, throttle: 45000 });
    }
  });

  // xin quyền lưu lâu dài (chống Safari dọn dẹp dữ liệu)
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {}

  // service worker (chạy offline)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    theoDoiBanMoi();          // phải đọc controller TRƯỚC khi đăng ký
    try {
      /* updateViaCache:'none' — đừng bao giờ lấy chính tệp sw.js từ bộ đệm
         HTTP. GitHub Pages gắn max-age=600 cho mọi tệp, mà sw.js là thứ duy
         nhất quyết định app có biết mình cũ hay không. */
      await navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' });
    } catch (e) { console.warn('SW:', e.message); }
  }
}

/* ---------------- khoá app ----------------
   Hai việc khác nhau, đừng lẫn:
     · CHE màn hình — làm ngay khi app lui xuống nền, kể cả vừa mở khoá
       xong một giây trước. Ảnh app trong bộ chuyển đổi ứng dụng của iOS
       là thứ người mượn máy nhìn thấy đầu tiên, phải là ổ khoá.
     · ĐÒI xác thực  — chỉ khi đã rời đi quá thời gian cho phép. Nếu không,
       mỗi lần liếc sang Tin nhắn rồi quay lại đều phải quét mặt. */
let lucRa = 0;

function theoDoiKhoa() {
  document.addEventListener('visibilitychange', () => {
    if (!lock.daBat()) return;
    if (document.visibilityState === 'hidden') { lucRa = Date.now(); lock.cheMan(); return; }
    if (!lock.dangKhoa()) return;
    const lau = Date.now() - lucRa > lock.treHan();
    if (lau) { lock.veNgay(); lock.doi().then(() => paint({ keepScroll: true })); }
    else lock.doi();          // chưa quá hạn -> gỡ tấm che, không hỏi gì
  });
}

/* ---------------- tự lên bản mới ----------------
   Trên iPhone, app "Thêm vào Màn hình chính" không có thanh địa chỉ, và cử
   chỉ vuốt xuống đã bị app dùng để làm mới dữ liệu — nên người dùng KHÔNG
   có cách nào tải lại trang. Thêm vào đó, service worker luôn trả bản đã
   lưu trước, nên mở app lên là chạy mã của lần trước.
   Kết quả: cài bản mới xong vẫn thấy số phiên bản cũ, phải thoát hẳn app
   rồi mở lại mới đổi. Đoạn dưới xoá bỏ bước thủ công đó. */
let daCoChu = false;     // trang này đã do một service worker điều khiển từ đầu?
let dangChoTaiLai = false;

function theoDoiBanMoi() {
  daCoChu = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Lần đầu cài service worker cũng bắn sự kiện này, nhưng lúc đó mã đang
    // chạy đã là mã mới nhất rồi — tải lại chỉ tổ nháy màn hình vô cớ.
    if (!daCoChu || dangChoTaiLai) return;
    dangChoTaiLai = true;
    taiLaiKhiRanh();
  });
}

/** Trang này có đang bận việc của người dùng không? */
function dangBan() {
  return (document.getElementById('sheet-root')?.children.length || 0) > 0
      || syncing || refreshing;
}

/**
 * Tải lại để dùng bản mới — nhưng tuyệt đối không cướp mất việc đang làm.
 * Đang mở popup chọn hạng mục hay đang đẩy dữ liệu lên Google mà tải lại
 * thì người dùng mất công gõ, hoặc lần đẩy đó đứt giữa chừng.
 */
function taiLaiKhiRanh(lan = 0) {
  if (!dangBan()) { location.reload(); return; }
  if (lan === 0) toast('Đã có bản mới — sẽ cập nhật ngay khi bạn xong việc này.');
  if (lan > 150) { dangChoTaiLai = false; return; }   // quá 5 phút thì để lần mở sau
  setTimeout(() => taiLaiKhiRanh(lan + 1), 2000);
}

boot();

// tiện cho việc gỡ lỗi trong Safari Web Inspector
window.__app = { app, store, ctx, navigate, sync, runSync, lamMoi, dangBan, taiLaiKhiRanh, xoaCoHoanTac, swipe, lock };
