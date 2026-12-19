/* ============================================================
   pull.js — vuốt xuống ở đầu trang để làm mới.

   Vì sao phải tự làm: khi app chạy ở chế độ "Thêm vào màn hình
   chính", Safari không còn thanh địa chỉ, nên cử chỉ vuốt-để-tải-lại
   có sẵn của trình duyệt cũng không còn. Module này dựng lại cử chỉ
   đó bằng tay và gọi đúng một hàm làm mới do app truyền vào.

   Nó cố ý không biết gì về đồng bộ hay dữ liệu — chỉ lo cử chỉ và
   vòng xoay — để app quyết định "làm mới" nghĩa là làm gì.
   ============================================================ */

import { haptic } from './util.js';

const BAT_DAU = 8;    // qua 8px mới tính là đang kéo (tránh chặn nhầm cú chạm)
const NGUONG  = 62;   // kéo quá mốc này, nhả tay ra là làm mới
const TOI_DA  = 110;  // kéo xa mấy cũng không quá mức này

/** Kéo càng xa càng nặng tay, giống cảm giác cuộn của iOS */
function hamLai(dy) {
  return TOI_DA * (1 - Math.exp(-dy / TOI_DA));
}

/** Đang có sheet / lớp phủ tiến trình mở thì không cho vuốt làm mới */
function dangMoSheet() {
  return (document.getElementById('sheet-root')?.childElementCount || 0) > 0;
}

/**
 * @param {() => Promise<any>} onRefresh hàm làm mới; vòng xoay chạy tới khi nó xong
 */
export function initPull(onRefresh) {
  const el = document.getElementById('ptr');
  if (!el) return;

  let x0 = 0, y0 = 0;
  let theoDoi = false;   // ngón tay đang ở trong tầm ngắm
  let dangKeo = false;   // đã xác định đây là cú kéo xuống
  let sanSang = false;   // đã qua ngưỡng
  let dangChay = false;  // đang làm mới

  const an = () => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(-14px) scale(.8) rotate(0deg)';
  };

  const thoi = () => { theoDoi = false; dangKeo = false; };

  document.addEventListener('touchstart', (e) => {
    thoi();
    if (dangChay || e.touches.length !== 1) return;
    if (window.scrollY > 0 || dangMoSheet()) return;
    // Vùng có thể cuộn ngang/dọc riêng (bảng, danh sách ngang) thì để yên cho nó.
    if (e.target?.closest?.('[data-noptr], .sheet, .scroll-x')) return;
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
    theoDoi = true;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!theoDoi) return;
    const dy = e.touches[0].clientY - y0;
    const dx = e.touches[0].clientX - x0;

    if (!dangKeo) {
      // Chưa rõ ý định: chỉ bỏ cuộc khi thấy rõ là cuộn lên hoặc vuốt ngang.
      if (dy < -4 || Math.abs(dx) > Math.abs(dy) + 4) { thoi(); return; }
      if (dy < BAT_DAU) return;
      if (window.scrollY > 0) { thoi(); return; }
      dangKeo = true;
      el.classList.remove('ve');
    }

    // Chặn cú nảy của trang để tự vẽ lấy chuyển động.
    if (e.cancelable) e.preventDefault();

    const dist = hamLai(dy - BAT_DAU);
    const p = Math.min(1, dist / NGUONG);
    el.style.opacity = String(Math.min(1, p * 1.4));
    el.style.transform = `translateY(${(dist * 0.9).toFixed(1)}px) `
                       + `scale(${(0.8 + p * 0.2).toFixed(3)}) `
                       + `rotate(${Math.round(p * 270)}deg)`;

    const s = dist >= NGUONG;
    if (s !== sanSang) {
      sanSang = s;
      el.classList.toggle('san-sang', s);
      if (s) haptic(10);
    }
  }, { passive: false });

  async function nhaTay() {
    if (!dangKeo) { thoi(); return; }
    thoi();
    el.classList.add('ve');

    if (!sanSang) { sanSang = false; an(); return; }
    sanSang = false;
    el.classList.remove('san-sang');

    dangChay = true;
    el.classList.add('dang-chay');
    el.style.opacity = '1';
    el.style.transform = 'translateY(14px) scale(1) rotate(0deg)';
    try {
      await onRefresh();
    } catch (err) {
      console.warn('Vuốt làm mới:', err?.message || err);
    } finally {
      dangChay = false;
      el.classList.remove('dang-chay');
      an();
    }
  }

  document.addEventListener('touchend', nhaTay, { passive: true });
  document.addEventListener('touchcancel', nhaTay, { passive: true });
}
