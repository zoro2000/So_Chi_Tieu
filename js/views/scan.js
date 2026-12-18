/* ============================================================
   views/scan.js — Quét giao dịch từ ảnh chụp màn hình / chữ dán vào
   ============================================================ */

import * as ocr from '../ocr.js';
import { parseAll } from '../parser.js';
import { reviewQueue, txSheet, toast } from '../ui.js';
import { esc, fmtVND } from '../util.js';
import * as store from '../store.js';

const IC = {
  cam:  '<svg viewBox="0 0 24 24"><path d="M9 4l-1.5 2H4a2 2 0 00-2 2v10a2 2 0 002 2h16a2 2 0 002-2V8a2 2 0 00-2-2h-3.5L15 4zm3 5a5 5 0 110 10 5 5 0 010-10zm0 2a3 3 0 100 6 3 3 0 000-6z"/></svg>',
  paste:'<svg viewBox="0 0 24 24"><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2V3h8zm-6 2v2h4V6zM7 11h10v2H7zm0 4h7v2H7z"/></svg>',
  hand: '<svg viewBox="0 0 24 24"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/></svg>',
  bolt: '<svg viewBox="0 0 24 24"><path d="M13 2L4 14h6l-1 8 9-12h-6z"/></svg>',
};

let lastText = '';

export async function render(ctx) {
  ctx.setTitle('Quét giao dịch', 'Ảnh chụp màn hình, chữ dán vào, hoặc nhập tay');
  ctx.setActions('');

  ctx.setHTML(`
    <input type="file" accept="image/*" multiple data-file hidden>

    <div class="method" style="margin-top:12px">
      <button type="button" class="method-card" data-m="photo">
        <span class="ic">${IC.cam}</span>
        <span><h3>Chụp / chọn ảnh màn hình</h3>
          <p>Mở Ảnh, chọn ảnh chụp biên lai chuyển khoản hoặc tin nhắn ngân hàng. App tự đọc số tiền, ngày và nội dung.</p></span>
      </button>
      <button type="button" class="method-card" data-m="paste">
        <span class="ic">${IC.paste}</span>
        <span><h3>Dán nội dung</h3>
          <p>Chính xác nhất. Trên iPhone: giữ vào ảnh → <b>Sao chép văn bản</b> (Live Text), rồi dán vào đây.</p></span>
      </button>
      <button type="button" class="method-card" data-m="manual">
        <span class="ic">${IC.hand}</span>
        <span><h3>Nhập tay</h3>
          <p>Cho các khoản tiền mặt không có biên lai.</p></span>
      </button>
    </div>

    <div class="card" data-progress hidden>
      <div class="card-title" data-ptext>Đang xử lý…</div>
      <div class="progress"><i data-pbar style="width:0%"></i></div>
      <canvas data-pcanvas class="thumb" style="margin-top:12px;max-height:230px;object-fit:contain" hidden></canvas>
    </div>

    <section class="card" data-result hidden>
      <div class="card-head"><h2 class="card-title">Nội dung đọc được</h2></div>
      <p class="card-sub">Sửa lại nếu máy đọc nhầm, rồi bấm Phân tích lại.</p>
      <textarea class="input" data-raw rows="7" spellcheck="false"></textarea>
      <div class="btn-row" style="margin-top:10px">
        <button type="button" class="btn" data-reparse>Phân tích lại</button>
      </div>
      <div data-found style="margin-top:12px"></div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">Tự động hoá trên iPhone</h2></div>
      <p class="card-sub">Dùng app <b>Phím tắt</b> có sẵn của iOS — miễn phí, không cần cài gì thêm.</p>

      <div class="card" style="margin:0 0 12px;background:var(--surface-2);border:0">
        <div class="tiny" style="line-height:1.6">
          <b>Quan trọng:</b> iOS giữ dữ liệu của app trên Màn hình chính <b>tách riêng</b> với Safari.
          Phím tắt mở liên kết thì iOS mở bằng Safari, nên giao dịch sẽ rơi vào kho của Safari chứ không
          phải kho của app bạn đang dùng. Vì vậy <b>Cách 1</b> (chép vào bộ nhớ tạm) là cách chắc chắn nhất.
        </div>
      </div>

      <details class="faq" open>
        <summary>Cách 1 — Chép văn bản rồi dán vào app (chắc chắn nhất)</summary>
        <div class="body">
          <ol>
            <li>Mở app <b>Phím tắt</b> → <b>+</b> → đặt tên “Chép biên lai”.</li>
            <li>Bấm nút <b>i</b> → bật <b>Hiện trong Trang Chia sẻ</b> → đầu vào chọn <b>Hình ảnh</b>.</li>
            <li>Thêm hành động <b>Trích xuất văn bản từ hình ảnh</b> (đầu vào: Đầu vào phím tắt).</li>
            <li>Thêm hành động <b>Sao chép vào bảng tạm</b>.</li>
          </ol>
          <p>Dùng: chụp màn hình biên lai → Ảnh → nút Chia sẻ → <b>Chép biên lai</b> → mở app này →
          thẻ <b>Quét</b> → <b>Dán nội dung</b>. Chữ do iOS trích xuất chính xác hơn OCR trong app.</p>
        </div>
      </details>

      <details class="faq">
        <summary>Cách 2 — Tự động chép khi có SMS biến động số dư</summary>
        <div class="body">
          <ol>
            <li>Phím tắt → thẻ <b>Tự động hoá</b> → <b>+</b> → <b>Tin nhắn</b>.</li>
            <li>Chọn <b>Tin nhắn chứa</b> và nhập <code>VND</code> (hoặc tên ngân hàng của bạn).</li>
            <li>Chọn <b>Chạy ngay</b>, tắt <b>Thông báo khi chạy</b>.</li>
            <li>Thêm hành động <b>Sao chép vào bảng tạm</b> với biến <b>Nội dung tin nhắn</b>.</li>
          </ol>
          <p class="tiny">iOS chỉ cho tự động hoá theo <b>tin nhắn SMS</b>, không đọc được thông báo đẩy của app ngân hàng.
          Muốn ghi nhiều tin nhắn một lúc thì dùng hành động <b>Thêm vào biến</b> rồi chép cả cụm.</p>
        </div>
      </details>

      <details class="faq">
        <summary>Cách 3 — Mở thẳng app bằng liên kết (chỉ khi bạn dùng app trong Safari)</summary>
        <div class="body">
          <p>Nếu bạn <b>không</b> thêm app vào Màn hình chính mà dùng thẳng trong Safari, Phím tắt có thể
          mở app kèm sẵn dữ liệu:</p>
          <ol>
            <li>Thêm <b>Trích xuất văn bản từ hình ảnh</b>.</li>
            <li>Thêm hành động <b>URL</b>:<br>
              <code>${esc(location.origin + location.pathname)}#add?src=shortcut&amp;t=</code>
              rồi chèn biến <b>Văn bản</b> vào ngay sau dấu <code>=</code>.</li>
            <li>Thêm <b>Mở URL</b>.</li>
          </ol>
          <p>App sẽ mở lên và hiện ngay popup xác nhận + chọn hạng mục.</p>
        </div>
      </details>

      <details class="faq">
        <summary>Nhập nhanh bằng giọng nói / Nút tác vụ</summary>
        <div class="body">
          <p>Phím tắt gồm <b>Hỏi để nhập</b> (số tiền) + <b>Hỏi để nhập</b> (ghi chú), rồi <b>Mở URL</b>:</p>
          <code>${esc(location.origin + location.pathname)}#add?amount=[số tiền]&amp;note=[ghi chú]</code>
          <p>Gán vào <b>Nút tác vụ</b>, <b>Chạm vào mặt lưng</b> hoặc gọi “Hey Siri, thêm chi tiêu”.
          (Cũng chỉ dùng được khi app chạy trong Safari — xem lưu ý ở trên.)</p>
        </div>
      </details>

      <details class="faq">
        <summary>Các tham số deep link được hỗ trợ</summary>
        <div class="body">
          <ul>
            <li><code>#add?t=&lt;toàn bộ văn bản&gt;</code> — app tự bóc tách.</li>
            <li><code>#add?amount=500000&amp;note=An%20trua&amp;date=2026-12-18T12:30&amp;type=expense</code></li>
            <li><code>type</code>: <code>expense</code> (chi) hoặc <code>income</code> (thu).</li>
          </ul>
        </div>
      </details>
    </section>

    <p class="tiny muted" style="text-align:center;padding:4px 10px 0">
      Ảnh được xử lý ngay trên máy bạn. Không có ảnh hay dữ liệu nào rời khỏi thiết bị.
    </p>
  `);

  const R = ctx.root;
  const fileInput = R.querySelector('[data-file]');
  const prog = R.querySelector('[data-progress]');
  const pbar = R.querySelector('[data-pbar]');
  const ptext = R.querySelector('[data-ptext]');
  const pcanvas = R.querySelector('[data-pcanvas]');
  const resultBox = R.querySelector('[data-result]');
  const rawBox = R.querySelector('[data-raw]');
  const foundBox = R.querySelector('[data-found]');

  const setProgress = (pct, text) => {
    prog.hidden = false;
    pbar.style.width = Math.round(pct * 100) + '%';
    if (text) ptext.textContent = text;
  };

  R.querySelector('[data-m="photo"]').onclick = () => {
    if (!ocr.isAvailable() && !window.Tesseract) {
      toast('Lần đầu dùng OCR cần có mạng để tải bộ nhận dạng. Hãy dùng "Dán nội dung" khi offline.');
    }
    fileInput.click();
  };
  R.querySelector('[data-m="manual"]').onclick = async () => { if (await txSheet()) ctx.go('overview'); };
  R.querySelector('[data-m="paste"]').onclick = async () => {
    const clip = await ocr.readClipboard();
    resultBox.hidden = false;
    rawBox.value = clip || '';
    rawBox.focus();
    if (clip) { lastText = clip; await analyse(clip); }
    else toast('Hãy dán nội dung vào ô bên dưới rồi bấm “Phân tích lại”.');
    resultBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  fileInput.onchange = async () => {
    const files = [...(fileInput.files || [])];
    fileInput.value = '';
    if (!files.length) return;

    const texts = [];
    try {
      for (let i = 0; i < files.length; i++) {
        setProgress(0.05, files.length > 1 ? `Ảnh ${i + 1}/${files.length} — đang xử lý…` : 'Đang xử lý ảnh…');
        const res = await ocr.recognize(files[i], {
          lang: store.state.settings.ocrLang || 'vie+eng',
          onProgress: ({ pct, text }) => setProgress((i + pct) / files.length, text),
        });
        texts.push(res.text);
        if (res.canvas) {
          pcanvas.hidden = false;
          pcanvas.width = res.canvas.width; pcanvas.height = res.canvas.height;
          pcanvas.getContext('2d').drawImage(res.canvas, 0, 0);
        }
      }
    } catch (err) {
      prog.hidden = true;
      console.error(err);
      toast('Không đọc được ảnh: ' + (err?.message || 'lỗi không rõ') + '. Thử cách “Dán nội dung”.');
      return;
    }
    prog.hidden = true;

    lastText = texts.join('\n\n');
    resultBox.hidden = false;
    rawBox.value = lastText;
    await analyse(lastText);
  };

  R.querySelector('[data-reparse]').onclick = async () => {
    lastText = rawBox.value;
    await analyse(lastText);
  };

  // dán ảnh (khi mở trên máy tính)
  R.addEventListener('paste', async (e) => {
    const img = ocr.imageFromPaste(e);
    if (img) {
      e.preventDefault();
      const dt = new DataTransfer(); dt.items.add(img);
      fileInput.files = dt.files;
      fileInput.onchange();
    }
  });

  async function analyse(text) {
    const found = parseAll(text);
    if (!found.length) {
      foundBox.innerHTML = `<div class="empty"><b>Chưa tìm thấy số tiền</b>
        Hãy kiểm tra lại nội dung, hoặc <button type="button" class="btn ghost sm" data-m2="manual"
        style="margin-top:8px">nhập tay</button></div>`;
      foundBox.querySelector('[data-m2]').onclick = async () => { if (await txSheet()) ctx.go('overview'); };
      return;
    }

    foundBox.innerHTML = `
      <div class="card" style="margin:0;background:var(--surface-2)">
        <div class="card-title">Tìm thấy ${found.length} giao dịch</div>
        <div class="legend" style="margin-top:10px">
          ${found.map(f => `<div class="legend-item" style="grid-template-columns:1fr auto">
            <span class="n">${esc(f.note || 'Không có nội dung')}</span>
            <span class="v" style="color:${f.direction === 'income' ? 'var(--good)' : 'var(--text-1)'}">
              ${f.direction === 'income' ? '+' : '−'}${esc(fmtVND(f.amount))}</span>
          </div>`).join('')}
        </div>
        <button type="button" class="btn" data-confirm style="margin-top:14px">
          Xem lại &amp; phân loại ${found.length > 1 ? `(${found.length})` : ''}</button>
      </div>`;

    foundBox.querySelector('[data-confirm]').onclick = async () => {
      const res = await reviewQueue(found.map(f => ({ ...f, source: 'ocr' })));
      const parts = [];
      if (res.saved) parts.push(`đã lưu ${res.saved}`);
      if (res.dup) parts.push(`bỏ ${res.dup} trùng`);
      if (res.skipped) parts.push(`bỏ qua ${res.skipped}`);
      toast(parts.length ? 'Kết quả: ' + parts.join(', ') : 'Không lưu giao dịch nào');
      if (res.saved) ctx.go('overview');
    };
  }
}

/** Dùng cho deep link từ Shortcuts: xử lý ngay khi app mở */
export async function handleIncomingText(text, source = 'shortcut') {
  const found = parseAll(text);
  if (!found.length) {
    toast('Không tìm thấy số tiền trong nội dung nhận được.');
    return { saved: 0 };
  }
  return await reviewQueue(found.map(f => ({ ...f, source })));
}

/**
 * Dán nhanh từ bộ nhớ tạm — dùng cho nút 📋 ở thanh tiêu đề.
 * Đây là đường đi chắc chắn nhất trên iPhone vì bộ nhớ tạm dùng chung
 * giữa Phím tắt, Safari và app trên Màn hình chính.
 */
export async function pasteFlow(ctx) {
  const text = await ocr.readClipboard();
  if (!text || !text.trim()) {
    toast('Bộ nhớ tạm trống. Hãy sao chép nội dung chuyển khoản trước.');
    ctx.go('scan');
    return;
  }
  const found = parseAll(text);
  if (!found.length) {
    toast('Không thấy số tiền trong nội dung đã sao chép.');
    ctx.go('scan');
    return;
  }
  const res = await reviewQueue(found.map(f => ({ ...f, source: 'paste' })));
  if (res.saved) { toast(`Đã lưu ${res.saved} giao dịch`); ctx.refresh(); }
  else if (res.dup) toast('Giao dịch này đã được ghi trước đó.');
}

/** App đang chạy ở chế độ toàn màn hình (đã thêm vào Màn hình chính) chưa? */
export function isStandalone() {
  return window.navigator.standalone === true
      || window.matchMedia('(display-mode: standalone)').matches;
}
