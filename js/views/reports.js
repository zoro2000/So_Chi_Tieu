/* ============================================================
   views/reports.js — Báo cáo & so sánh
   · So sánh tổng chi giữa các tháng
   · Hạng mục nào chi nhiều nhất
   · Chi tiêu cho từng hạng mục qua từng tháng
   · Tổng hợp theo năm
   ============================================================ */

import * as store from '../store.js';
import { columnChart, lineChart, dataTable, vizBlock, rankBars } from '../charts.js';
import { fmtVND, fmtShort, fmtPct, monthLabel, monthRange, addMonths, esc, MONTHS_VI,
         dayLabel, daysInMonth, monthKey, dayKey } from '../util.js';
import { deltaHTML } from './overview.js';

let tab = 'month';          // month | year | category
let catPick = null;
let yearPick = null;

export async function render(ctx) {
  const mk = ctx.month;
  ctx.setTitle('Báo cáo', 'So sánh chi tiêu theo tháng, năm và hạng mục');
  ctx.setActions('');

  const seg = `
    <div class="seg" role="group" aria-label="Loại báo cáo" style="margin:12px 0 4px">
      <button type="button" data-tab="month"    aria-pressed="${tab === 'month'}">So sánh tháng</button>
      <button type="button" data-tab="category" aria-pressed="${tab === 'category'}">Theo hạng mục</button>
      <button type="button" data-tab="year"     aria-pressed="${tab === 'year'}">Theo năm</button>
    </div>`;

  let html = seg;
  if (tab === 'month') html += await monthReport(ctx, mk);
  else if (tab === 'category') html += await categoryReport(ctx, mk);
  else html += await yearReport(ctx);

  ctx.setHTML(html);

  ctx.root.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; ctx.refresh(); });
  ctx.root.querySelector('[data-catpick]')?.addEventListener('change', e => { catPick = e.target.value; ctx.refresh({ keepScroll: true }); });
  ctx.root.querySelector('[data-yearpick]')?.addEventListener('change', e => { yearPick = e.target.value; ctx.refresh({ keepScroll: true }); });
  ctx.root.querySelectorAll('[data-gocat]').forEach(b => b.onclick = () => {
    catPick = b.dataset.gocat; tab = 'category'; ctx.refresh();
  });
  ctx.onRow();
}

/* ============================================================
   1) SO SÁNH THÁNG
   ============================================================ */
async function monthReport(ctx, mk) {
  const cmp = await store.compareMonths(mk);
  const cur = cmp.current, prev = cmp.previous;
  const series = await store.monthlySeries(mk, 12);
  const active = series.filter(m => m.expense > 0);
  const avg = active.length ? active.reduce((a, b) => a + b.expense, 0) / active.length : 0;

  const colItems = series.map(m => ({
    key: m.monthKey, label: monthLabel(m.monthKey), short: 'T' + Number(m.monthKey.slice(5)),
    fullLabel: monthLabel(m.monthKey, true),
    value: m.expense, extra: `${m.count} giao dịch`,
  }));

  const rows = cmp.rows.filter(r => r.current > 0 || r.previous > 0);
  const upMost = rows.filter(r => r.delta > 0)[0];
  const downMost = rows.slice().filter(r => r.delta < 0).sort((a, b) => a.delta - b.delta)[0];
  const nameOf = id => id ? store.catName(id) : 'Chưa phân loại';
  const iconOf = id => id ? store.catIcon(id) : '❓';

  const topCats = cur.byCat.map(r => ({
    label: nameOf(r.categoryId), icon: iconOf(r.categoryId),
    value: r.total, count: r.count,
  }));

  /* ---- Chi theo từng ngày của tháng đang chọn ----
     Trung bình chia cho số ngày ĐÃ TRÔI QUA, không chia cho cả tháng:
     tháng đang diễn dở mà chia cho 31 thì mức trung bình bị kéo thấp giả tạo. */
  const nDays   = daysInMonth(mk);
  const today   = new Date();
  const isCur   = mk === monthKey(today);
  const todayDk = dayKey(today);
  const elapsed = isCur ? Math.min(today.getDate(), nDays) : nDays;
  const avgDay  = elapsed ? cur.totalExpense / elapsed : 0;

  const spentDays = cur.byDay.filter(d => d.total > 0);
  const peakDay   = spentDays.slice().sort((a, b) => b.total - a.total)[0] || null;
  const overAvg   = avgDay > 0 ? spentDays.filter(d => d.total > avgDay).length : 0;

  const dayItems = cur.byDay.map(d => ({
    key: d.dayKey, label: String(d.day), short: String(d.day), day: d.day,
    fullLabel: dayLabel(d.dayKey),
    value: d.total,
    // Ngày chưa tới khác hẳn ngày không tiêu đồng nào — cột rỗng như nhau
    // nên phải nói rõ trong chú thích, nếu không người đọc hiểu sai.
    extra: d.count ? `${d.count} giao dịch`
         : (isCur && d.dayKey > todayDk ? 'chưa tới ngày này' : 'không chi tiêu'),
  }));

  return `
    <section class="card">
      ${ctx.monthStepper()}
      <div class="hero" style="margin-top:14px">
        <div class="hero-label">Chênh lệch so với tháng trước</div>
        <div class="hero-value">${cmp.delta >= 0 ? '+' : '−'}${esc(fmtVND(Math.abs(cmp.delta)))}</div>
        <div style="margin-top:4px">${deltaHTML(cmp.pct)}
          <span class="tiny muted"> · ${esc(monthLabel(mk))} ${esc(fmtShort(cur.totalExpense))}
          vs ${esc(monthLabel(prev.monthKey))} ${esc(fmtShort(prev.totalExpense))}</span></div>
      </div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">Tổng chi 12 tháng gần nhất</h2></div>
      <p class="card-sub">Cột đậm là tháng đang xem. Đường đứt nét là mức trung bình các tháng có dữ liệu.</p>
      ${vizBlock({
        chart: columnChart({ items: colItems, selectedKey: mk, refLine: { value: avg, name: 'TB' }, height: 160 }),
        table: dataTable(['Tháng', 'Chi', 'Thu', 'Chênh lệch so tháng trước'],
          series.map((m, i) => [
            monthLabel(m.monthKey, true), fmtVND(m.expense), fmtVND(m.income),
            i === 0 ? '—' : fmtShort(m.expense - series[i - 1].expense),
          ])),
      })}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">Chi theo từng ngày</h2></div>
      <p class="card-sub">${esc(monthLabel(mk, true))} · ${nDays} ngày${
        peakDay ? ` · cao nhất: ${esc(dayLabel(peakDay.dayKey).toLowerCase())} (${esc(fmtShort(peakDay.total))})` : ''
      }. Đường đứt nét là mức trung bình mỗi ngày${isCur ? ' tính tới hôm nay' : ''}.</p>
      ${spentDays.length ? vizBlock({
        chart: columnChart({
          items: dayItems, height: 130, compact: true,
          refLine: avgDay > 0 ? { value: avgDay, name: 'TB/ngày' } : null,
        }),
        table: dataTable(['Ngày', 'Chi', 'Giao dịch', 'So với TB'],
          spentDays.map(d => [
            dayLabel(d.dayKey), fmtVND(d.total), String(d.count),
            avgDay > 0 ? (d.total >= avgDay ? '+' : '−') + fmtShort(Math.abs(d.total - avgDay)) : '—',
          ])),
      }) : '<div class="empty">Tháng này chưa có khoản chi nào</div>'}
      ${spentDays.length ? `<p class="tiny muted" style="margin:10px 0 0;line-height:1.6">
        Có chi tiêu ${spentDays.length}/${elapsed} ngày${isCur ? ' đã qua' : ''}${
          overAvg ? ` · ${overAvg} ngày vượt mức trung bình` : ''}. Chạm vào cột để xem chi tiết.</p>` : ''}
    </section>

    ${(upMost || downMost) ? `
    <div class="tilegrid">
      ${upMost ? `<div class="tile"><div class="tile-label">Tăng mạnh nhất</div>
        <div class="tile-value" style="font-size:16px">${esc(iconOf(upMost.categoryId))} ${esc(nameOf(upMost.categoryId))}</div>
        <div class="tiny" style="color:var(--bad);margin-top:3px">+${esc(fmtShort(upMost.delta))}</div></div>` : ''}
      ${downMost ? `<div class="tile"><div class="tile-label">Giảm mạnh nhất</div>
        <div class="tile-value" style="font-size:16px">${esc(iconOf(downMost.categoryId))} ${esc(nameOf(downMost.categoryId))}</div>
        <div class="tiny" style="color:var(--good);margin-top:3px">−${esc(fmtShort(Math.abs(downMost.delta)))}</div></div>` : ''}
    </div>` : ''}

    <section class="card">
      <div class="card-head"><h2 class="card-title">Hạng mục chi nhiều nhất</h2></div>
      <p class="card-sub">${esc(monthLabel(mk, true))} · xếp theo số tiền</p>
      ${topCats.length ? rankBars({ items: topCats, total: cur.totalExpense })
                       : '<div class="empty">Tháng này chưa có khoản chi nào</div>'}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">Từng hạng mục: tháng này vs tháng trước</h2></div>
      <p class="card-sub">Sắp xếp theo mức biến động lớn nhất. Chạm tên hạng mục để xem diễn biến 12 tháng.</p>
      ${rows.length ? `<table class="dtable">
        <thead><tr><th>Hạng mục</th><th>${esc(monthLabel(mk))}</th><th>${esc(monthLabel(prev.monthKey))}</th><th>Chênh</th></tr></thead>
        <tbody>${rows.map(r => `
          <tr>
            <td><button type="button" data-gocat="${esc(r.categoryId || '')}"
                 style="color:var(--accent);font-weight:550;font-size:13px;text-align:left">
                 ${esc(iconOf(r.categoryId))} ${esc(nameOf(r.categoryId))}</button></td>
            <td>${esc(fmtShort(r.current))}</td>
            <td>${esc(fmtShort(r.previous))}</td>
            <td style="color:${r.delta > 0 ? 'var(--bad)' : r.delta < 0 ? 'var(--good)' : 'var(--text-2)'}">
              ${r.delta === 0 ? '—' : (r.delta > 0 ? '+' : '−') + fmtShort(Math.abs(r.delta))}
              ${isFinite(r.pct) && r.previous > 0 ? `<br><span class="tiny muted">${esc(fmtPct(r.pct))}</span>` : ''}
            </td>
          </tr>`).join('')}</tbody></table>`
        : '<div class="empty">Chưa đủ dữ liệu để so sánh</div>'}
    </section>`;
}

/* ============================================================
   2) THEO HẠNG MỤC — diễn biến qua từng tháng
   ============================================================ */
async function categoryReport(ctx, mk) {
  const cats = store.catsOf('expense');
  if (!catPick || !cats.some(c => c.id === catPick)) {
    const cur = await store.monthSummary(mk);
    catPick = cur.byCat.find(r => r.categoryId)?.categoryId || cats[0]?.id || null;
  }
  if (!catPick) return '<div class="card"><div class="empty">Chưa có hạng mục nào</div></div>';

  const cat = store.catById(catPick);
  const n = 12;
  const ser = await store.categorySeries(catPick, mk, n);
  const total = ser.reduce((a, b) => a + b.total, 0);
  const activeM = ser.filter(m => m.total > 0);
  const avg = activeM.length ? total / activeM.length : 0;
  const maxM = ser.slice().sort((a, b) => b.total - a.total)[0];
  const last = ser[ser.length - 1], prev = ser[ser.length - 2];
  const pct = prev && prev.total > 0 ? ((last.total - prev.total) / prev.total) * 100 : (last.total > 0 ? Infinity : 0);

  const points = ser.map(m => ({
    label: 'T' + Number(m.monthKey.slice(5)), fullLabel: monthLabel(m.monthKey, true), value: m.total,
  }));

  return `
    <section class="card">
      <div class="field" style="margin-bottom:0">
        <label for="rp-cat">Chọn hạng mục</label>
        <select id="rp-cat" class="input" data-catpick>
          ${cats.map(c => `<option value="${esc(c.id)}"${c.id === catPick ? ' selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('')}
        </select>
      </div>
    </section>

    <section class="card">
      ${ctx.monthStepper()}
      <div class="hero" style="margin-top:14px">
        <div class="hero-label">${esc(cat.icon)} ${esc(cat.name)} — ${esc(monthLabel(mk, true).toLowerCase())}</div>
        <div class="hero-value">${esc(fmtVND(last.total))}</div>
        <div style="margin-top:4px">${deltaHTML(pct)}
          <span class="tiny muted"> so với tháng trước (${esc(fmtShort(prev?.total || 0))})</span></div>
      </div>
    </section>

    <div class="tilegrid">
      <div class="tile"><div class="tile-label">Tổng ${n} tháng</div>
        <div class="tile-value">${esc(fmtShort(total))}</div></div>
      <div class="tile"><div class="tile-label">TB mỗi tháng có chi</div>
        <div class="tile-value">${esc(fmtShort(avg))}</div></div>
      <div class="tile"><div class="tile-label">Tháng cao nhất</div>
        <div class="tile-value" style="font-size:17px">${esc(maxM?.total ? monthLabel(maxM.monthKey, true) : '—')}</div>
        <div class="tiny muted" style="margin-top:3px">${esc(fmtShort(maxM?.total || 0))}</div></div>
      <div class="tile"><div class="tile-label">Số tháng có chi</div>
        <div class="tile-value">${activeM.length}/${n}</div></div>
    </div>

    <section class="card">
      <div class="card-head"><h2 class="card-title">Diễn biến ${esc(n)} tháng</h2></div>
      <p class="card-sub">${esc(cat.icon)} ${esc(cat.name)} · đường đứt nét là mức trung bình</p>
      ${vizBlock({
        chart: lineChart({ points, name: cat.name, refLine: avg > 0 ? { value: avg, name: 'TB' } : null, height: 150 }),
        table: dataTable(['Tháng', 'Số tiền', 'Giao dịch', 'So tháng trước'],
          ser.map((m, i) => [
            monthLabel(m.monthKey, true), fmtVND(m.total), String(m.count),
            i === 0 ? '—' : fmtShort(m.total - ser[i - 1].total),
          ])),
      })}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">Xếp hạng tháng</h2></div>
      <p class="card-sub">Tháng nào chi nhiều nhất cho hạng mục này</p>
      ${rankBars({
        items: ser.filter(m => m.total > 0).sort((a, b) => b.total - a.total)
          .map(m => ({ label: monthLabel(m.monthKey, true), value: m.total, count: m.count })),
        total, showShare: true,
      })}
    </section>`;
}

/* ============================================================
   3) THEO NĂM
   ============================================================ */
async function yearReport(ctx) {
  const years = await store.yearsWithData();
  const thisYear = String(new Date().getFullYear());
  const list = years.length ? years : [thisYear];
  if (!yearPick || !list.includes(yearPick)) yearPick = list.includes(thisYear) ? thisYear : list[0];

  const y = await store.yearSummary(yearPick);
  const colItems = y.months.map((m, i) => ({
    key: m.monthKey, label: MONTHS_VI[i].replace('Th ', 'T'), short: 'T' + (i + 1),
    fullLabel: monthLabel(m.monthKey, true),
    value: m.expense, extra: `${m.count} giao dịch · thu ${fmtShort(m.income)}`,
  }));
  const best = y.months.slice().sort((a, b) => b.expense - a.expense)[0];
  const lean = y.months.filter(m => m.expense > 0).sort((a, b) => a.expense - b.expense)[0];

  const ranked = y.byCat.map(r => ({
    label: r.categoryId ? store.catName(r.categoryId) : 'Chưa phân loại',
    icon: r.categoryId ? store.catIcon(r.categoryId) : '❓',
    value: r.total, count: r.count, sub: `${r.months} tháng`,
  }));

  return `
    <section class="card">
      <div class="field" style="margin-bottom:0">
        <label for="rp-year">Chọn năm</label>
        <select id="rp-year" class="input" data-yearpick>
          ${list.map(v => `<option value="${esc(v)}"${v === yearPick ? ' selected' : ''}>Năm ${esc(v)}</option>`).join('')}
        </select>
      </div>
    </section>

    <section class="card">
      <div class="hero">
        <div class="hero-label">Tổng chi năm ${esc(yearPick)}</div>
        <div class="hero-value">${esc(fmtVND(y.totalExpense))}</div>
        <div class="tiny muted" style="margin-top:4px">
          Thu ${esc(fmtShort(y.totalIncome))} · còn lại
          <b style="color:${y.totalIncome - y.totalExpense < 0 ? 'var(--bad)' : 'var(--good)'}">
            ${esc(fmtShort(y.totalIncome - y.totalExpense))}</b> · ${y.count} giao dịch
        </div>
      </div>
    </section>

    <div class="tilegrid">
      <div class="tile"><div class="tile-label">TB mỗi tháng</div>
        <div class="tile-value">${esc(fmtShort(y.avgPerMonth))}</div></div>
      <div class="tile"><div class="tile-label">Số tháng có ghi</div>
        <div class="tile-value">${y.activeMonths}/12</div></div>
      <div class="tile"><div class="tile-label">Tháng chi nhiều nhất</div>
        <div class="tile-value" style="font-size:17px">${best?.expense ? esc(monthLabel(best.monthKey, true)) : '—'}</div>
        <div class="tiny muted" style="margin-top:3px">${esc(fmtShort(best?.expense || 0))}</div></div>
      <div class="tile"><div class="tile-label">Tháng tiết kiệm nhất</div>
        <div class="tile-value" style="font-size:17px">${lean ? esc(monthLabel(lean.monthKey, true)) : '—'}</div>
        <div class="tiny muted" style="margin-top:3px">${esc(fmtShort(lean?.expense || 0))}</div></div>
    </div>

    <section class="card">
      <div class="card-head"><h2 class="card-title">12 tháng năm ${esc(yearPick)}</h2></div>
      <p class="card-sub">Tổng chi mỗi tháng · đường đứt nét là trung bình năm</p>
      ${vizBlock({
        chart: columnChart({ items: colItems, refLine: { value: y.avgPerMonth, name: 'TB' }, height: 160 }),
        table: dataTable(['Tháng', 'Chi', 'Thu', 'Giao dịch'],
          y.months.map(m => [monthLabel(m.monthKey, true), fmtVND(m.expense), fmtVND(m.income), String(m.count)])),
      })}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">Hạng mục chi nhiều nhất cả năm</h2></div>
      <p class="card-sub">${ranked.length} hạng mục có phát sinh</p>
      ${ranked.length ? rankBars({ items: ranked, total: y.totalExpense })
                      : '<div class="empty">Năm này chưa có dữ liệu</div>'}
    </section>`;
}

export function focusCategory(id) { tab = 'category'; catPick = id; }
void monthRange; void addMonths;
