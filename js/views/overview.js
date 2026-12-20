/* ============================================================
   views/overview.js — màn hình Tổng quan (theo tháng)
   ============================================================ */

import * as store from '../store.js';
import { assignSlots } from '../categories.js';
import { columnChart, donutChart, donutLegend, dataTable, vizBlock, rankBars } from '../charts.js';
import { fmtVND, fmtShort, fmtNum, fmtPct, monthLabel, addMonths, monthKey, esc, daysInMonth, dayLabel } from '../util.js';
import { txSheet, reviewQueue, toast } from '../ui.js';
import { pasteFlow, photoFlow, isStandalone } from '../capture.js';

const ARROW_UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5l7 8h-4v6h-6v-6H5z"/></svg>';
const ARROW_DN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19l-7-8h4V5h6v6h4z"/></svg>';

export function deltaHTML(pct, { invert = false } = {}) {
  if (!isFinite(pct)) return '<span class="delta up">mới phát sinh</span>';
  const up = pct > 0.5, down = pct < -0.5;
  const cls = up ? (invert ? 'down' : 'up') : down ? (invert ? 'up' : 'down') : 'flat';
  const ic = up ? ARROW_UP : down ? ARROW_DN : '';
  return `<span class="delta ${cls}">${ic}${esc(fmtPct(Math.abs(pct) < 0.05 ? 0 : pct, 0))}</span>`;
}

/** Gom hạng mục thành tối đa 8 mảnh: 7 lớn nhất + "Khác" */
export function donutData(byCat, limit = 7) {
  const named = byCat.map(r => ({
    id: r.categoryId,
    label: r.categoryId ? store.catName(r.categoryId) : 'Chưa phân loại',
    icon: r.categoryId ? store.catIcon(r.categoryId) : '❓',
    value: r.total, count: r.count,
    slotPref: r.categoryId ? (store.catById(r.categoryId)?.slot || 1) : 8,
  })).filter(r => r.value > 0);

  const head = named.slice(0, limit);
  const tail = named.slice(limit);
  if (tail.length) {
    head.push({
      id: '_rest', label: `Khác (${tail.length} hạng mục)`, icon: '➕',
      value: tail.reduce((a, b) => a + b.value, 0),
      count: tail.reduce((a, b) => a + b.count, 0), slotPref: 8,
    });
  }
  const slots = assignSlots(head.map(h => ({ id: h.id, slot: h.slotPref })));
  return head.map(h => ({ ...h, slot: slots.get(h.id) }));
}

export async function render(ctx) {
  const mk = ctx.month;
  const cmp = await store.compareMonths(mk);
  const s = cmp.current;
  const series = await store.monthlySeries(mk, 6);

  ctx.setTitle('Tổng quan', `${monthLabel(mk, true)} · ${s.count} giao dịch`);
  ctx.setActions(`
    <button class="icon-btn" data-act="paste" aria-label="Dán nội dung chuyển khoản từ bộ nhớ tạm">
      <svg viewBox="0 0 24 24"><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2V3h8zm-6 2v2h4V6zM7 11h10v2H7zm0 4h7v2H7z"/></svg></button>
    <button class="icon-btn" data-act="add" aria-label="Thêm giao dịch">
      <svg viewBox="0 0 24 24"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/></svg></button>`);

  /* ---------- 1. Số chủ đạo ---------- */
  const hero = `
    <div class="card">
      ${ctx.monthStepper()}
      <div class="hero" style="margin-top:14px">
        <div class="hero-label">Tổng chi ${esc(monthLabel(mk, true).toLowerCase())}</div>
        <div class="hero-value">${esc(fmtVND(s.totalExpense))}</div>
        <div style="margin-top:4px">
          ${deltaHTML(cmp.pct)}
          <span class="tiny muted"> so với ${esc(monthLabel(cmp.previous.monthKey, true).toLowerCase())}
          (${esc(fmtShort(cmp.previous.totalExpense))})</span>
        </div>
      </div>
    </div>`;

  /* ---------- 1b. Ghi biên lai: hai nút lớn, bấm một lần là xong ---------- */
  const quick = `
    <div class="quick">
      <button type="button" class="primary" data-act="paste">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2V3h8zm-6 2v2h4V6zM7 11h10v2H7zm0 4h7v2H7z"/></svg>
        Dán biên lai vừa chép
      </button>
      <button type="button" data-act="photo">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4l-1.5 2H4a2 2 0 00-2 2v10a2 2 0 002 2h16a2 2 0 002-2V8a2 2 0 00-2-2h-3.5L15 4zm3 5a5 5 0 110 10 5 5 0 010-10zm0 2a3 3 0 100 6 3 3 0 000-6z"/></svg>
        Đọc ảnh chụp màn hình
      </button>
    </div>`;

  /* ---------- 2. Ô số liệu ---------- */
  const today = new Date();
  const isCurrent = mk === monthKey(today);
  const tiles = `
    <div class="tilegrid">
      <div class="tile"><div class="tile-label">Tiền vào</div>
        <div class="tile-value" style="color:var(--good)">${esc(fmtShort(s.totalIncome))}</div></div>
      <div class="tile"><div class="tile-label">Còn lại (thu − chi)</div>
        <div class="tile-value" style="color:${s.net < 0 ? 'var(--bad)' : 'var(--text-1)'}">${esc(fmtShort(s.net))}</div></div>
      <div class="tile"><div class="tile-label">Trung bình mỗi ngày</div>
        <div class="tile-value">${esc(fmtShort(s.avgPerDay))}</div></div>
      <div class="tile"><div class="tile-label">${isCurrent ? 'Dự kiến cả tháng' : 'Khoản lớn nhất'}</div>
        <div class="tile-value">${esc(fmtShort(isCurrent ? s.projected : (s.biggest?.amount || 0)))}</div></div>
    </div>`;

  /* ---------- 2b. Nhắc thêm vào Màn hình chính ---------- */
  const hideInstall = localStorage.getItem('hideInstallTip') === '1';
  const installTip = (!isStandalone() && !hideInstall) ? `
    <div class="card" style="border-color:var(--accent)">
      <div class="card-title">Thêm app vào Màn hình chính</div>
      <p class="tiny muted" style="margin:6px 0 10px;line-height:1.6">
        Bấm nút <b>Chia sẻ</b> của Safari → <b>Thêm vào Màn hình chính</b>. App sẽ chạy toàn màn hình,
        dùng được khi không có mạng và dữ liệu không bị Safari tự dọn sau 7 ngày.
        <br><b>Lưu ý:</b> iOS giữ dữ liệu của app Màn hình chính tách riêng với Safari — hãy chọn một nơi
        để dùng cố định, hoặc chuyển dữ liệu qua mục Sao lưu trong Cài đặt.
      </p>
      <button class="btn ghost sm" data-act="hidetip">Đã hiểu, ẩn đi</button>
    </div>` : '';

  /* ---------- 2c. Nhắc sao lưu ---------- */
  const lastBk = Number(localStorage.getItem('lastBackupAt') || 0);
  const daysSince = lastBk ? Math.floor((Date.now() - lastBk) / 864e5) : null;
  const needBackup = lastBk === 0 ? s.count >= 15 : daysSince >= 30;
  const backupTip = needBackup ? `
    <div class="card">
      <div class="row-between">
        <div style="min-width:0">
          <div class="card-title">${lastBk ? `Đã ${daysSince} ngày chưa sao lưu` : 'Chưa sao lưu lần nào'}</div>
          <div class="tiny muted" style="margin-top:2px">Xuất một tệp và cất vào Files cho chắc.</div>
        </div>
        <button class="btn sm ghost" data-act="backup" style="flex:none">Sao lưu</button>
      </div>
    </div>` : '';

  /* ---------- 3. Nhắc phân loại ---------- */
  const todo = s.uncategorized > 0 ? `
    <div class="card" style="border-color:var(--warning)">
      <div class="row-between">
        <div>
          <div class="card-title">${s.uncategorized} giao dịch chưa phân loại</div>
          <div class="tiny muted" style="margin-top:2px">Phân loại để báo cáo chính xác hơn.</div>
        </div>
        <button class="btn sm" data-act="classify" style="flex:none">Phân loại</button>
      </div>
    </div>` : '';

  /* ---------- 3b. Ngân sách tháng (chỉ hiện khi có đặt hạn mức) ---------- */
  const budgeted = store.catsOf('expense').filter(c => c.budget > 0).map(c => {
    const spent = s.byCat.find(r => r.categoryId === c.id)?.total || 0;
    return { cat: c, spent, pct: Math.min(200, spent / c.budget * 100) };
  }).sort((a, b) => b.pct - a.pct);

  const budgetCard = budgeted.length ? `
    <section class="card">
      <div class="card-head"><h2 class="card-title">Ngân sách tháng</h2></div>
      <p class="card-sub">${budgeted.filter(b => b.spent > b.cat.budget).length} hạng mục đã vượt hạn mức</p>
      <div class="rank">
        ${budgeted.map(b => {
          const over = b.spent > b.cat.budget;
          const near = !over && b.pct >= 80;
          const color = over ? 'var(--bad)' : near ? 'var(--warning)' : 'var(--seq-450)';
          return `<div class="rank-row">
            <div class="n"><span class="e" aria-hidden="true">${esc(b.cat.icon)}</span><span>${esc(b.cat.name)}</span></div>
            <div class="v" style="color:${over ? 'var(--bad)' : 'var(--text-1)'}">${esc(fmtShort(b.spent))}</div>
            <div class="track" style="background:color-mix(in srgb, var(--seq-450) 16%, var(--surface-sunk))">
              <i class="fill" style="width:${Math.min(100, b.pct).toFixed(1)}%;background:${color}"></i></div>
            <div class="sub">${over ? '⚠︎ vượt ' + esc(fmtShort(b.spent - b.cat.budget)) : 'còn ' + esc(fmtShort(b.cat.budget - b.spent))}
              / hạn mức ${esc(fmtShort(b.cat.budget))} · ${b.pct.toFixed(0)}%</div>
          </div>`;
        }).join('')}
      </div>
    </section>` : '';

  /* ---------- 4. Cơ cấu chi theo hạng mục ---------- */
  const dd = donutData(s.byCat);
  const donutCard = `
    <section class="card">
      <div class="card-head"><h2 class="card-title">Chi theo hạng mục</h2></div>
      <p class="card-sub">${esc(monthLabel(mk, true))} · ${dd.length} nhóm</p>
      ${vizBlock({
        chart: donutChart({ items: dd, total: s.totalExpense }) + donutLegend(dd, s.totalExpense),
        table: dataTable(['Hạng mục', 'Số tiền', 'Tỉ trọng', 'GD'],
          dd.map(d => [d.label, fmtVND(d.value),
            (d.value / (s.totalExpense || 1) * 100).toFixed(1).replace('.', ',') + '%', String(d.count ?? '')])),
      })}
    </section>`;

  /* ---------- 5. So sánh 6 tháng ---------- */
  const avg6 = series.reduce((a, b) => a + b.expense, 0) / (series.filter(x => x.expense > 0).length || 1);
  const colItems = series.map(m => ({
    key: m.monthKey, label: monthLabel(m.monthKey), short: 'T' + Number(m.monthKey.slice(5)),
    fullLabel: monthLabel(m.monthKey, true),
    value: m.expense, extra: `${m.count} giao dịch · thu ${fmtShort(m.income)}`,
  }));
  const monthsCard = `
    <section class="card">
      <div class="card-head"><h2 class="card-title">So sánh 6 tháng gần nhất</h2></div>
      <p class="card-sub">Tổng chi mỗi tháng. Đường đứt nét là mức trung bình.</p>
      ${vizBlock({
        chart: columnChart({ items: colItems, selectedKey: mk, refLine: { value: avg6, name: 'TB' } }),
        table: dataTable(['Tháng', 'Chi', 'Thu', 'Giao dịch'],
          series.map(m => [monthLabel(m.monthKey, true), fmtVND(m.expense), fmtVND(m.income), String(m.count)])),
      })}
    </section>`;

  /* ---------- 6. Chi theo ngày trong tháng ---------- */
  const dayItems = s.byDay.map(d => ({
    key: d.dayKey, label: String(d.day), day: d.day,
    fullLabel: dayLabel(d.dayKey), value: d.total,
    extra: d.count ? `${d.count} giao dịch` : 'không chi tiêu',
  }));
  const daysCard = `
    <section class="card">
      <div class="card-head"><h2 class="card-title">Chi theo từng ngày</h2></div>
      <p class="card-sub">${daysInMonth(mk)} ngày · chạm vào cột để xem chi tiết</p>
      ${vizBlock({
        chart: columnChart({ items: dayItems, height: 110, compact: true }),
        table: dataTable(['Ngày', 'Chi', 'Giao dịch'],
          s.byDay.filter(d => d.total > 0).map(d => [`${d.day}/${mk.slice(5)}`, fmtVND(d.total), String(d.count)])),
      })}
    </section>`;

  /* ---------- 7. Top hạng mục ---------- */
  const top = s.byCat.slice(0, 5).map(r => ({
    label: r.categoryId ? store.catName(r.categoryId) : 'Chưa phân loại',
    icon: r.categoryId ? store.catIcon(r.categoryId) : '❓',
    value: r.total, count: r.count,
  }));
  const topCard = s.byCat.length ? `
    <section class="card">
      <div class="card-head"><h2 class="card-title">Chi nhiều nhất</h2></div>
      <p class="card-sub">5 hạng mục dẫn đầu trong ${esc(monthLabel(mk, true).toLowerCase())}</p>
      ${rankBars({ items: top, total: s.totalExpense })}
    </section>` : '';

  /* ---------- 8. Giao dịch gần đây ---------- */
  const recent = (await store.txOfMonth(mk)).slice(0, 6);
  const recentCard = recent.length ? `
    <section class="card card-pad0">
      <div class="row-between" style="padding:14px 16px 10px">
        <h2 class="card-title">Giao dịch gần đây</h2>
        <button class="icon-btn" data-act="all" style="width:auto;padding:0 6px">Tất cả</button>
      </div>
      <div class="list">${recent.map(rowHTML).join('')}</div>
    </section>` : `
    <div class="card"><div class="empty"><b>Chưa có giao dịch nào</b>
      Bấm nút <b>Quét</b> ở thanh dưới để chụp màn hình biên lai chuyển khoản,
      hoặc dấu <b>+</b> để nhập tay.</div></div>`;

  ctx.setHTML(hero + quick + tiles + installTip + backupTip + todo + budgetCard + donutCard + monthsCard + daysCard + topCard + recentCard);

  /* ---------- sự kiện ---------- */
  ctx.on('[data-act="add"]', async () => { if (await txSheet()) ctx.refresh(); });
  ctx.on('[data-act="all"]', () => ctx.go('tx'));
  ctx.on('[data-act="paste"]', () => pasteFlow(ctx));
  ctx.on('[data-act="photo"]', () => photoFlow(ctx));
  ctx.on('[data-act="backup"]', async () => {
    const { download } = await import('../util.js');
    const data = await store.exportAll();
    download(`so-chi-tieu-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 1));
    localStorage.setItem('lastBackupAt', String(Date.now()));
    toast('Đã tạo tệp sao lưu — chọn "Lưu vào Tệp" để giữ lại');
    ctx.refresh({ keepScroll: true });
  });
  ctx.on('[data-act="hidetip"]', () => { localStorage.setItem('hideInstallTip', '1'); ctx.refresh({ keepScroll: true }); });
  ctx.on('[data-act="classify"]', async () => {
    const list = (await store.txOfMonth(mk)).filter(t => t.type === 'expense' && !t.categoryId);
    if (!list.length) return;
    const parsed = list.map(t => ({
      amount: t.amount, direction: t.type, ts: t.ts, content: t.note, counterparty: t.counterparty,
      note: t.note, bank: t.bank, account: t.account, fee: t.fee, balance: null,
      confidence: 1, warnings: [], raw: t.raw, altAmounts: [], searchText: t.raw || t.note,
      hash: '', _existingId: t.id,
    }));
    let done = 0;
    for (let i = 0; i < parsed.length; i++) {
      const { reviewSheet } = await import('../ui.js');
      const draft = await reviewSheet(parsed[i], { index: i + 1, count: parsed.length, guessed: store.guess(parsed[i]) });
      if (!draft) continue;
      const t = list[i];
      await store.updateTx({ ...t, amount: draft.amount, type: draft.direction, categoryId: draft.categoryId, note: draft.note, ts: draft.ts });
      if (draft.learn && draft.note) await store.learnRule(draft.note, draft.categoryId);
      done++;
    }
    if (done) toast(`Đã phân loại ${done} giao dịch`);
    ctx.refresh();
  });
  ctx.onRow();
  void reviewQueue;
}

export function rowHTML(t) {
  const inc = t.type === 'income';
  const sub = [store.catName(t.categoryId), t.bank, t.source === 'ocr' || t.source === 'shortcut' ? 'đã quét' : '']
    .filter(Boolean).join(' · ');
  /* Bọc thêm một lớp để vuốt trái lộ nút Sửa / Xoá (js/swipe.js).
     Hai nút nằm DƯỚI dòng chứ không phải bên cạnh, nên khi không vuốt thì
     chúng vô hình hoàn toàn và không chiếm chỗ. */
  return `
    <div class="swipe" data-swipe>
      <div class="swipe-acts" aria-hidden="true">
        <button class="swipe-act sua" type="button" data-sua="${esc(t.id)}" tabindex="-1">Sửa</button>
        <button class="swipe-act xoa" type="button" data-xoa="${esc(t.id)}" tabindex="-1">Xoá</button>
      </div>
      <button class="list-row" data-tx="${esc(t.id)}" type="button">
        <span class="ic" aria-hidden="true">${esc(store.catIcon(t.categoryId))}</span>
        <span style="min-width:0">
          <span class="t1" style="display:block">${esc(t.note || store.catName(t.categoryId))}</span>
          <span class="t2" style="display:block">${esc(sub)}</span>
        </span>
        <span class="amt ${inc ? 'inc' : ''}">${inc ? '+' : '−'}${esc(fmtNum(t.amount))}</span>
      </button>
    </div>`;
}

void addMonths;
