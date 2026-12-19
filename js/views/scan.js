/* ============================================================
   views/scan.js — Quét giao dịch từ ảnh chụp màn hình / chữ dán vào
   ============================================================ */

import * as ocr from '../ocr.js';
import { parseAll } from '../parser.js';
import { txSheet, toast } from '../ui.js';
import { esc, fmtVND } from '../util.js';
import * as store from '../store.js';
import { ocrImages, reviewText, resultMessage, pickPhotos } from '../capture.js';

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
      <div class="card-head"><h2 class="card-title">Chụp màn hình là ghi được ngay</h2></div>
      <p class="card-sub">Dùng app <b>Phím tắt</b> có sẵn của iOS — miễn phí, không cài gì thêm.</p>

      <div class="card" style="margin:0 0 12px;background:var(--surface-2);border:0">
        <div class="tiny" style="line-height:1.6">
          iOS không cho một trang web tự lấy ảnh trong máy. Nên <b>Phím tắt</b> sẽ đọc chữ từ ảnh
          chụp màn hình giúp bạn, rồi gửi đi — hoặc <b>lên Google Sheet của bạn</b> (cách 1, app tự
          nhận và sao lưu luôn), hoặc <b>vào bộ nhớ tạm</b> (cách 2, không cần cài gì trên Google).
        </div>
      </div>

      <details class="faq" open>
        <summary>Cách 1 — Gửi thẳng lên Google Sheet của bạn ⭐ tốt nhất</summary>
        <div class="body">
          <p>Biên lai bay thẳng lên Google ngay khi bạn chụp màn hình. Mở app lúc nào thì giao dịch
            đã nằm sẵn trong sổ — và <b>đã có bản sao lưu</b>, mất máy vẫn lấy lại được.</p>
          <p>Đang mở app mà muốn thấy ngay: <b>vuốt xuống</b> ở đầu màn hình, hoặc bấm nút
            <b>↻</b> ở góc phải thanh tiêu đề.</p>
          <ol>
            <li>Cài một lần theo tệp <code>google-apps-script/HUONG-DAN.md</code> trong thư mục mã nguồn
              (khoảng 5 phút), rồi dán địa chỉ vào <b>Cài đặt → Đồng bộ Google</b>.</li>
            <li>Phím tắt → <b>+</b> → đặt tên <b>“Ghi chi tiêu”</b>, thêm 3 hành động:
              <ol type="a">
                <li><b>Lấy ảnh chụp màn hình mới nhất</b> — số lượng <code>1</code></li>
                <li><b>Trích xuất văn bản từ hình ảnh</b></li>
                <li><b>Nhận nội dung của URL</b> — dán địa chỉ <code>/exec</code>, phương thức
                  <b>POST</b>, phần thân <b>JSON</b> với 3 trường:
                  <code>token</code> = mã bảo vệ, <code>action</code> = <code>inbox</code>,
                  <code>text</code> = biến <b>Văn bản</b>.</li>
              </ol>
            </li>
            <li>Gán vào <b>Chạm vào mặt lưng</b> như cách 2 bên dưới.</li>
          </ol>
          <p class="tiny">Khoản nào đọc rõ và đoán được hạng mục thì app ghi thẳng, không hỏi.
            Khoản nào chưa rõ vẫn được ghi nhưng để trống hạng mục, và thẻ “chưa phân loại” ở
            Tổng quan sẽ hỏi bạn khi tiện.</p>
          <p class="tiny">Cách này không quan tâm bạn mở app trong Safari hay trên Màn hình chính —
            biên lai nằm trên Google nên kho nào cũng nhận được.</p>
          <p class="tiny"><b>Xoá trong bảng tính cũng được:</b> xoá cả một hàng ở tab
            <code>GiaoDich</code> thì lần đồng bộ sau app xoá luôn giao dịch đó. Mất quá nhiều
            dòng cùng lúc thì app hỏi lại trước khi xoá. Sửa ô thì không có tác dụng vì tab đó
            bị ghi đè mỗi lần đồng bộ.</p>
        </div>
      </details>

      <details class="faq">
        <summary>Cách 2 — Chép vào bộ nhớ tạm (không cần cài gì trên Google)</summary>
        <div class="body">
          <p><b>Tạo phím tắt</b> — Phím tắt → <b>+</b> → đặt tên “Chép biên lai”, thêm đúng 3 hành động:</p>
          <ol>
            <li><b>Lấy ảnh chụp màn hình mới nhất</b> (Get Latest Screenshots) — đặt số lượng là <b>1</b>.</li>
            <li><b>Trích xuất văn bản từ hình ảnh</b> (Extract Text from Image).</li>
            <li><b>Sao chép vào bảng tạm</b> (Copy to Clipboard).</li>
          </ol>
          <p><b>Gán vào mặt lưng</b> — Cài đặt → <b>Trợ năng</b> → <b>Cảm ứng</b> → <b>Chạm vào mặt lưng</b>
             → <b>Chạm hai lần</b> → chọn “Chép biên lai”.</p>
          <p><b>Dùng:</b> chuyển khoản xong → chụp màn hình → gõ hai lần vào lưng máy →
             mở app → bấm <b>Dán biên lai vừa chép</b>. Popup hiện ra với số tiền, ngày, nội dung đã điền sẵn.</p>
          <p class="tiny">iPhone 15 Pro trở lên: gán vào <b>Nút tác vụ</b> cho nhanh hơn nữa.</p>
        </div>
      </details>

      <details class="faq">
        <summary>Cách 3 — Tự chạy ngay khi vừa chụp màn hình</summary>
        <div class="body">
          <p>Một số phiên bản iOS mới có bộ kích hoạt theo ảnh chụp màn hình. Kiểm tra nhanh:
             Phím tắt → thẻ <b>Tự động hoá</b> → <b>+</b> → kéo tìm mục
             <b>Ảnh chụp màn hình</b> (Screenshot).</p>
          <p><b>Nếu có:</b> chọn nó → <b>Chạy ngay</b> (tắt “Thông báo khi chạy”) → thêm hai hành động
             <b>Trích xuất văn bản từ hình ảnh</b> và <b>Sao chép vào bảng tạm</b>.
             Từ đó chỉ cần chụp màn hình, mở app, bấm <b>Dán biên lai vừa chép</b>.</p>
          <p><b>Nếu không có:</b> dùng Cách 1, kết quả y hệt, chỉ thêm một cú gõ vào lưng máy.</p>
        </div>
      </details>

      <details class="faq">
        <summary>Cách 4 — Chia sẻ thẳng từ ảnh (không cần cài gì)</summary>
        <div class="body">
          <p>Trong phím tắt ở Cách 1, bấm nút <b>i</b> → bật <b>Hiện trong Trang Chia sẻ</b> →
             loại đầu vào chọn <b>Hình ảnh</b>, và đổi hành động đầu tiên thành
             <b>Đầu vào phím tắt</b> thay cho “Lấy ảnh chụp màn hình mới nhất”.</p>
          <p>Dùng: chụp màn hình → chạm vào ảnh thu nhỏ hiện ở góc dưới → nút <b>Chia sẻ</b> →
             chọn <b>Chép biên lai</b>.</p>
        </div>
      </details>

      <details class="faq">
        <summary>Cách 5 — Hoàn toàn tự động (chỉ khi dùng app trong Safari)</summary>
        <div class="body">
          <p>Nếu bạn <b>không</b> thêm app vào Màn hình chính mà mở thẳng trong Safari thì phím tắt
             có thể mở sẵn app kèm dữ liệu, không phải bấm dán:</p>
          <ol>
            <li><b>Lấy ảnh chụp màn hình mới nhất</b> (hoặc đầu vào từ Trang Chia sẻ).</li>
            <li><b>Trích xuất văn bản từ hình ảnh</b>.</li>
            <li>Hành động <b>URL</b>:<br>
              <code>${esc(location.origin + location.pathname)}#add?src=shortcut&amp;t=</code>
              rồi chèn biến <b>Văn bản</b> ngay sau dấu <code>=</code>.</li>
            <li><b>Mở URL</b>.</li>
          </ol>
          <p class="tiny"><b>Đánh đổi:</b> iOS giữ dữ liệu của Safari tách riêng với app trên Màn hình chính,
             và Safari có thể dọn dữ liệu của trang nếu bạn bỏ không dùng nhiều ngày.
             Chọn một nơi dùng cố định, và nhớ xuất tệp sao lưu định kỳ.</p>
        </div>
      </details>

      <details class="faq">
        <summary>Cách 6 — Tự chép khi có SMS biến động số dư</summary>
        <div class="body">
          <ol>
            <li>Phím tắt → <b>Tự động hoá</b> → <b>+</b> → <b>Tin nhắn</b>.</li>
            <li><b>Tin nhắn chứa</b> → nhập <code>VND</code> hoặc tên ngân hàng của bạn.</li>
            <li>Chọn <b>Chạy ngay</b>, tắt <b>Thông báo khi chạy</b>.</li>
            <li>Thêm <b>Sao chép vào bảng tạm</b> với biến <b>Nội dung tin nhắn</b>.</li>
          </ol>
          <p class="tiny">iOS chỉ tự động hoá được theo <b>tin nhắn SMS</b>, không đọc được thông báo đẩy
             của app ngân hàng — với thông báo đẩy thì vẫn phải chụp màn hình.</p>
        </div>
      </details>

      <details class="faq">
        <summary>Không muốn cài gì cả</summary>
        <div class="body">
          <p>Mở app → bấm <b>Đọc ảnh chụp màn hình</b> ở màn hình Tổng quan →
             ảnh vừa chụp nằm ngay đầu danh sách → chọn. App tự đọc và hỏi hạng mục.</p>
        </div>
      </details>

      <details class="faq">
        <summary>Các tham số deep link được hỗ trợ</summary>
        <div class="body">
          <ul>
            <li><code>#add?t=&lt;toàn bộ văn bản&gt;</code> — app tự bóc tách.</li>
            <li><code>#add?amount=500000&amp;note=An%20trua&amp;date=2026-12-18T12:30&amp;type=expense</code></li>
            <li><code>#paste</code> — mở app và nhắc bấm nút dán.</li>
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
    pickPhotos().then(runFiles);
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

  const runFiles = async (files) => {
    if (!files?.length) return;
    try {
      setProgress(0.05, 'Đang xử lý ảnh…');
      const res = await ocrImages(files, {
        lang: store.state.settings.ocrLang || 'vie+eng',
        onProgress: ({ pct, text }) => setProgress(pct, text),
      });
      if (res.canvas) {
        pcanvas.hidden = false;
        pcanvas.width = res.canvas.width; pcanvas.height = res.canvas.height;
        pcanvas.getContext('2d').drawImage(res.canvas, 0, 0);
      }
      prog.hidden = true;
      lastText = res.text;
      resultBox.hidden = false;
      rawBox.value = lastText;
      await analyse(lastText);
    } catch (err) {
      prog.hidden = true;
      console.error(err);
      toast('Không đọc được ảnh: ' + (err?.message || 'lỗi không rõ') + '. Thử cách “Dán nội dung”.');
    }
  };
  fileInput.onchange = () => {
    const files = [...(fileInput.files || [])];
    fileInput.value = '';
    runFiles(files);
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
      const res = await reviewText(text, 'ocr');
      toast(resultMessage(res));
      if (res.saved) ctx.go('overview');
    };
  }
}


