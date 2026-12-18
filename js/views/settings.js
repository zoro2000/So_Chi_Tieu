/* ============================================================
   views/settings.js — Cài đặt, hạng mục, sao lưu dữ liệu
   ============================================================ */

import * as store from '../store.js';
import * as db from '../db.js';
import { makeCategory } from '../categories.js';
import { openSheet, confirmSheet, toast } from '../ui.js';
import { esc, fmtVND, fmtNum, parseAmount, download, $, $$ } from '../util.js';

const EMOJIS = ['🍜','🛒','⛽','🏠','💡','📱','🛍️','🏥','📚','🎬','✈️','🏋️','❤️','🎁','🛡️','💳','📈','🧾','🐶','🤝','💰','🎉','🏦','↩️','💵','☕','🚕','👕','💊','🎧','🧸','🔖'];

export async function render(ctx) {
  ctx.setTitle('Cài đặt', '');
  ctx.setActions('');

  const nTx = (await store.allTx()).length;
  const nCat = store.state.categories.filter(c => !c.archived).length;
  const nRule = store.state.rules.length;
  const theme = store.state.settings.theme || 'auto';

  let storageInfo = '';
  try {
    const est = await navigator.storage?.estimate?.();
    if (est?.usage != null) storageInfo = `${(est.usage / 1048576).toFixed(1)} MB đã dùng`;
  } catch {}
  const persisted = await navigator.storage?.persisted?.().catch(() => false);

  ctx.setHTML(`
    <section class="card">
      <div class="card-head"><h2 class="card-title">Giao diện</h2></div>
      <p class="card-sub">Chế độ sáng / tối</p>
      <div class="seg" role="group" aria-label="Giao diện">
        <button type="button" data-theme="auto"  aria-pressed="${theme === 'auto'}">Theo máy</button>
        <button type="button" data-theme="light" aria-pressed="${theme === 'light'}">Sáng</button>
        <button type="button" data-theme="dark"  aria-pressed="${theme === 'dark'}">Tối</button>
      </div>
    </section>

    <section class="card card-pad0">
      <div class="row-between" style="padding:14px 16px 10px">
        <div>
          <h2 class="card-title">Hạng mục chi tiêu</h2>
          <div class="tiny muted" style="margin-top:2px">${nCat} hạng mục đang dùng</div>
        </div>
        <button class="btn sm" data-addcat style="flex:none">Thêm</button>
      </div>
      <div class="list">
        ${['expense', 'income'].map(tp => `
          <div class="day-head">${tp === 'expense' ? 'KHOẢN CHI' : 'KHOẢN THU'}</div>
          ${store.catsOf(tp).map(c => `
            <button class="list-row" type="button" data-editcat="${esc(c.id)}">
              <span class="ic" aria-hidden="true">${esc(c.icon)}</span>
              <span style="min-width:0">
                <span class="t1" style="display:block">${esc(c.name)}</span>
                <span class="t2" style="display:block">${c.budget > 0 ? 'Ngân sách ' + esc(fmtVND(c.budget)) : (c.keywords?.length ? c.keywords.length + ' từ khoá nhận diện' : 'Không có từ khoá')}</span>
              </span>
              <span class="amt muted" style="font-weight:400">›</span>
            </button>`).join('')}
        `).join('')}
      </div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">Tự động phân loại</h2></div>
      <p class="card-sub">App ghi nhớ lựa chọn của bạn để lần sau tự xếp hạng mục cho nội dung tương tự.</p>
      <label style="display:flex;gap:10px;align-items:flex-start;font-size:14px">
        <input type="checkbox" data-learn ${store.state.settings.learnRules ? 'checked' : ''} style="margin-top:3px;width:20px;height:20px">
        <span>Ghi nhớ lựa chọn hạng mục</span>
      </label>
      ${nRule ? `<details class="faq" style="margin-top:12px">
        <summary>${nRule} quy tắc đã học</summary>
        <div class="body">
          ${store.state.rules.sort((a, b) => (b.hits || 0) - (a.hits || 0)).map(r => `
            <div class="row-between" style="padding:7px 0;border-bottom:1px solid var(--divider)">
              <span style="min-width:0;overflow:hidden;text-overflow:ellipsis">
                “${esc(r.key)}” → ${esc(store.catIcon(r.categoryId))} ${esc(store.catName(r.categoryId))}
              </span>
              <button type="button" class="icon-btn" data-delrule="${esc(r.id)}" aria-label="Xoá quy tắc"
                style="color:var(--bad);width:auto;padding:0 8px;font-size:13px">Xoá</button>
            </div>`).join('')}
        </div></details>` : ''}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">Sao lưu &amp; khôi phục</h2></div>
      <p class="card-sub">Toàn bộ dữ liệu nằm trên máy bạn. Hãy xuất tệp sao lưu định kỳ và lưu vào iCloud Drive / Files.</p>
      <div class="stack">
        <button type="button" class="btn ghost" data-export>Xuất tệp sao lưu (.json)</button>
        <button type="button" class="btn ghost" data-csv>Xuất bảng tính (.csv cho Excel / Numbers)</button>
        <button type="button" class="btn ghost" data-import>Khôi phục từ tệp sao lưu</button>
        <input type="file" accept="application/json,.json" data-importfile hidden>
      </div>
      <dl class="kv" style="margin-top:14px">
        <dt>Giao dịch</dt><dd>${nTx}</dd>
        <dt>Dung lượng</dt><dd>${esc(storageInfo || 'không rõ')}</dd>
        <dt>Lưu lâu dài</dt><dd>${persisted ? 'đã bật' : '<button type="button" data-persist style="color:var(--accent);font-weight:550">bật ngay</button>'}</dd>
      </dl>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">Về ứng dụng</h2></div>
      <details class="faq">
        <summary>Dữ liệu của tôi nằm ở đâu?</summary>
        <div class="body">Toàn bộ nằm trong bộ nhớ trình duyệt (IndexedDB) ngay trên iPhone của bạn. Không có máy chủ,
        không tài khoản, không ai khác đọc được. Đổi lại: nếu bạn xoá app khỏi Màn hình chính và xoá dữ liệu Safari
        thì dữ liệu mất — hãy xuất tệp sao lưu định kỳ.</div>
      </details>
      <details class="faq">
        <summary>Giữ dữ liệu an toàn</summary>
        <div class="body"><ol>
          <li>Bấm <b>Bật ngay</b> ở mục “Lưu lâu dài” phía trên.</li>
          <li>Mỗi tháng xuất một tệp <b>.json</b> và lưu vào Files / iCloud Drive.</li>
          <li>Không dùng “Xoá dữ liệu trang web” trong Cài đặt Safari.</li>
        </ol></div>
      </details>
      <details class="faq">
        <summary>Phiên bản &amp; giấy phép</summary>
        <div class="body">Sổ Chi Tiêu 1.0 — mã nguồn của riêng bạn, chạy offline.
        Thư viện duy nhất dùng tới là Tesseract.js (giấy phép Apache-2.0, miễn phí) và chỉ dùng khi bạn quét ảnh.
        Không có phí, không quảng cáo, không mua trong ứng dụng.</div>
      </details>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title" style="color:var(--bad)">Xoá dữ liệu</h2></div>
      <p class="card-sub">Không thể hoàn tác. Hãy xuất sao lưu trước.</p>
      <button type="button" class="btn danger" data-wipe>Xoá toàn bộ giao dịch &amp; hạng mục</button>
    </section>
  `);

  /* ---------------- sự kiện ---------------- */
  const R = ctx.root;

  $$('[data-theme]', R).forEach(b => b.onclick = async () => {
    await store.savePrefs({ theme: b.dataset.theme });
    ctx.applyTheme();
    ctx.refresh({ keepScroll: true });
  });

  $('[data-learn]', R).onchange = e => store.savePrefs({ learnRules: e.target.checked });

  $$('[data-delrule]', R).forEach(b => b.onclick = async (e) => {
    e.stopPropagation();
    await store.deleteRule(b.dataset.delrule);
    toast('Đã xoá quy tắc');
    ctx.refresh({ keepScroll: true });
  });

  $('[data-addcat]', R).onclick = async () => {
    if (await categorySheet(null)) ctx.refresh({ keepScroll: true });
  };
  $$('[data-editcat]', R).forEach(b => b.onclick = async () => {
    if (await categorySheet(store.catById(b.dataset.editcat))) ctx.refresh({ keepScroll: true });
  });

  $('[data-export]', R).onclick = async () => {
    const data = await store.exportAll();
    const d = new Date().toISOString().slice(0, 10);
    download(`so-chi-tieu-${d}.json`, JSON.stringify(data, null, 1));
    toast('Đã tạo tệp sao lưu — chọn "Lưu vào Tệp" để giữ lại');
  };
  $('[data-csv]', R).onclick = async () => {
    const csv = await store.exportCSV();
    const d = new Date().toISOString().slice(0, 10);
    download(`so-chi-tieu-${d}.csv`, csv, 'text/csv');
    toast('Đã tạo tệp CSV');
  };
  const impFile = $('[data-importfile]', R);
  $('[data-import]', R).onclick = () => impFile.click();
  impFile.onchange = async () => {
    const f = impFile.files?.[0]; impFile.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const ok = await confirmSheet({
        title: 'Khôi phục dữ liệu?',
        message: `Tệp chứa ${data.transactions?.length ?? 0} giao dịch và ${data.categories?.length ?? 0} hạng mục. `
               + 'Dữ liệu sẽ được gộp vào sổ hiện tại (giao dịch trùng mã sẽ bỏ qua).',
        confirmLabel: 'Khôi phục',
      });
      if (!ok) return;
      const res = await store.importAll(data, { merge: true });
      toast(`Đã thêm ${res.added} giao dịch, bỏ qua ${res.skipped} trùng`);
      ctx.refresh();
    } catch (err) {
      toast('Tệp không đọc được: ' + (err?.message || 'lỗi định dạng'));
    }
  };

  $('[data-persist]', R)?.addEventListener('click', async () => {
    const ok = await navigator.storage?.persist?.();
    toast(ok ? 'Đã bật lưu lâu dài' : 'Trình duyệt chưa cho phép — hãy thêm app vào Màn hình chính rồi thử lại');
    ctx.refresh({ keepScroll: true });
  });

  $('[data-wipe]', R).onclick = async () => {
    const ok = await confirmSheet({
      title: 'Xoá toàn bộ dữ liệu?',
      message: `Sẽ xoá ${nTx} giao dịch, mọi hạng mục tự tạo và quy tắc đã học. Không thể hoàn tác.`,
      confirmLabel: 'Xoá tất cả', danger: true,
    });
    if (!ok) return;
    await db.wipe();
    store.state.txCache.clear();
    store.state.categories = []; store.state.rules = [];
    await store.init();
    toast('Đã xoá sạch dữ liệu');
    ctx.go('overview');
  };
}

/* ============================================================
   Sheet thêm / sửa hạng mục
   ============================================================ */
function categorySheet(cat) {
  const isNew = !cat;
  let icon = cat?.icon || '🔖';
  let type = cat?.type || 'expense';

  return new Promise(resolve => {
    let settled = false;
    const finish = v => { if (!settled) { settled = true; resolve(v); } };

    const api = openSheet({
      title: isNew ? 'Hạng mục mới' : 'Sửa hạng mục',
      leftLabel: 'Huỷ',
      bodyHTML: `
        <div class="field">
          <label for="ct-name">Tên hạng mục</label>
          <input id="ct-name" class="input" maxlength="32" value="${esc(cat?.name || '')}" placeholder="Ví dụ: Cà phê">
        </div>
        ${isNew ? `<div class="seg" role="group" aria-label="Loại" style="margin-bottom:14px">
          <button type="button" data-type="expense" aria-pressed="${type === 'expense'}">Khoản chi</button>
          <button type="button" data-type="income"  aria-pressed="${type === 'income'}">Khoản thu</button>
        </div>` : ''}
        <div class="field">
          <label>Biểu tượng</label>
          <div class="chipgrid" style="grid-template-columns:repeat(auto-fill,minmax(48px,1fr))" data-emojis>
            ${EMOJIS.map(e => `<button type="button" class="chip" data-emo="${e}" aria-pressed="${e === icon}"
              style="justify-content:center;min-height:46px"><span class="e" style="font-size:21px">${e}</span></button>`).join('')}
          </div>
        </div>
        <div class="field">
          <label for="ct-budget">Ngân sách mỗi tháng (tuỳ chọn)</label>
          <input id="ct-budget" class="input" inputmode="decimal" value="${cat?.budget ? esc(fmtNum(cat.budget)) : ''}" placeholder="Để trống nếu không đặt hạn mức">
        </div>
        <div class="field">
          <label for="ct-kw">Từ khoá nhận diện</label>
          <textarea id="ct-kw" class="input" rows="3" spellcheck="false"
            placeholder="cach nhau bang dau phay: ca phe, cafe, highlands">${esc((cat?.keywords || []).join(', '))}</textarea>
          <p class="tiny muted" style="margin:0">Nội dung chuyển khoản chứa một trong các từ này sẽ tự xếp vào hạng mục. Nên viết không dấu.</p>
        </div>
        <button type="button" class="btn" data-save>${isNew ? 'Thêm hạng mục' : 'Lưu thay đổi'}</button>
        ${(!isNew && !cat.isOther) ? '<button type="button" class="btn danger" data-del style="margin-top:10px">Xoá hạng mục</button>' : ''}
      `,
      onClose: () => finish(null),
    });

    const B = api.body;
    $$('[data-emo]', B).forEach(b => b.onclick = () => {
      icon = b.dataset.emo;
      $$('[data-emo]', B).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    });
    $$('[data-type]', B).forEach(b => b.onclick = () => {
      type = b.dataset.type;
      $$('[data-type]', B).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    });

    $('[data-save]', B).onclick = async () => {
      const name = $('#ct-name', B).value.trim();
      if (!name) return $('#ct-name', B).focus();
      const keywords = $('#ct-kw', B).value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      const budget = Math.max(0, parseAmount($('#ct-budget', B).value) || 0);
      const next = isNew
        ? { ...makeCategory({ name, icon, type, order: store.state.categories.length }), keywords, budget }
        : { ...cat, name, icon, keywords, budget };
      await store.saveCategory(next);
      toast(isNew ? 'Đã thêm hạng mục' : 'Đã lưu');
      finish(next); api.close();
    };

    $('[data-del]', B)?.addEventListener('click', async () => {
      const ok = await confirmSheet({
        title: `Xoá "${cat.name}"?`,
        message: 'Các giao dịch thuộc hạng mục này sẽ được chuyển sang mục “Khác”.',
        confirmLabel: 'Xoá hạng mục', danger: true,
      });
      if (!ok) return;
      await store.deleteCategory(cat.id);
      toast('Đã xoá hạng mục');
      finish({ deleted: true }); api.close();
    });
  });
}

void fmtVND;
