/* ============================================================
   ui.js — sheet, toast, popup chọn hạng mục, form sửa giao dịch
   ============================================================ */

import { esc, fmtVND, fmtNum, parseAmount, toLocalInput, fmtDateTime, haptic, el, $, $$ } from './util.js';
import * as store from './store.js';
import { makeCategory } from './categories.js';

/* ---------------- toast ---------------- */
export function toast(msg, ms = 2600) {
  const root = document.getElementById('toast-root');
  const t = el(`<div class="toast">${esc(msg)}</div>`);
  root.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .25s'; }, ms - 250);
  setTimeout(() => t.remove(), ms);
}

/**
 * Lời báo có kèm một nút bấm — dùng cho "Hoàn tác" sau khi xoá.
 * Hết giờ mà không ai bấm thì coi như người dùng đồng ý, không hỏi lại.
 * @param {string} msg   câu thông báo
 * @param {string} nhan  chữ trên nút
 * @param {() => any} khiBam
 * @param {number} ms    bao lâu thì tự biến mất
 */
export function toastAction(msg, nhan, khiBam, ms = 6000) {
  const root = document.getElementById('toast-root');
  const t = el(`<div class="toast has-act">
      <span>${esc(msg)}</span>
      <button type="button" class="toast-btn">${esc(nhan)}</button>
    </div>`);
  root.appendChild(t);
  let xong = false;
  const dong = () => {
    if (xong) return; xong = true;
    t.style.opacity = '0'; t.style.transition = 'opacity .2s';
    setTimeout(() => t.remove(), 220);
  };
  t.querySelector('.toast-btn').addEventListener('click', async () => {
    if (xong) return;
    dong();
    await khiBam();
  });
  setTimeout(dong, ms);
  return dong;
}

/* ---------------- lớp phủ tiến trình ---------------- */
/** Hộp tiến trình chặn thao tác, dùng khi OCR chạy từ bất kỳ màn hình nào. */
export function progressOverlay(title = 'Đang xử lý') {
  const root = document.getElementById('sheet-root');
  const scrim = el('<div class="scrim" role="presentation"></div>');
  const box = el(`<div class="prog-box" role="status" aria-live="polite">
      <div class="prog-title">${esc(title)}</div>
      <div class="progress"><i style="width:4%"></i></div>
      <div class="prog-sub">Đang chuẩn bị…</div>
    </div>`);
  root.append(scrim, box);
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => { scrim.classList.add('in'); box.classList.add('in'); });
  let closed = false;
  return {
    set(pct, text) {
      box.querySelector('.progress i').style.width = Math.round(Math.max(0.04, pct) * 100) + '%';
      if (text) box.querySelector('.prog-sub').textContent = text;
    },
    close() {
      if (closed) return; closed = true;
      scrim.classList.remove('in'); box.classList.remove('in');
      setTimeout(() => { scrim.remove(); box.remove(); if (openCount <= 0) document.body.style.overflow = ''; }, 250);
    },
  };
}

/* ---------------- sheet ---------------- */
let openCount = 0;

export function openSheet({ title, bodyHTML, leftLabel = 'Huỷ', rightLabel = '', onMount, onRight, onClose, dismissible = true }) {
  const root = document.getElementById('sheet-root');
  const scrim = el('<div class="scrim" role="presentation"></div>');
  const sheet = el(`
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-grip" aria-hidden="true"></div>
      <div class="sheet-head">
        <button type="button" class="lnk" data-act="left">${esc(leftLabel)}</button>
        <h2>${esc(title)}</h2>
        <button type="button" class="lnk r" data-act="right"${rightLabel ? '' : ' style="visibility:hidden"'}>${esc(rightLabel)}</button>
      </div>
      <div class="sheet-body"></div>
    </section>`);
  sheet.querySelector('.sheet-body').innerHTML = bodyHTML;
  root.append(scrim, sheet);
  openCount++;
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => { scrim.classList.add('in'); sheet.classList.add('in'); });

  let closed = false;
  const close = (result) => {
    if (closed) return; closed = true;
    scrim.classList.remove('in'); sheet.classList.remove('in');
    setTimeout(() => { scrim.remove(); sheet.remove(); if (--openCount <= 0) document.body.style.overflow = ''; }, 280);
    onClose?.(result);
  };

  const api = { sheet, body: sheet.querySelector('.sheet-body'), close, setRight(label, enabled = true) {
    const b = sheet.querySelector('[data-act="right"]');
    b.textContent = label; b.style.visibility = label ? 'visible' : 'hidden';
    b.disabled = !enabled; b.style.opacity = enabled ? '1' : '.4';
  } };

  sheet.querySelector('[data-act="left"]').onclick = () => close(null);
  sheet.querySelector('[data-act="right"]').onclick = () => onRight?.(api);
  if (dismissible) scrim.onclick = () => close(null);

  onMount?.(api);
  return api;
}

/* ---------------- confirm ---------------- */
export function confirmSheet({ title, message, confirmLabel = 'Đồng ý', danger = false }) {
  return new Promise(resolve => {
    let done = false;
    const api = openSheet({
      title,
      leftLabel: 'Huỷ',
      bodyHTML: `<p class="muted" style="margin:2px 0 18px;font-size:14.5px;line-height:1.55">${esc(message)}</p>
                 <button type="button" class="btn ${danger ? 'danger' : ''}" data-ok>${esc(confirmLabel)}</button>`,
      onClose: () => { if (!done) resolve(false); },
    });
    api.body.querySelector('[data-ok]').onclick = () => { done = true; api.close(); resolve(true); };
  });
}

/* ============================================================
   POPUP CHỌN HẠNG MỤC  (yêu cầu: khi nội dung CK không nói rõ
   khoản tiền thuộc hạng mục nào → hỏi người dùng chọn hoặc nhập)
   ============================================================ */

function chipGrid(type, selectedId) {
  const cats = store.catsOf(type);
  return `<div class="chipgrid" data-chips>` + cats.map(c => `
    <button type="button" class="chip" data-cat="${esc(c.id)}" aria-pressed="${c.id === selectedId}">
      <span class="e" aria-hidden="true">${esc(c.icon)}</span><span class="n">${esc(c.name)}</span>
    </button>`).join('') + `</div>`;
}

/**
 * Hiện popup xem lại / phân loại một giao dịch vừa quét được.
 * @param {object} parsed  kết quả từ parser.parseOne()
 * @param {object} opts    { index, count, guessed }
 * @returns {Promise<object|null>} draft đã hoàn chỉnh, hoặc null nếu bỏ qua
 */
export function reviewSheet(parsed, opts = {}) {
  const { index = 1, count = 1, guessed = null } = opts;
  const unknown = !guessed;
  let type = parsed.direction === 'income' ? 'income' : 'expense';
  let selected = guessed?.categoryId || null;

  return new Promise(resolve => {
    let settled = false;
    const finish = (v) => { if (!settled) { settled = true; resolve(v); } };

    const warnHTML = (parsed.warnings || []).length
      ? `<p class="tiny" style="color:var(--warning);margin:8px 0 0">⚠︎ ${parsed.warnings.map(esc).join(' ')}</p>` : '';

    const confPct = Math.round((parsed.confidence ?? 1) * 100);
    const confBadge = confPct >= 75 ? `<span class="badge ok">Đọc rõ ${confPct}%</span>`
                                     : `<span class="badge warn">Độ tin cậy ${confPct}% — hãy kiểm tra lại</span>`;

    const altHTML = (parsed.altAmounts || []).length
      ? `<div class="field"><label>Máy còn đọc được các số khác — bấm để thay</label>
         <div class="btn-row" style="flex-wrap:wrap">${parsed.altAmounts.map(v =>
           `<button type="button" class="btn ghost sm" data-alt="${v}">${esc(fmtNum(v))}</button>`).join('')}</div></div>` : '';

    const body = `
      <div class="receipt">
        <div class="row-between" style="align-items:flex-start">
          <div>
            <div class="tiny muted">${type === 'income' ? 'Tiền vào' : 'Tiền ra'}</div>
            <div class="amount" style="color:${type === 'income' ? 'var(--good)' : 'var(--text-1)'}">
              ${type === 'income' ? '+' : '−'}${esc(fmtVND(parsed.amount))}</div>
          </div>
          ${confBadge}
        </div>
        <dl>
          ${parsed.content ? `<dt>Nội dung</dt><dd>${esc(parsed.content)}</dd>` : ''}
          ${parsed.counterparty ? `<dt>Đối tác</dt><dd>${esc(parsed.counterparty)}</dd>` : ''}
          ${parsed.bank ? `<dt>Ngân hàng</dt><dd>${esc(parsed.bank)}</dd>` : ''}
          <dt>Thời gian</dt><dd>${esc(fmtDateTime(parsed.ts))}</dd>
          ${parsed.fee ? `<dt>Phí</dt><dd>${esc(fmtVND(parsed.fee))}</dd>` : ''}
        </dl>
        ${warnHTML}
      </div>

      ${count > 1 ? `<p class="tiny muted" style="margin:-6px 0 12px">Giao dịch ${index}/${count}</p>` : ''}

      <div class="seg" role="group" aria-label="Loại giao dịch" style="margin-bottom:14px">
        <button type="button" data-type="expense" aria-pressed="${type === 'expense'}">Khoản chi</button>
        <button type="button" data-type="income"  aria-pressed="${type === 'income'}">Khoản thu</button>
      </div>

      <div class="field">
        <label for="rv-amt">Số tiền</label>
        <input id="rv-amt" class="input big" inputmode="decimal" value="${esc(fmtNum(parsed.amount))}">
      </div>
      ${altHTML}
      <div class="field">
        <label for="rv-note">Ghi chú</label>
        <input id="rv-note" class="input" value="${esc(parsed.note || '')}" placeholder="Ví dụ: ăn trưa với đồng nghiệp">
      </div>
      <div class="field">
        <label for="rv-date">Thời gian</label>
        <input id="rv-date" class="input" type="datetime-local" value="${esc(toLocalInput(parsed.ts))}">
      </div>

      <div class="field">
        <label>${unknown ? 'Khoản này thuộc hạng mục nào? (bắt buộc)' : 'Hạng mục'}</label>
        ${unknown ? '<p class="tiny muted" style="margin:-2px 0 8px">Nội dung chuyển khoản không nói rõ hạng mục. Hãy chọn một mục có sẵn hoặc tạo mục mới.</p>' : ''}
        <div data-chipwrap>${chipGrid(type, selected)}</div>
      </div>

      <div class="field">
        <label for="rv-new">Hoặc nhập hạng mục mới</label>
        <div style="display:flex;gap:8px">
          <input id="rv-new" class="input" placeholder="Tên hạng mục mới" maxlength="32">
          <button type="button" class="btn ghost sm" data-addcat style="flex:none">Thêm</button>
        </div>
      </div>

      <label style="display:flex;gap:10px;align-items:flex-start;margin:4px 0 18px;font-size:13.5px">
        <input type="checkbox" id="rv-learn" ${store.state.settings.learnRules ? 'checked' : ''} style="margin-top:3px;width:20px;height:20px">
        <span>Ghi nhớ: lần sau nội dung tương tự sẽ tự xếp vào hạng mục này</span>
      </label>

      <button type="button" class="btn" data-save>Lưu giao dịch</button>
      <button type="button" class="btn ghost" data-skip style="margin-top:10px">Bỏ qua giao dịch này</button>
    `;

    const api = openSheet({
      title: unknown ? 'Chọn hạng mục' : 'Xác nhận giao dịch',
      leftLabel: 'Đóng',
      bodyHTML: body,
      onClose: () => finish(null),
    });

    const B = api.body;
    const saveBtn = B.querySelector('[data-save]');
    const refreshSave = () => {
      const ok = !!selected && parseAmount($('#rv-amt', B).value) > 0;
      saveBtn.disabled = !ok;
      saveBtn.textContent = ok ? 'Lưu giao dịch' : (!selected ? 'Hãy chọn hạng mục' : 'Nhập số tiền hợp lệ');
    };

    // chọn chip
    const wireChips = () => {
      $$('[data-cat]', B).forEach(btn => btn.onclick = () => {
        selected = btn.dataset.cat;
        $$('[data-cat]', B).forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
        haptic(); refreshSave();
      });
    };
    wireChips();

    // đổi loại thu/chi -> nạp lại danh sách hạng mục
    $$('[data-type]', B).forEach(btn => btn.onclick = () => {
      type = btn.dataset.type;
      $$('[data-type]', B).forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      selected = null;
      B.querySelector('[data-chipwrap]').innerHTML = chipGrid(type, null);
      wireChips(); refreshSave();
    });

    // thay số tiền bằng ứng viên khác
    $$('[data-alt]', B).forEach(b => b.onclick = () => {
      $('#rv-amt', B).value = fmtNum(Number(b.dataset.alt));
      refreshSave(); haptic();
    });

    // tạo hạng mục mới ngay trong popup
    B.querySelector('[data-addcat]').onclick = async () => {
      const name = $('#rv-new', B).value.trim();
      if (!name) { $('#rv-new', B).focus(); return; }
      const cat = makeCategory({ name, type, order: store.state.categories.length });
      await store.saveCategory(cat);
      selected = cat.id;
      $('#rv-new', B).value = '';
      B.querySelector('[data-chipwrap]').innerHTML = chipGrid(type, selected);
      wireChips(); refreshSave();
      toast(`Đã thêm hạng mục "${cat.name}"`);
    };

    $('#rv-amt', B).addEventListener('input', refreshSave);
    $('#rv-amt', B).addEventListener('blur', e => {
      const v = parseAmount(e.target.value);
      if (v > 0) e.target.value = fmtNum(v);
    });

    saveBtn.onclick = () => {
      const amount = parseAmount($('#rv-amt', B).value);
      if (!(amount > 0) || !selected) return;
      const dv = $('#rv-date', B).value;
      const ts = dv ? new Date(dv).getTime() : parsed.ts;
      const note = $('#rv-note', B).value.trim();
      const draft = {
        ...parsed, amount, direction: type, categoryId: selected, note,
        ts: isNaN(ts) ? parsed.ts : ts,
        learn: $('#rv-learn', B).checked,
      };
      finish(draft);
      api.close();
    };
    B.querySelector('[data-skip]').onclick = () => { finish(null); api.close(); };

    refreshSave();
  });
}

/* ============================================================
   FORM THÊM / SỬA GIAO DỊCH THỦ CÔNG
   ============================================================ */
export function txSheet(existing = null) {
  const isEdit = !!existing?.id;
  let type = existing?.type || 'expense';
  let selected = existing?.categoryId || null;

  return new Promise(resolve => {
    let settled = false;
    const finish = v => { if (!settled) { settled = true; resolve(v); } };

    const body = `
      <div class="seg" role="group" aria-label="Loại giao dịch" style="margin-bottom:16px">
        <button type="button" data-type="expense" aria-pressed="${type === 'expense'}">Khoản chi</button>
        <button type="button" data-type="income"  aria-pressed="${type === 'income'}">Khoản thu</button>
      </div>
      <div class="field">
        <label for="tx-amt">Số tiền</label>
        <input id="tx-amt" class="input big" inputmode="decimal" placeholder="0"
               value="${existing ? esc(fmtNum(existing.amount)) : ''}">
        <p class="tiny muted" style="margin:0">Gõ tắt cũng được: <b>50k</b> = 50.000 · <b>1,5tr</b> = 1.500.000</p>
      </div>
      <div class="field">
        <label>Hạng mục</label>
        <div data-chipwrap>${chipGrid(type, selected)}</div>
      </div>
      <div class="field">
        <label for="tx-new">Hoặc nhập hạng mục mới</label>
        <div style="display:flex;gap:8px">
          <input id="tx-new" class="input" placeholder="Tên hạng mục mới" maxlength="32">
          <button type="button" class="btn ghost sm" data-addcat style="flex:none">Thêm</button>
        </div>
      </div>
      <div class="field">
        <label for="tx-note">Ghi chú</label>
        <input id="tx-note" class="input" value="${esc(existing?.note || '')}" placeholder="Ví dụ: cà phê sáng">
      </div>
      <div class="field">
        <label for="tx-date">Thời gian</label>
        <input id="tx-date" class="input" type="datetime-local" value="${toLocalInput(existing?.ts ?? Date.now())}">
      </div>
      <button type="button" class="btn" data-save>${isEdit ? 'Lưu thay đổi' : 'Thêm giao dịch'}</button>
      ${isEdit ? '<button type="button" class="btn danger" data-del style="margin-top:10px">Xoá giao dịch</button>' : ''}
      ${existing?.raw ? `<details class="faq" style="margin-top:14px"><summary>Nội dung gốc đã quét</summary>
        <div class="body"><code style="white-space:pre-wrap;display:block;padding:8px">${esc(existing.raw)}</code></div></details>` : ''}
    `;

    const api = openSheet({
      title: isEdit ? 'Sửa giao dịch' : 'Thêm giao dịch',
      leftLabel: 'Huỷ',
      bodyHTML: body,
      onClose: () => finish(null),
    });
    const B = api.body;
    const saveBtn = B.querySelector('[data-save]');
    const refresh = () => {
      saveBtn.disabled = !(parseAmount($('#tx-amt', B).value) > 0 && selected);
      saveBtn.style.opacity = saveBtn.disabled ? '.45' : '1';
    };
    const wireChips = () => $$('[data-cat]', B).forEach(btn => btn.onclick = () => {
      selected = btn.dataset.cat;
      $$('[data-cat]', B).forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      haptic(); refresh();
    });
    wireChips();

    $$('[data-type]', B).forEach(btn => btn.onclick = () => {
      type = btn.dataset.type;
      $$('[data-type]', B).forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      selected = null;
      B.querySelector('[data-chipwrap]').innerHTML = chipGrid(type, null);
      wireChips(); refresh();
    });

    B.querySelector('[data-addcat]').onclick = async () => {
      const name = $('#tx-new', B).value.trim();
      if (!name) return $('#tx-new', B).focus();
      const cat = makeCategory({ name, type, order: store.state.categories.length });
      await store.saveCategory(cat);
      selected = cat.id;
      $('#tx-new', B).value = '';
      B.querySelector('[data-chipwrap]').innerHTML = chipGrid(type, selected);
      wireChips(); refresh();
      toast(`Đã thêm hạng mục "${cat.name}"`);
    };

    $('#tx-amt', B).addEventListener('input', refresh);
    $('#tx-amt', B).addEventListener('blur', e => {
      const v = parseAmount(e.target.value);
      if (v > 0) e.target.value = fmtNum(v);
    });

    saveBtn.onclick = async () => {
      const amount = parseAmount($('#tx-amt', B).value);
      if (!(amount > 0) || !selected) return;
      const ts = new Date($('#tx-date', B).value).getTime();
      const draft = {
        ...(existing || {}),
        amount, type, direction: type, categoryId: selected,
        note: $('#tx-note', B).value.trim(),
        ts: isNaN(ts) ? Date.now() : ts,
        source: existing?.source || 'manual',
      };
      const saved = isEdit ? await store.updateTx(store.makeTx({ ...draft, id: existing.id, createdAt: existing.createdAt }))
                           : await store.addTx(draft);
      toast(isEdit ? 'Đã lưu thay đổi' : 'Đã thêm giao dịch');
      finish(saved); api.close();
    };

    B.querySelector('[data-del]')?.addEventListener('click', async () => {
      const ok = await confirmSheet({
        title: 'Xoá giao dịch?',
        message: `Xoá vĩnh viễn khoản ${fmtVND(existing.amount)} ngày ${fmtDateTime(existing.ts)}. Thao tác này không hoàn tác được.`,
        confirmLabel: 'Xoá giao dịch', danger: true,
      });
      if (!ok) return;
      await store.deleteTx(existing.id);
      toast('Đã xoá giao dịch');
      finish({ deleted: true }); api.close();
    });

    refresh();
    if (!isEdit) setTimeout(() => $('#tx-amt', B)?.focus(), 350);
  });
}

/* ---------------- đặt mã PIN ---------------- */
/**
 * Hỏi mã PIN 6 số, nhập hai lần cho chắc.
 * @returns {Promise<string|null>} mã PIN, hoặc null nếu người dùng huỷ
 */
export function datPinSheet({ title = 'Đặt mã PIN' } = {}) {
  return new Promise(resolve => {
    let xong = false;
    const api = openSheet({
      title,
      leftLabel: 'Huỷ',
      bodyHTML: `
        <p class="muted" style="margin:2px 0 16px;font-size:14px;line-height:1.55">
          Sáu chữ số. Quên mã này thì không có đường tắt nào lấy lại —
          bạn sẽ phải xoá dữ liệu trang web rồi khôi phục từ Google.</p>
        <div class="field">
          <label for="pin-1">Mã PIN</label>
          <input id="pin-1" class="input big" inputmode="numeric" autocomplete="off"
                 maxlength="6" placeholder="••••••">
        </div>
        <div class="field">
          <label for="pin-2">Nhập lại</label>
          <input id="pin-2" class="input big" inputmode="numeric" autocomplete="off"
                 maxlength="6" placeholder="••••••">
        </div>
        <p data-pin-msg class="tiny" style="margin:0 0 14px;min-height:18px;color:var(--bad)"></p>
        <button type="button" class="btn" data-pin-ok disabled style="opacity:.45">Đặt mã PIN</button>`,
      onClose: () => { if (!xong) resolve(null); },
    });
    const B = api.body;
    const a1 = $('#pin-1', B), a2 = $('#pin-2', B);
    const nut = B.querySelector('[data-pin-ok]');
    const msg = B.querySelector('[data-pin-msg]');

    const chiSo = (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); kiem(); };
    const kiem = () => {
      const du = /^\d{6}$/.test(a1.value) && /^\d{6}$/.test(a2.value);
      const khop = a1.value === a2.value;
      msg.textContent = du && !khop ? 'Hai lần nhập chưa giống nhau' : '';
      nut.disabled = !(du && khop);
      nut.style.opacity = nut.disabled ? '.45' : '1';
    };
    a1.addEventListener('input', chiSo);
    a2.addEventListener('input', chiSo);
    nut.onclick = () => { xong = true; const v = a1.value; api.close(); resolve(v); };
    setTimeout(() => a1.focus(), 350);
  });
}

/* ---------------- hàng chờ phân loại ---------------- */
/**
 * Lần lượt hỏi người dùng cho từng giao dịch vừa quét.
 * @returns {Promise<{saved:number, skipped:number, dup:number}>}
 */
export async function reviewQueue(parsedList) {
  let saved = 0, skipped = 0, dup = 0;
  for (let i = 0; i < parsedList.length; i++) {
    const p = parsedList[i];

    const existing = await store.findDuplicate(p.hash);
    if (existing) { dup++; continue; }

    const guessed = store.guess(p);
    const draft = await reviewSheet(p, { index: i + 1, count: parsedList.length, guessed });
    if (!draft) { skipped++; continue; }

    await store.addTx({ ...draft, source: p.source || draft.source || 'scan' });
    if (draft.learn && draft.note) await store.learnRule(draft.note, draft.categoryId);
    saved++;
  }
  return { saved, skipped, dup };
}
