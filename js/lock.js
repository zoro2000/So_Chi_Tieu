/* ============================================================
   lock.js — khoá app bằng Face ID (WebAuthn) hoặc mã PIN

   PHẠM VI BẢO VỆ — đọc kỹ trước khi tin vào nó:
   Đây là một CÁNH CỬA, không phải két sắt. Dữ liệu vẫn nằm nguyên dạng
   đọc được trong IndexedDB; màn hình khoá chỉ chặn đường vào qua giao
   diện. Người mượn máy không lách được. Người có máy Mac, dây cáp và
   biết dùng Web Inspector thì lách được. Muốn chặn cả trường hợp sau thì
   phải mã hoá cả sổ — đổi lại quên mã PIN là mất sạch vĩnh viễn.

   VÌ SAO CẤT TRONG localStorage CHỨ KHÔNG PHẢI state.settings:
   state.settings được xuất lên Google trong mỗi bản sao lưu. Cấu hình
   khoá mà đi theo thì (a) bản băm mã PIN nằm trên Drive, (b) khôi phục
   sổ sang máy khác là máy đó bị khoá bằng Face ID chưa hề đăng ký ở đấy.
   Khoá là chuyện của TỪNG MÁY, nên để riêng ra.

   VỀ WEBAUTHN: app không có máy chủ nên không kiểm chữ ký số trả về.
   Nó chỉ dựa vào việc iPhone đồng ý xác thực. Với mục đích "chặn người
   mượn máy" thì đủ; đừng nhầm đây là chứng minh mật mã.
   ============================================================ */

const KHOA = 'so-chi-tieu-khoa';
const DO_DAI_PIN = 6;

/* ---------------- lưu trữ ---------------- */
function doc() {
  try { return JSON.parse(localStorage.getItem(KHOA) || '{}') || {}; }
  catch { return {}; }
}
function ghi(patch) {
  const c = { ...doc(), ...patch };
  localStorage.setItem(KHOA, JSON.stringify(c));
  return c;
}

export const daBat    = () => !!doc().bat;
export const coFaceId = () => !!doc().cred;
export const treHan   = () => Number(doc().treHan ?? 60000);
export const coHoTro  = () => !!(window.PublicKeyCredential && navigator.credentials?.create);

/* ---------------- băm mã PIN ----------------
   Không bao giờ cất mã PIN dạng chữ. PBKDF2 210.000 vòng cho một mã 6 số
   không biến nó thành bất khả xâm phạm — không gian chỉ có một triệu khả
   năng — nhưng nó làm việc dò trên chính máy này chậm tới mức vô nghĩa. */
const enc = new TextEncoder();

async function bam(pin, salt, iters = 210000) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: iters, hash: 'SHA-256' }, key, 256);
  return b64(new Uint8Array(bits));
}
const b64    = (u8) => btoa(String.fromCharCode(...u8));
const unB64  = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const ngauNhien = (n) => crypto.getRandomValues(new Uint8Array(n));

/** @returns {Promise<boolean>} mã PIN có đúng không */
export async function thuPin(pin) {
  const c = doc();
  if (!c.pin) return false;
  const h = await bam(pin, unB64(c.pin.salt), c.pin.iters);
  // So sánh thường là đủ: cả hai chuỗi đều nằm sẵn trên máy này rồi,
  // không có ai ở xa để mà đo thời gian trả lời.
  return h === c.pin.hash;
}

/* ---------------- bật / tắt ---------------- */
export async function batKhoa(pin) {
  if (!/^\d{6}$/.test(pin)) throw new Error('Mã PIN phải là 6 chữ số.');
  const salt = ngauNhien(16);
  const iters = 210000;
  ghi({ bat: true, pin: { salt: b64(salt), iters, hash: await bam(pin, salt, iters) },
        treHan: treHan(), sai: 0, choToi: 0 });
}

export function tatKhoa() {
  localStorage.removeItem(KHOA);
}

export function datTreHan(ms) { ghi({ treHan: Number(ms) || 0 }); }

/* ---------------- Face ID (WebAuthn) ---------------- */
export async function dangKyFaceId() {
  if (!coHoTro()) throw new Error('Máy này không hỗ trợ Face ID cho web.');
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: ngauNhien(32),
      rp: { id: location.hostname, name: 'Sổ Chi Tiêu' },
      user: { id: ngauNhien(16), name: 'so-chi-tieu', displayName: 'Sổ Chi Tiêu' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',   // Face ID / Touch ID ngay trên máy
        userVerification: 'required',
        residentKey: 'discouraged',
      },
      timeout: 60000,
      attestation: 'none',
    },
  });
  if (!cred) throw new Error('Không tạo được khoá Face ID.');
  ghi({ cred: b64(new Uint8Array(cred.rawId)) });
  return true;
}

export function boFaceId() { ghi({ cred: null }); }

export async function moBangFaceId() {
  const c = doc();
  if (!c.cred || !coHoTro()) return false;
  const r = await navigator.credentials.get({
    publicKey: {
      challenge: ngauNhien(32),
      allowCredentials: [{ type: 'public-key', id: unB64(c.cred), transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
  return !!r;
}

/* ---------------- đếm lần nhập sai ----------------
   Sai nhiều thì bắt chờ, để không ai ngồi dò hết một triệu khả năng.
   Mốc chờ cất cùng chỗ với cấu hình, nên tắt app mở lại vẫn còn. */
function phatSai() {
  const c = doc();
  const sai = (c.sai || 0) + 1;
  let choToi = 0;
  if (sai >= 8) choToi = Date.now() + 5 * 60000;
  else if (sai >= 5) choToi = Date.now() + 30000;
  ghi({ sai, choToi });
  return choToi;
}
function xoaSai() { ghi({ sai: 0, choToi: 0 }); }
/** @returns {number} còn phải chờ bao nhiêu mili giây mới được nhập tiếp */
export function conChoBaoLau() {
  return Math.max(0, Number(doc().choToi || 0) - Date.now());
}

/* ============================================================
   MÀN HÌNH KHOÁ
   ============================================================ */

let lop = null;          // thẻ phủ toàn màn hình
let doiMo = null;        // hàm resolve của lần chờ mở khoá hiện tại
let dangGo = '';         // mã PIN đang gõ dở

/** Có đang khoá không */
export const dangKhoa = () => !!lop;

/**
 * Vẽ màn hình khoá NGAY, đồng bộ, không await gì cả.
 *
 * Phải đồng bộ thì mới kịp: localStorage đọc được ngay, còn IndexedDB thì
 * phải chờ — chờ một nhịp là nội dung sổ đã loé ra màn hình mất rồi. Đây
 * cũng là lý do cấu hình khoá không nằm chung với phần cài đặt khác.
 */
export function veNgay({ doiXacThuc = true } = {}) {
  if (lop) { if (doiXacThuc) lop.dataset.hoi = '1'; return; }
  lop = document.createElement('div');
  lop.id = 'lock-root';
  lop.className = 'lock';
  lop.dataset.hoi = doiXacThuc ? '1' : '';
  lop.innerHTML = `
    <div class="lock-box">
      <div class="lock-ic" aria-hidden="true">🔒</div>
      <div class="lock-title">Sổ Chi Tiêu</div>
      <div class="lock-sub" data-sub>Nhập mã PIN để mở</div>
      <div class="lock-dots" data-dots role="status" aria-label="Mã PIN"></div>
      <div class="lock-pad" data-pad></div>
      <div class="lock-foot">
        <button type="button" class="lock-link" data-faceid hidden>Mở bằng Face ID</button>
        <button type="button" class="lock-link mo" data-quen>Quên mã PIN?</button>
      </div>
    </div>`;
  document.body.appendChild(lop);
  document.body.style.overflow = 'hidden';
  dangGo = '';
  dungPad();
  veDots();
  if (doiXacThuc) thuFaceIdTuDong();
}

/** Che màn hình mà KHÔNG đòi xác thực — dùng lúc app lui xuống nền.
 *  Ảnh app trong bộ chuyển đổi ứng dụng của iOS sẽ là màn hình khoá này,
 *  chứ không phải số dư của bạn. */
export function cheMan() { veNgay({ doiXacThuc: false }); }

function goBo() {
  lop?.remove();
  lop = null;
  document.body.style.overflow = '';
  dangGo = '';
  const f = doiMo; doiMo = null;
  f?.();
}

/** Chờ tới khi người dùng mở khoá xong. Không bật khoá thì trả về ngay. */
export function doi() {
  if (!lop || lop.dataset.hoi !== '1') { if (lop) goBo(); return Promise.resolve(); }
  return new Promise(res => { doiMo = res; });
}

/* ---------------- bàn phím số ---------------- */
function dungPad() {
  const pad = lop.querySelector('[data-pad]');
  pad.innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, 'x'].map(k =>
    k === '' ? '<span></span>'
    : k === 'x' ? '<button type="button" class="lock-key xoa" data-key="x" aria-label="Xoá">⌫</button>'
    : `<button type="button" class="lock-key" data-key="${k}">${k}</button>`).join('');
  pad.querySelectorAll('[data-key]').forEach(b => b.addEventListener('click', () => go(b.dataset.key)));

  lop.querySelector('[data-quen]').addEventListener('click', hoiQuen);
  const fb = lop.querySelector('[data-faceid]');
  if (coFaceId() && coHoTro()) {
    fb.hidden = false;
    fb.addEventListener('click', () => thuFaceId(true));
  }
}

function veDots() {
  const d = lop?.querySelector('[data-dots]');
  if (!d) return;
  d.innerHTML = Array.from({ length: DO_DAI_PIN },
    (_, i) => `<i class="${i < dangGo.length ? 'day' : ''}"></i>`).join('');
}

function bao(msg, loi = false) {
  const s = lop?.querySelector('[data-sub]');
  if (!s) return;
  s.textContent = msg;
  s.classList.toggle('loi', loi);
}

async function go(k) {
  if (!lop) return;
  const cho = conChoBaoLau();
  if (cho > 0) { demNguoc(); return; }

  if (k === 'x') { dangGo = dangGo.slice(0, -1); veDots(); return; }
  if (dangGo.length >= DO_DAI_PIN) return;
  dangGo += String(k);
  veDots();
  if (navigator.vibrate) navigator.vibrate(5);
  if (dangGo.length < DO_DAI_PIN) return;

  const pin = dangGo;
  dangGo = '';
  bao('Đang kiểm tra…');
  if (await thuPin(pin)) { xoaSai(); goBo(); return; }

  veDots();
  const choToi = phatSai();
  lop.querySelector('.lock-box')?.animate(
    [{ transform: 'translateX(0)' }, { transform: 'translateX(-9px)' },
     { transform: 'translateX(9px)' }, { transform: 'translateX(0)' }], { duration: 260 });
  if (navigator.vibrate) navigator.vibrate([30, 60, 30]);
  if (choToi > Date.now()) demNguoc();
  else bao('Mã PIN không đúng', true);
}

function demNguoc() {
  const con = conChoBaoLau();
  if (con <= 0) { bao('Nhập mã PIN để mở'); return; }
  const giay = Math.ceil(con / 1000);
  bao(giay > 60 ? `Sai nhiều lần — thử lại sau ${Math.ceil(giay / 60)} phút`
                : `Sai nhiều lần — thử lại sau ${giay} giây`, true);
  setTimeout(demNguoc, 1000);
}

/* ---------------- Face ID ---------------- */
async function thuFaceId(doNguoiBam) {
  if (!coFaceId()) return false;
  try {
    bao('Đang chờ Face ID…');
    if (await moBangFaceId()) { xoaSai(); goBo(); return true; }
    bao('Nhập mã PIN để mở');
  } catch (err) {
    /* Người dùng bấm Huỷ, hoặc Safari đòi phải có thao tác tay trước.
       Cả hai đều không phải lỗi — cứ để họ gõ mã PIN. */
    bao(doNguoiBam ? 'Face ID chưa nhận — dùng mã PIN nhé' : 'Nhập mã PIN để mở',
        doNguoiBam);
  }
  return false;
}

/* Thử tự bật Face ID một lần khi vừa khoá. Có máy cho phép, có máy đòi
   phải chạm trước — nên vẫn luôn có nút bấm tay ở dưới. */
function thuFaceIdTuDong() {
  if (!coFaceId() || conChoBaoLau() > 0) return;
  setTimeout(() => { if (lop) thuFaceId(false); }, 350);
}

function hoiQuen() {
  bao('Không có đường tắt: xoá dữ liệu trang web rồi khôi phục từ Google.', true);
  const s = lop?.querySelector('[data-sub]');
  if (s) s.style.lineHeight = '1.5';
}
