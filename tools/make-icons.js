/* ============================================================
   make-icons.js — tạo icon PNG cho PWA mà không cần thư viện nào.
   Chạy: node tools/make-icons.js
   ============================================================ */

import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
mkdirSync(OUT, { recursive: true });

/* ---------- PNG ---------- */
const CRC_T = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = buf => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_T[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- hình học ---------- */
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
/** khoảng cách có dấu tới hình chữ nhật bo góc (âm = bên trong) */
function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}
const mix = (a, b, t) => a + (b - a) * t;

/**
 * Icon: nền bo góc chuyển sắc xanh→tím, trên đó là 3 cột biểu đồ trắng
 * (đúng tinh thần "sổ chi tiêu": tiền được chia thành các cột hạng mục).
 */
function draw(size, { maskable = false } = {}) {
  const SS = 4;                                   // khử răng cưa bằng siêu lấy mẫu
  const buf = Buffer.alloc(size * size * 4);
  const pad = maskable ? size * 0.18 : size * 0.055;   // maskable chừa vùng an toàn
  const radius = maskable ? size * 0.5 : size * 0.225;
  const bgHW = maskable ? size / 2 : size / 2 - pad;

  // cột: x tương đối, cao tương đối
  const bars = [
    { x: 0.285, h: 0.30 },
    { x: 0.50,  h: 0.52 },
    { x: 0.715, h: 0.40 },
  ];
  const barW = size * (maskable ? 0.085 : 0.108);
  const baseY = size * (maskable ? 0.655 : 0.715);
  const barR = barW * 0.36;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bgA = 0, fgA = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS;
          const py = y + (sy + 0.5) / SS;
          if (sdRoundRect(px, py, size / 2, size / 2, bgHW, bgHW, radius) <= 0) bgA++;
          for (const b of bars) {
            const top = baseY - size * b.h;
            const cy = (top + baseY) / 2, hh = (baseY - top) / 2;
            if (sdRoundRect(px, py, size * b.x, cy, barW / 2, hh, Math.min(barR, hh)) <= 0) { fgA++; break; }
          }
        }
      }
      const n = SS * SS;
      const bg = clamp01(bgA / n), fg = clamp01(fgA / n);

      // chuyển sắc chéo: #257de0 -> #6a4ce2
      const t = clamp01((x / size) * 0.45 + (y / size) * 0.75);
      let r = mix(0x25, 0x6a, t), g = mix(0x7d, 0x4c, t), b2 = mix(0xe0, 0xe2, t);
      // cột trắng đè lên
      r = mix(r, 255, fg); g = mix(g, 255, fg); b2 = mix(b2, 255, fg);

      const i = (y * size + x) * 4;
      buf[i] = Math.round(r); buf[i + 1] = Math.round(g); buf[i + 2] = Math.round(b2);
      buf[i + 3] = Math.round(bg * 255);
    }
  }
  return png(size, size, buf);
}

const jobs = [
  ['icon-180.png', 180, {}],
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['icon-maskable-512.png', 512, { maskable: true }],
];
for (const [name, size, opt] of jobs) {
  const data = draw(size, opt);
  writeFileSync(resolve(OUT, name), data);
  console.log(`  ✓ icons/${name}  ${size}×${size}  ${(data.length / 1024).toFixed(1)} KB`);
}
console.log('Xong.');
