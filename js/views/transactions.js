/* ============================================================
   views/transactions.js — danh sách giao dịch gom nhóm theo NGÀY
   ============================================================ */

import * as store from '../store.js';
import { fmtVND, fmtShort, monthLabel, dayLabel, groupBy, sum, esc, debounce } from '../util.js';
import { txSheet } from '../ui.js';
import { rowHTML } from './overview.js';

const filter = { text: '', type: 'all', categoryId: null };

export async function render(ctx) {
  const mk = ctx.month;
  let list = await store.txOfMonth(mk);

  if (filter.type !== 'all') list = list.filter(t => t.type === filter.type);
  if (filter.categoryId) list = list.filter(t => t.categoryId === filter.categoryId);
  if (filter.text) {
    const q = filter.text.toLowerCase();
    const { noDia } = await import('../util.js');
    const nq = noDia(q);
    list = list.filter(t => noDia([t.note, t.counterparty, t.bank, store.catName(t.categoryId), String(t.amount)].join(' ')).includes(nq));
  }

  const exp = sum(list.filter(t => t.type === 'expense'), t => t.amount);
  const inc = sum(list.filter(t => t.type === 'income'), t => t.amount);

  ctx.setTitle('Giao dịch', `${monthLabel(mk, true)} · ${list.length} khoản`);
  ctx.setActions(`<button class="icon-btn" data-act="add" aria-label="Thêm giao dịch">
      <svg viewBox="0 0 24 24"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/></svg></button>`);

  /* bộ lọc (một hàng, nằm trên toàn bộ danh sách) */
  const cats = [...store.catsOf('expense'), ...store.catsOf('income')];
  const bar = `
    <div class="card" style="padding:12px">
      ${ctx.monthStepper()}
      <div class="field" style="margin:12px 0 10px">
        <input class="input" type="search" data-q placeholder="Tìm ghi chú, hạng mục, số tiền…"
               value="${esc(filter.text)}" autocomplete="off">
      </div>
      <div class="seg" role="group" aria-label="Lọc theo loại">
        <button type="button" data-f="all"     aria-pressed="${filter.type === 'all'}">Tất cả</button>
        <button type="button" data-f="expense" aria-pressed="${filter.type === 'expense'}">Chi</button>
        <button type="button" data-f="income"  aria-pressed="${filter.type === 'income'}">Thu</button>
      </div>
      <select class="input" data-cat style="margin-top:10px">
        <option value="">Mọi hạng mục</option>
        ${cats.map(c => `<option value="${esc(c.id)}"${filter.categoryId === c.id ? ' selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('')}
      </select>
      <div class="row-between tiny muted" style="margin-top:11px">
        <span>Chi <b style="color:var(--text-1)">${esc(fmtVND(exp))}</b></span>
        <span>Thu <b style="color:var(--good)">${esc(fmtVND(inc))}</b></span>
      </div>
    </div>`;

  /* gom nhóm theo ngày */
  let body;
  if (!list.length) {
    body = `<div class="card"><div class="empty"><b>Không có giao dịch</b>
      ${filter.text || filter.categoryId || filter.type !== 'all'
        ? 'Thử bỏ bớt bộ lọc.' : 'Tháng này chưa có khoản nào được ghi.'}</div></div>`;
  } else {
    const byDay = [...groupBy(list, t => t.dayKey).entries()].sort((a, b) => b[0].localeCompare(a[0]));
    body = byDay.map(([dk, items]) => {
      const dExp = sum(items.filter(t => t.type === 'expense'), t => t.amount);
      const dInc = sum(items.filter(t => t.type === 'income'), t => t.amount);
      return `<section class="card card-pad0">
        <div class="day-head">
          <span>${esc(dayLabel(dk))}</span>
          <span class="s">${dExp ? '−' + esc(fmtShort(dExp)) : ''}${dInc ? `  <span style="color:var(--good)">+${esc(fmtShort(dInc))}</span>` : ''}</span>
        </div>
        <div class="list">${items.sort((a, b) => b.ts - a.ts).map(rowHTML).join('')}</div>
      </section>`;
    }).join('');
  }

  ctx.setHTML(bar + body);

  /* sự kiện */
  const q = ctx.root.querySelector('[data-q]');
  q.addEventListener('input', debounce(e => { filter.text = e.target.value; ctx.refresh({ keepScroll: true }); }, 320));
  ctx.root.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter.type = b.dataset.f; ctx.refresh({ keepScroll: true }); });
  ctx.root.querySelector('[data-cat]').onchange = e => { filter.categoryId = e.target.value || null; ctx.refresh({ keepScroll: true }); };
  ctx.on('[data-act="add"]', async () => { if (await txSheet()) ctx.refresh(); });
  ctx.onRow();
}

export function resetFilter(patch = {}) { Object.assign(filter, { text: '', type: 'all', categoryId: null }, patch); }
