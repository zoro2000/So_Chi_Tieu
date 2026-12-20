/* ============================================================
   swipe.js — vuốt trái một dòng giao dịch để lộ nút Sửa / Xoá

   Vì sao tự viết thay vì dùng thư viện: cả app không có node_modules,
   và việc cần làm chỉ gói trong chừng trăm dòng.

   Ba cử chỉ dùng chung một màn hình, không được giẫm chân nhau:
     · vuốt DỌC    -> cuộn trang, hoặc kéo xuống để làm mới (pull.js)
     · vuốt NGANG  -> mở nút ở dòng này
     · chạm        -> mở form sửa
   Nên quy tắc là: chỉ nhận cử chỉ ngang khi nó NGANG RÕ RỆT, và một khi
   đã nhận thì giữ tới cùng, không đổi ý giữa chừng.
   ============================================================ */

const RONG     = 152;   // bề ngang chỗ chứa hai nút, phải khớp CSS
const NHAN     = 10;    // đi quá bấy nhiêu px mới quyết định đây là cử chỉ gì
const MO_TOI   = 60;    // thả tay ở quãng này trở đi thì mở hẳn

let dangMo = null;      // mỗi lúc chỉ một dòng được mở
let vuaVuot = 0;        // mốc thời gian kết thúc cử chỉ ngang gần nhất

/** Đóng dòng đang mở (nếu có) */
export function dongHet() {
  if (!dangMo) return;
  dat(dangMo, 0, true);
  dangMo = null;
}

function dat(hang, x, muot) {
  const row = hang.querySelector('.list-row');
  if (!row) return;
  row.style.transition = muot ? 'transform .2s ease' : 'none';
  row.style.transform = `translateX(${x}px)`;
  hang.classList.toggle('mo', x <= -RONG + 1);
}

/**
 * Gắn cử chỉ vuốt cho mọi dòng trong một vùng.
 * @param {Element} goc  vùng chứa (thường là #view)
 */
export function gan(goc) {
  const hangs = goc.querySelectorAll('[data-swipe]');
  if (!hangs.length) return;
  dangMo = null;          // màn hình vừa vẽ lại: mọi dòng đều đóng

  for (const hang of hangs) {
    let x0 = 0, y0 = 0, dx = 0;
    let quyet = '';       // '' chưa biết · 'ngang' · 'doc'
    let goc0 = 0;         // vị trí lúc đặt tay xuống

    hang.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
      dx = 0; quyet = '';
      goc0 = hang === dangMo ? -RONG : 0;
      // Đang mở một dòng khác mà chạm sang dòng này -> đóng dòng kia lại.
      if (dangMo && dangMo !== hang) dongHet();
    }, { passive: true });

    hang.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 1) return;
      const ex = e.touches[0].clientX - x0;
      const ey = e.touches[0].clientY - y0;

      if (!quyet) {
        if (Math.abs(ex) < NHAN && Math.abs(ey) < NHAN) return;
        /* Dọc hơn ngang -> nhường cho việc cuộn trang, và nhường HẲN:
           không bao giờ quay lại nhận cử chỉ này nữa, nếu không thì cuộn
           một đoạn dài sẽ kéo các dòng chạy ngang lung tung. */
        quyet = Math.abs(ex) > Math.abs(ey) ? 'ngang' : 'doc';
      }
      if (quyet !== 'ngang') return;

      dx = ex;
      let x = goc0 + dx;
      if (x > 0) x = x * 0.25;                       // kéo sang phải: nặng tay
      if (x < -RONG) x = -RONG - (-RONG - x) * 0.25; // quá đà: cũng nặng tay
      dat(hang, x, false);
      // Đã nhận là cử chỉ ngang thì chặn cuộn, không thì màn hình vừa trôi
      // vừa kéo trông như hỏng.
      if (e.cancelable) e.preventDefault();
    }, { passive: false });

    const thaTay = () => {
      if (quyet !== 'ngang') return;
      const x = goc0 + dx;
      const mo = x <= -MO_TOI;
      dat(hang, mo ? -RONG : 0, true);
      dangMo = mo ? hang : (dangMo === hang ? null : dangMo);
      quyet = '';
      vuaVuot = Date.now();
    };
    hang.addEventListener('touchend', thaTay, { passive: true });
    hang.addEventListener('touchcancel', thaTay, { passive: true });

    /* Dòng đang mở thì chạm vào nó = đóng lại, KHÔNG mở form sửa.
       Dùng giai đoạn bắt (capture) để chặn trước người nghe của onRow(). */
    hang.querySelector('.list-row')?.addEventListener('click', (e) => {
      /* Vừa vuốt xong thì bỏ qua cú chạm này. Trên máy tính thì không có,
         nhưng Safari đôi khi vẫn sinh ra một 'click' ngay sau cử chỉ chạm —
         gặp phải thì dòng vừa mở đã tự đóng, hoặc tệ hơn là bật ra form sửa.
         Không dựng lại được cảnh đó trong Chrome headless nên chặn sẵn. */
      if (Date.now() - vuaVuot < 400) { e.preventDefault(); e.stopPropagation(); return; }
      if (hang !== dangMo) return;
      e.preventDefault(); e.stopPropagation();
      dongHet();
    }, true);
  }
}
