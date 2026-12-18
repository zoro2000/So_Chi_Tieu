/* ============================================================
   charts.js — biểu đồ SVG tự viết (không dùng thư viện ngoài)

   Tuân thủ quy tắc thiết kế dữ liệu:
   · cột ≤ 24px, bo 4px ở đầu dữ liệu, vuông ở đường nền
   · khe hở 2px màu nền giữa các mảnh/cột liền nhau
   · lưới & trục: nét mảnh 1px liền, màu lùi về sau
   · đường tham chiếu: 1.5px nét đứt, màu chữ phụ, có tên + số
   · nhãn trực tiếp chọn lọc (không ghi số lên mọi điểm)
   · mỗi biểu đồ đều có bảng số liệu đi kèm
   ============================================================ */

import { fmtShort, fmtVND, esc } from './util.js';

const SURFACE = 'var(--surface-1)';
export const SLOT = i => `var(--series-${((i - 1) % 8) + 1})`;

/* ---------- thang đo ----------
   Chọn bước chia "tròn số" (1/2/2.5/5 × 10^k) và số vạch 3–5 sao cho
   đỉnh trục sát dữ liệu nhất -> nhãn trục luôn là số đẹp. */
export function scaleFor(maxValue) {
  const v = Number(maxValue) || 0;
  if (v <= 0) return { max: 1, ticks: [0, 0.5, 1] };
  let best = null;
  for (const n of [5, 4, 3]) {
    const base = Math.pow(10, Math.floor(Math.log10(v / n)));
    for (const m of [1, 2, 2.5, 5, 10]) {
      const step = m * base;
      const max = step * n;
      if (max >= v && (!best || max < best.max)) best = { max, step, n };
    }
  }
  if (!best) best = { max: v, step: v / 4, n: 4 };
  return { max: best.max, ticks: Array.from({ length: best.n + 1 }, (_, i) => i * best.step) };
}
/** giữ tên cũ cho tương thích */
export const niceMax = v => scaleFor(v).max;

/** Chú thích đường tham chiếu, đặt ở dải trống phía trên khung vẽ
    để không bao giờ chồng lên nhãn giá trị của cột/điểm. */
function refKey(x, y, name, value, format) {
  return `<line x1="${x}" x2="${x + 15}" y1="${y}" y2="${y}" class="refline"/>`
       + `<text x="${x + 20}" y="${y}" dominant-baseline="middle">${esc(name)} ${esc(format(value))}</text>`;
}

/* ---------- tooltip dùng chung ---------- */
let tipEl = null;
function tip() { return tipEl ||= document.getElementById('viz-tip'); }

export function bindTips(root) {
  if (!root || root.__tipsBound) return;
  root.__tipsBound = true;

  const show = (target) => {
    const t = tip(); if (!t) return;
    const label = target.getAttribute('data-label') || '';
    const val   = target.getAttribute('data-value') || '';
    const extra = target.getAttribute('data-extra') || '';
    const color = target.getAttribute('data-color') || '';
    t.innerHTML =
      (color ? `<span class="k" style="background:${esc(color)}"></span>` : '') +
      `<span>${esc(label)}</span><br><b>${esc(val)}</b>` +
      (extra ? `<br><span style="color:var(--text-2)">${esc(extra)}</span>` : '');
    t.hidden = false;
    const r = target.getBoundingClientRect();
    const tr = t.getBoundingClientRect();
    let x = r.left + r.width / 2 - tr.width / 2;
    x = Math.max(8, Math.min(window.innerWidth - tr.width - 8, x));
    let y = r.top - tr.height - 8;
    if (y < 8) y = r.bottom + 8;
    t.style.left = x + 'px';
    t.style.top = y + 'px';
  };
  const hide = () => { const t = tip(); if (t) t.hidden = true; };

  const pick = e => e.target.closest('[data-label]');
  root.addEventListener('pointerover', e => { const el = pick(e); el ? show(el) : hide(); });
  root.addEventListener('pointerdown', e => { const el = pick(e); if (el) show(el); });
  root.addEventListener('pointerleave', hide);
  root.addEventListener('pointerup', () => setTimeout(hide, 1800));
  window.addEventListener('scroll', hide, { passive: true });
}

/* ============================================================
   1) BIỂU ĐỒ CỘT — so sánh tổng chi giữa các tháng / các ngày
   ============================================================ */
export function columnChart({
  items,                 // [{ key, label, value, extra? }]
  selectedKey = null,
  height = 150,
  refLine = null,        // { value, name }
  compact = false,       // true = dạng ngày trong tháng (không ghi nhãn mọi cột)
  format = fmtShort,
} = {}) {
  const n = items.length;
  if (!n) return '<div class="empty">Chưa có dữ liệu</div>';

  const hasRef = !!(refLine && refLine.value > 0);
  const W = 360, padL = compact ? 34 : 42, padR = 8;
  const padT = hasRef ? 30 : 20, padB = compact ? 18 : 24;
  const H = height + padT + padB;
  const plotW = W - padL - padR, plotH = height;
  const sc = scaleFor(Math.max(...items.map(d => d.value), refLine?.value || 0));
  const max = sc.max;
  const band = plotW / n;
  const barW = Math.max(3, Math.min(compact ? 8 : 24, band - (compact ? 2 : 8)));
  const y = v => padT + plotH - (v / max) * plotH;
  // thưa nhãn trục x khi quá nhiều cột (tính từ cột cuối để tháng hiện tại luôn có nhãn)
  const every = compact ? 1 : Math.ceil(n / 7);
  const useShort = n > 7;

  const anySelected = items.some(d => d.key === selectedKey);
  const maxVal = Math.max(...items.map(d => d.value));

  let s = `<svg class="viz" viewBox="0 0 ${W} ${H}" role="img" preserveAspectRatio="xMidYMid meet">`;

  // lưới + nhãn trục y
  for (const t of sc.ticks) {
    const yy = y(t).toFixed(1);
    s += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/>`;
    s += `<text class="tick" x="${padL - 6}" y="${yy}" text-anchor="end" dominant-baseline="middle">${esc(format(t))}</text>`;
  }

  // chú thích đường trung bình (nằm trên khung vẽ, không đụng nhãn cột)
  if (hasRef) s += refKey(padL, 11, refLine.name, refLine.value, format);

  // cột
  items.forEach((d, i) => {
    const cx = padL + band * i + band / 2;
    const x = cx - barW / 2;
    const h = Math.max(d.value > 0 ? 2 : 0, plotH - (y(d.value) - padT));
    const dim = anySelected && d.key !== selectedKey;
    const r = Math.min(4, barW / 2);
    if (h > 0) {
      // bo 4px ở đầu dữ liệu, vuông ở chân cột
      const top = padT + plotH - h;
      const rr = Math.min(r, h);
      s += `<path d="M${x} ${padT + plotH} L${x} ${top + rr} Q${x} ${top} ${x + rr} ${top} `
         + `L${x + barW - rr} ${top} Q${x + barW} ${top} ${x + barW} ${top + rr} `
         + `L${x + barW} ${padT + plotH} Z" fill="${SLOT(1)}"${dim ? ' class="dim"' : ''}/>`;
    }
    // nhãn trục x
    const showX = compact ? (d.day ? (d.day === 1 || d.day % 5 === 0) : i % 5 === 0)
                          : (n - 1 - i) % every === 0;
    if (showX) {
      const lab = useShort ? (d.short || d.label) : d.label;
      s += `<text x="${cx}" y="${padT + plotH + (compact ? 12 : 16)}" text-anchor="middle">${esc(lab)}</text>`;
    }
    // nhãn trực tiếp: chỉ cột đang chọn và cột cao nhất
    if (!compact && d.value > 0 && (d.key === selectedKey || (!anySelected && d.value === maxVal))) {
      s += `<text class="lbl" x="${cx}" y="${padT + plotH - h - 6}" text-anchor="middle">${esc(format(d.value))}</text>`;
    }
    // vùng chạm rộng
    s += `<rect class="hit" x="${padL + band * i}" y="${padT}" width="${band}" height="${plotH}"`
       + ` data-label="${esc(d.fullLabel || d.label)}" data-value="${esc(fmtVND(d.value))}"`
       + ` data-color="${SLOT(1)}"${d.extra ? ` data-extra="${esc(d.extra)}"` : ''}/>`;
  });

  // đường tham chiếu (tên + số đã nằm ở chú thích phía trên)
  if (hasRef) {
    const yy = y(refLine.value).toFixed(1);
    s += `<line class="refline" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/>`;
  }

  // đường nền
  s += `<line class="axis" x1="${padL}" x2="${W - padR}" y1="${padT + plotH}" y2="${padT + plotH}"/>`;
  s += '</svg>';
  return s;
}

/* ============================================================
   2) BIỂU ĐỒ VÀNH KHUYÊN — cơ cấu chi tiêu theo hạng mục
   Tối đa 8 mảnh (7 hạng mục + "Khác"); khe hở 2px màu nền.
   ============================================================ */
export function donutChart({ items, total, centerLabel = 'Tổng chi', size = 200 } = {}) {
  const data = items.filter(d => d.value > 0);
  if (!data.length) return '<div class="empty">Chưa có khoản chi nào</div>';

  const T = total || data.reduce((a, b) => a + b.value, 0);
  const R = size / 2, stroke = Math.round(size * 0.155), r = R - stroke / 2 - 1;
  const C = 2 * Math.PI * r;
  const gapPx = 2;

  let s = `<svg class="viz" viewBox="0 0 ${size} ${size}" role="img" style="max-width:${size}px;margin:0 auto">`;
  s += `<g transform="rotate(-90 ${R} ${R})">`;
  // vòng nền
  s += `<circle cx="${R}" cy="${R}" r="${r}" fill="none" stroke="var(--surface-sunk)" stroke-width="${stroke}"/>`;
  let acc = 0;
  data.forEach((d) => {
    const frac = d.value / T;
    const len = Math.max(0, frac * C - gapPx);
    s += `<circle cx="${R}" cy="${R}" r="${r}" fill="none" stroke="${SLOT(d.slot)}"`
       + ` stroke-width="${stroke}" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}"`
       + ` stroke-dashoffset="${(-acc * C).toFixed(2)}"`
       + ` data-label="${esc(d.label)}" data-value="${esc(fmtVND(d.value))}"`
       + ` data-extra="${(frac * 100).toFixed(1).replace('.', ',')}% tổng chi" data-color="${SLOT(d.slot)}"/>`;
    acc += frac;
  });
  s += '</g>';
  // số ở tâm
  s += `<text x="${R}" y="${R - 7}" text-anchor="middle" style="font-size:10.5px">${esc(centerLabel)}</text>`;
  s += `<text x="${R}" y="${R + 13}" text-anchor="middle" class="lbl" style="font-size:17px">${esc(fmtShort(T))}</text>`;
  s += '</svg>';
  return s;
}

/** Chú giải đi kèm vành khuyên — tên + số tiền + tỉ trọng (định danh không chỉ dựa vào màu) */
export function donutLegend(items, total) {
  const T = total || items.reduce((a, b) => a + b.value, 0) || 1;
  return `<div class="legend">` + items.filter(d => d.value > 0).map(d => `
    <div class="legend-item">
      <span class="k" style="background:${SLOT(d.slot)}"></span>
      <span class="n">${esc(d.icon ? d.icon + ' ' : '')}${esc(d.label)}</span>
      <span class="v">${esc(fmtShort(d.value))}</span>
      <span class="p">${(d.value / T * 100).toFixed(0)}%</span>
    </div>`).join('') + `</div>`;
}

/* ============================================================
   3) BIỂU ĐỒ ĐƯỜNG — một hạng mục qua các tháng
   ============================================================ */
export function lineChart({ points, height = 140, name = '', format = fmtShort, refLine = null } = {}) {
  const n = points.length;
  if (n < 2) return '<div class="empty">Cần ít nhất 2 tháng dữ liệu</div>';

  const hasRef = !!(refLine && refLine.value > 0);
  const W = 360, padL = 42, padR = 30, padT = hasRef ? 30 : 20, padB = 24;
  const H = height + padT + padB;
  const plotW = W - padL - padR, plotH = height;
  const sc = scaleFor(Math.max(...points.map(p => p.value), refLine?.value || 0));
  const max = sc.max;
  const x = i => padL + (plotW / (n - 1)) * i;
  const y = v => padT + plotH - (v / max) * plotH;

  let s = `<svg class="viz" viewBox="0 0 ${W} ${H}" role="img" preserveAspectRatio="xMidYMid meet">`;
  for (const t of sc.ticks) {
    const yy = y(t).toFixed(1);
    s += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/>`;
    s += `<text class="tick" x="${padL - 6}" y="${yy}" text-anchor="end" dominant-baseline="middle">${esc(format(t))}</text>`;
  }
  if (hasRef) s += refKey(padL, 11, refLine.name, refLine.value, format);

  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
  // mảng tô nhạt ~10%
  s += `<path d="${d} L${x(n - 1).toFixed(1)} ${padT + plotH} L${padL} ${padT + plotH} Z" fill="${SLOT(1)}" opacity=".1"/>`;
  s += `<path d="${d}" fill="none" stroke="${SLOT(1)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;

  if (hasRef) {
    const yy = y(refLine.value).toFixed(1);
    s += `<line class="refline" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/>`;
  }

  // điểm cuối: vòng 2px màu nền + nhãn trực tiếp
  const last = points[n - 1];
  s += `<circle cx="${x(n - 1)}" cy="${y(last.value)}" r="4.5" fill="${SLOT(1)}" stroke="${SURFACE}" stroke-width="2"/>`;
  s += `<text class="lbl" x="${x(n - 1)}" y="${Math.max(12, y(last.value) - 10)}" text-anchor="end">${esc(format(last.value))}</text>`;

  points.forEach((p, i) => {
    if (i % Math.ceil(n / 6) === 0 || i === n - 1) {
      s += `<text x="${x(i)}" y="${padT + plotH + 16}" text-anchor="middle">${esc(p.label)}</text>`;
    }
    s += `<rect class="hit" x="${x(i) - plotW / (n - 1) / 2}" y="${padT}" width="${plotW / (n - 1)}" height="${plotH}"`
       + ` data-label="${esc(p.fullLabel || p.label)}" data-value="${esc(fmtVND(p.value))}"`
       + ` data-color="${SLOT(1)}"${name ? ` data-extra="${esc(name)}"` : ''}/>`;
  });

  s += `<line class="axis" x1="${padL}" x2="${W - padR}" y1="${padT + plotH}" y2="${padT + plotH}"/>`;
  s += '</svg>';
  return s;
}

/* ============================================================
   4) THANH XẾP HẠNG — hạng mục chi nhiều nhất
   Dựng bằng HTML để nhãn không bao giờ bị cắt. Một sắc độ duy nhất
   (độ lớn), không tô màu theo thứ hạng.
   ============================================================ */
export function rankBars({ items, total, showShare = true } = {}) {
  const data = items.filter(d => d.value > 0);
  if (!data.length) return '<div class="empty">Chưa có khoản chi nào</div>';
  const max = Math.max(...data.map(d => d.value));
  const T = total || data.reduce((a, b) => a + b.value, 0) || 1;

  return `<div class="rank">` + data.map(d => `
    <div class="rank-row">
      <div class="n">${d.icon ? `<span class="e" aria-hidden="true">${esc(d.icon)}</span>` : ''}<span>${esc(d.label)}</span></div>
      <div class="v">${esc(fmtShort(d.value))}</div>
      <div class="track"><i class="fill" style="width:${Math.max(2, d.value / max * 100).toFixed(1)}%"></i></div>
      ${showShare ? `<div class="sub">${(d.value / T * 100).toFixed(1).replace('.', ',')}% tổng chi${d.count != null ? ` · ${d.count} giao dịch` : ''}${d.sub ? ` · ${esc(d.sub)}` : ''}</div>` : ''}
    </div>`).join('') + `</div>`;
}

/* ============================================================
   5) BẢNG SỐ LIỆU — bản sao đọc được của mọi biểu đồ
   ============================================================ */
export function dataTable(headers, rows) {
  return `<table class="dtable"><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>`
    + `<tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

/** Khối biểu đồ + nút bật/tắt bảng số liệu */
let tblSeq = 0;
export function vizBlock({ chart, table, tableLabel = 'Xem bảng số liệu' }) {
  const id = 'tbl' + (++tblSeq);
  return `${chart}
    <div class="viz-foot"><button type="button" data-toggle-table="${id}" aria-expanded="false">${esc(tableLabel)}</button></div>
    <div id="${id}" hidden>${table}</div>`;
}

/** Gắn sự kiện cho nút bảng số liệu */
export function bindTables(root) {
  if (!root || root.__tblBound) return;
  root.__tblBound = true;
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-toggle-table]');
    if (!b) return;
    const box = root.querySelector('#' + b.getAttribute('data-toggle-table'));
    if (!box) return;
    const open = box.hidden;
    box.hidden = !open;
    b.setAttribute('aria-expanded', String(open));
    b.textContent = open ? 'Ẩn bảng số liệu' : 'Xem bảng số liệu';
  });
}
