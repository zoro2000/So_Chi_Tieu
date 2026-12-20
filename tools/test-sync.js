/* ============================================================
   test-sync.js — kiểm thử toàn bộ vòng đời dữ liệu với Google:

     Phím tắt ─► hộp thư ─► app tự ghi ─► đẩy sao lưu lên
     xoá giao dịch ─► đồng bộ ─► không sống lại
     mất sạch máy ─► khôi phục ─► đủ như cũ

   Dùng tools/mock-sync.js thay cho Apps Script (giao thức y hệt).
   Chạy:  node tools/test-sync.js
   ============================================================ */

import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB_PORT = 8107;
const SYNC_PORT = 8111;
const TOKEN = 'token-thu-nghiem-123456789';
const SYNC_URL = `http://127.0.0.1:${SYNC_PORT}/exec`;

let pass = 0; const problems = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { problems.push(name); console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
};

/** gọi máy chủ giả giống hệt cách Phím tắt iOS gọi */
async function callSync(payload) {
  const r = await fetch(SYNC_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: TOKEN, ...payload }),
  });
  return r.json();
}

const web = spawn(process.execPath, [resolve(ROOT, 'tools/serve.js'), String(WEB_PORT)], { stdio: 'ignore' });
const mock = spawn(process.execPath, [resolve(ROOT, 'tools/mock-sync.js'), String(SYNC_PORT), TOKEN], { stdio: 'ignore' });
const stopAll = () => { web.kill(); mock.kill(); };

const SMS_1 = 'VCB: SD TK 0071000123456 -250,000VND luc 18-12-2026 12:04. SD 4,812,000VND. Ref 073821.ND CHUYEN TIEN AN TRUA CONG TY';
const SMS_2 = 'MBBank|TK 0901234567|GD: -1,850,000VND 18/12/26 09:12|So du: 12,044,500VND|ND: THANH TOAN TIEN DIEN THANG 12 EVN';
const SMS_3 = 'ACB: TK 123456789 -2,000,000VND 16/12/2026 15:00. SD 3,000,000VND. ND: CK';

let B;
try {
  await sleep(1500);

  /* ---------- máy chủ giả sống chưa ---------- */
  console.log('\n── máy chủ giả (thay cho Apps Script) ──');
  const p0 = await callSync({ action: 'ping' });
  ok('ping được', p0.ok === true, JSON.stringify(p0));
  const bad = await fetch(SYNC_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'sai', action: 'ping' }),
  }).then(r => r.json());
  ok('token sai thì bị từ chối', bad.ok === false);

  /* ---------- mở app, bật đồng bộ ---------- */
  B = await launch({ port: 9301, profile: 'sync' });
  await B.go(`http://localhost:${WEB_PORT}/`);
  ok('app khởi động', await B.ev('!!window.__app'));

  await B.ev(`window.__app.store.savePrefs({ sync: { url: ${JSON.stringify(SYNC_URL)}, token: ${JSON.stringify(TOKEN)}, auto: true }, autoSaveConfident: true })`);
  ok('app nhận cấu hình đồng bộ', await B.ev('window.__app.sync.isOn()'));
  const ping = await B.ev('window.__app.sync.ping()');
  ok('app ping tới "Google" được (CORS ổn)', ping.ok === true, JSON.stringify(ping));

  /* ---------- Phím tắt gửi biên lai vào hộp thư ---------- */
  console.log('\n── phím tắt gửi biên lai ──');
  const i1 = await callSync({ action: 'inbox', text: SMS_1, src: 'shortcut' });
  const i2 = await callSync({ action: 'inbox', text: SMS_2, src: 'shortcut' });
  const i3 = await callSync({ action: 'inbox', text: SMS_3, src: 'shortcut' });
  ok('3 biên lai vào hộp thư', i1.ok && i2.ok && i3.ok);
  ok('hộp thư báo 3 mục đang chờ', (await callSync({ action: 'ping' })).inboxCho === 3);

  /* ---------- app kéo về và tự ghi ---------- */
  const run = await B.ev('window.__app.runSync({ silent: false })');
  ok('app nhận đủ 3 giao dịch', run?.ingested?.saved === 3, JSON.stringify(run?.ingested));
  ok('2 khoản đọc rõ được tự phân loại', run?.ingested?.needCategory === 1, JSON.stringify(run?.ingested));

  const state = await B.ev(`(async()=>{const S=window.__app.store; const all=await S.allTx();
      const f=all.find(t=>t.amount===250000), d=all.find(t=>t.amount===1850000), c=all.find(t=>t.amount===2000000);
      return { n: all.length,
        anTrua: f ? S.catName(f.categoryId) : null,
        tienDien: d ? S.catName(d.categoryId) : null,
        ckChuaRo: c ? c.categoryId : 'KHONG_CO',
        nguon: f ? f.source : null };})()`);
  ok('số tiền đọc đúng, không lấy nhầm số dư', state.n === 3, JSON.stringify(state));
  ok('"an trua" vào hạng mục Ăn uống', state.anTrua === 'Ăn uống', String(state.anTrua));
  ok('"tien dien" vào Điện nước & Internet', /Điện nước/.test(state.tienDien || ''), String(state.tienDien));
  ok('"CK" để trống hạng mục chờ hỏi', state.ckChuaRo === null, String(state.ckChuaRo));
  ok('ghi nhận nguồn là phím tắt', state.nguon === 'shortcut');

  ok('hộp thư đã được đánh dấu xong', (await callSync({ action: 'ping' })).inboxCho === 0);
  ok('không nhận lại khi đồng bộ lần hai',
    (await B.ev('window.__app.runSync({ silent: true })'))?.ingested == null);

  /* ---------- nút làm mới / vuốt xuống ---------- */
  console.log('\n── làm mới theo yêu cầu ──');
  const SMS_MOI = 'TCB: TK 1903 -89,000VND luc 19-12-2026 12:40. ND: ca phe sang voi khach';
  ok('phím tắt gửi biên lai mới vào hộp thư',
     (await callSync({ action: 'inbox', text: SMS_MOI, src: 'shortcut' })).ok === true);

  // Không chờ hết hãm 45 giây: người dùng bấm làm mới là phải lấy về ngay.
  const lm = await B.ev('window.__app.lamMoi()');
  ok('lamMoi() chạy trọn vẹn', lm === 'xong', String(lm));
  const sauLM = await B.ev(`(async()=>{const S=window.__app.store; const all=await S.allTx();
      const t=all.find(x=>x.amount===89000);
      return { n: all.length, co: !!t, hm: t ? S.catName(t.categoryId) : null };})()`);
  ok('làm mới kéo được biên lai mới về ngay', sauLM.co === true, JSON.stringify(sauLM));
  ok('biên lai mới vào đúng hạng mục Ăn uống', sauLM.hm === 'Ăn uống', String(sauLM.hm));
  ok('hộp thư đã sạch sau khi làm mới', (await callSync({ action: 'ping' })).inboxCho === 0);
  ok('làm mới lần nữa không tạo bản trùng',
     (await B.ev('window.__app.lamMoi()')) === 'xong'
     && (await B.ev('(async()=>(await window.__app.store.allTx()).length)()')) === sauLM.n);

  // dọn lại cho các phép thử phía sau vẫn tính trên 3 giao dịch
  await B.ev(`(async()=>{const S=window.__app.store; const all=await S.allTx();
      const t=all.find(x=>x.amount===89000); if (t) await S.deleteTx(t.id);})()`);
  ok('dọn xong, sổ về lại 3 giao dịch',
     (await B.ev('(async()=>(await window.__app.store.allTx()).length)()')) === 3);

  /* ---------- sao lưu đã lên "Drive" ---------- */
  console.log('\n── sao lưu lên Drive ──');
  await B.ev('window.__app.sync.push()');
  const pulled = await callSync({ action: 'pull' });
  ok('bản sao lưu có đủ 3 giao dịch', pulled.data?.transactions?.length === 3, String(pulled.data?.transactions?.length));
  ok('bản sao lưu không chứa URL/mã đồng bộ', pulled.data?.settings?.sync === undefined);

  /* ---------- xoá rồi đồng bộ: không được sống lại ---------- */
  console.log('\n── xoá giao dịch ──');
  await B.ev(`(async()=>{const S=window.__app.store; const all=await S.allTx();
      await S.deleteTx(all.find(t=>t.amount===250000).id);})()`);
  await B.ev('window.__app.sync.push()');
  await B.ev('window.__app.runSync({ silent: true })');
  const afterDel = await B.ev('(async()=>(await window.__app.store.allTx()).length)()');
  ok('xoá xong còn 2 giao dịch', afterDel === 2, String(afterDel));
  ok('đồng bộ không làm nó sống lại', afterDel === 2);

  /* ---------- xoá hàng ngay trong Google Sheet ---------- */
  console.log('\n── xoá hàng trong Google Sheet ──');
  const goc = await B.ev('(async()=>(await window.__app.store.allTx()).map(t=>t.id))()');
  const mau = await B.ev(`(async()=>{const S=window.__app.store; const ids=[];
      for (let i=0;i<10;i++) ids.push((await S.addTx({amount:(i+1)*10000,direction:'out',
        ts:Date.now()-i*86400000,content:'MAU '+i,categoryId:'c_food',source:'manual'})).id);
      return ids;})()`);
  await B.ev('window.__app.sync.push()');
  ok('đã dựng sổ 12 giao dịch để thử',
     (await B.ev('(async()=>(await window.__app.store.allTx()).length)()')) === 12);

  // người dùng xoá 2 hàng trong bảng tính
  const hai = mau.slice(0, 2);
  ok('bảng tính còn 10 hàng',
     (await callSync({ action: '__xoaHang', ids: hai })).mirrorRows === 10);

  const r2 = await B.ev('window.__app.runSync({ silent: true })');
  ok('app xoá theo đúng 2 giao dịch', r2?.removed === 2, JSON.stringify({ removed: r2?.removed }));
  ok('sổ còn 10 giao dịch', (await B.ev('(async()=>(await window.__app.store.allTx()).length)()')) === 10);
  ok('bản sao lưu cũng còn 10', (await callSync({ action: 'ping' })).giaoDichDaLuu === 10);
  ok('đồng bộ lại không xoá thêm',
     (await B.ev('window.__app.runSync({ silent: true })'))?.removed === 0);
  ok('khoản đã xoá không mọc lại', await B.ev(`(async()=>{
      const all = await window.__app.store.allTx();
      return !all.some(t => ${JSON.stringify(hai)}.includes(t.id));})()`));

  /* ---------- chốt an toàn ---------- */
  console.log('\n── chốt an toàn ──');
  /* Xoá sạch cả bảng: phải ĐƯỢC BÁO LÊN (trước đây bị lờ đi, nên app đẩy lên
     lại và bảng tự đầy trở lại — "xoá hết" là thao tác duy nhất vô tác dụng),
     nhưng chạy ngầm thì không tự xoá theo, phải chờ người dùng xác nhận. */
  await callSync({ action: '__xoaSach' });
  ok('bảng tính trống được báo là đã xoá hết',
     (await B.ev('window.__app.sync.pull()'))?.deleted?.mirrorEmpty === true);
  const rEmpty = await B.ev('window.__app.runSync({ silent: true })');
  ok('chạy ngầm thì chưa xoá vội', rEmpty?.removed === 0, JSON.stringify({ removed: rEmpty?.removed }));
  ok('sổ vẫn còn 10 giao dịch', (await B.ev('(async()=>(await window.__app.store.allTx()).length)()')) === 10);
  ok('và KHÔNG đẩy lên — bảng tính vẫn trống, không tự đầy lại',
     rEmpty?.held === true && (await callSync({ action: 'ping' })).giaoDichDaLuu === 10
     && (await B.ev('window.__app.sync.pull()'))?.deleted?.ids?.length === 10,
     JSON.stringify({ held: rEmpty?.held }));

  await B.ev('window.__app.sync.push()');            // dựng lại bản chiếu
  const tam = mau.slice(2);                          // 8 dòng mẫu còn lại
  await callSync({ action: '__xoaHang', ids: tam });
  const rMany = await B.ev('window.__app.runSync({ silent: true })');
  ok('mất 8/10 dòng thì chạy ngầm KHÔNG tự xoá', rMany?.removed === 0, JSON.stringify({ removed: rMany?.removed }));
  ok('sổ vẫn nguyên 10 giao dịch', (await B.ev('(async()=>(await window.__app.store.allTx()).length)()')) === 10);
  ok('hoãn đẩy lên, không ghi đè bảng tính', rMany?.held === true, JSON.stringify({ held: rMany?.held }));
  ok('vẫn báo lại ở lần sau, không bỏ quên',
     (await B.ev('window.__app.sync.pull()'))?.deleted?.ids?.length === 8);

  // dọn 10 dòng mẫu, trả sổ về đúng 2 giao dịch gốc
  await B.ev(`(async()=>{const S=window.__app.store;
      for (const id of ${JSON.stringify(mau)}) await S.deleteTx(id).catch(()=>{});})()`);
  await B.ev('window.__app.sync.push()');
  ok('dọn xong còn đúng 2 giao dịch gốc', await B.ev(`(async()=>{
      const all = await window.__app.store.allTx();
      return all.length === 2 && all.every(t => ${JSON.stringify(goc)}.includes(t.id));})()`));

  /* ---------- mất sạch dữ liệu rồi khôi phục ---------- */
  console.log('\n── mất máy → khôi phục ──');
  await B.ev(`(async()=>{const db = await import('./js/db.js'); await db.wipe();
      window.__app.store.state.txCache.clear(); await window.__app.store.init();})()`);
  const wiped = await B.ev('(async()=>(await window.__app.store.allTx()).length)()');
  ok('đã xoá sạch dữ liệu trên máy', wiped === 0);

  await B.ev(`window.__app.store.savePrefs({ sync: { url: ${JSON.stringify(SYNC_URL)}, token: ${JSON.stringify(TOKEN)}, auto: true } })`);
  const restored = await B.ev(`(async()=>{const S=window.__app.store;
      const r = await window.__app.sync.pull();
      const rep = await S.mergeRemote(r.data);
      const all = await S.allTx();
      return { rep, n: all.length, ten: all.map(t => S.catName(t.categoryId)).sort() };})()`);
  ok('khôi phục đủ 2 giao dịch còn lại', restored.n === 2, JSON.stringify(restored));
  ok('khoản đã xoá không trở về', !restored.ten.includes('Ăn uống'), JSON.stringify(restored.ten));
  ok('hạng mục cũng về theo', restored.ten.some(x => /Điện nước/.test(x)), JSON.stringify(restored.ten));

  /* ---------- "Xoá toàn bộ dữ liệu" trong app phải sống sót qua đồng bộ ---------- */
  console.log('\n── xoá sạch từ trong app ──');
  /* Xoá trắng kho mà không để lại bia mộ thì vô nghĩa khi đã bật đồng bộ:
     syncNow kéo về TRƯỚC khi đẩy lên, nên cả bản sao lưu được nhập ngược lại. */
  await B.ev(`(async()=>{const S=window.__app.store;
      for (let i=0;i<4;i++) await S.addTx({amount:(i+1)*5000,direction:'expense',
        ts:Date.now()-i*36e5,content:'Xoa thu '+i,categoryId:'c_food',source:'manual'});
      await S.learnRule('CK karaoke voi ban be', 'c_fun');})()`);
  await B.ev('window.__app.sync.push()');
  const truocWipe = await B.ev('(async()=>(await window.__app.store.allTx()).length)()');
  ok('đã dựng sổ và đẩy lên trước khi xoá', truocWipe === 6, String(truocWipe));
  ok('luật tự học cũng lên Google',
     (await B.ev('window.__app.sync.pull()'))?.data?.rules?.length >= 1);

  const sauWipe = await B.ev(`(async()=>{const S=window.__app.store;
      const bao = await S.wipeAll();
      return { bao, n: (await S.allTx()).length, luat: S.state.rules.length,
               hangMuc: S.state.categories.length };})()`);
  ok('wipeAll xoá hết giao dịch trên máy', sauWipe.n === 0, JSON.stringify(sauWipe));
  ok('wipeAll xoá cả luật tự học', sauWipe.luat === 0, JSON.stringify(sauWipe));
  ok('nhưng GIỮ hạng mục mặc định để app còn dùng được', sauWipe.hangMuc >= 25, JSON.stringify(sauWipe));
  ok('giữ nguyên cấu hình đồng bộ', await B.ev('window.__app.sync.isOn()'));

  /* Chỗ hiểm: KHÔNG đẩy lên ngay (mất mạng, hoặc app bị đóng trước khi đẩy).
     syncNow kéo về TRƯỚC khi đẩy lên, nên lúc này bản sao lưu trên Google vẫn
     còn nguyên 6 giao dịch. Không có bia mộ thì cả 6 được coi là "bản ghi mới"
     và nhập ngược vào sổ — nút "Xoá toàn bộ dữ liệu" thành ra vô tác dụng. */
  ok('bản sao lưu trên Google vẫn còn nguyên, chưa đẩy gì lên',
     (await callSync({ action: 'ping' })).giaoDichDaLuu === 6);

  const sauDongBo = await B.ev('window.__app.runSync({ silent: true })');
  ok('đồng bộ lại KHÔNG kéo dữ liệu cũ về', sauDongBo?.error == null
     && (await B.ev('(async()=>(await window.__app.store.allTx()).length)()')) === 0,
     JSON.stringify(sauDongBo));
  ok('luật tự học cũng không sống lại',
     (await B.ev('window.__app.store.state.rules.length')) === 0);
  ok('và lần đẩy ngay sau đó dọn luôn bản sao lưu',
     (await callSync({ action: 'ping' })).giaoDichDaLuu === 0);

  /* Bia mộ của luật không được chặn vĩnh viễn: dạy lại thì phải nhận. */
  await B.ev(`window.__app.store.learnRule('CK karaoke voi ban be', 'c_fun')`);
  ok('dạy lại luật cũ thì vẫn nhận', (await B.ev('window.__app.store.state.rules.length')) === 1);
  await B.ev(`(async()=>{const S=window.__app.store;
      for (const r of [...S.state.rules]) await S.deleteRule(r.id);})()`);

  /* ---------- chống trùng ở hộp thư ---------- */
  console.log('\n── phím tắt bắn hai lần ──');
  const LAP = 'ACB: TK 999 -77,000VND 19/12/2026 08:30. SD 1,000,000VND. ND CA PHE SANG';
  const d1 = await callSync({ action: 'inbox', text: LAP, src: 'shortcut' });
  const d2 = await callSync({ action: 'inbox', text: LAP, src: 'shortcut' });
  ok('lần đầu được ghi nhận', d1.trung === false && !!d1.id, JSON.stringify(d1));
  ok('lần hai bị nhận ra là trùng', d2.trung === true && d2.id === d1.id, JSON.stringify(d2));
  ok('hộp thư chỉ có 1 mục chờ', (await callSync({ action: 'ping' })).inboxCho === 1);
  ok('văn bản khác thì vẫn vào bình thường',
     (await callSync({ action: 'inbox', text: LAP + ' x', src: 'shortcut' })).trung === false);
  await B.ev('window.__app.runSync({ silent: true })');
  await callSync({ action: '__xoaSach' });   // bỏ bản chiếu để khỏi nhiễu phần sau
  await B.ev('window.__app.sync.push()');

  /* ---------- chốt chống teo của Apps Script ---------- */
  console.log('\n── chốt chống ghi đè khi sổ teo ──');
  await B.ev(`(async()=>{const S=window.__app.store;
      for (let i=0;i<25;i++) await S.addTx({amount:(i+1)*1000,direction:'out',
        ts:Date.now()-i*3600000,content:'T'+i,categoryId:'c_food',source:'manual'});})()`);
  await B.ev('window.__app.sync.push()');
  const truoc = (await callSync({ action: 'ping' })).giaoDichDaLuu;
  ok('đã sao lưu trên 20 giao dịch', truoc >= 25, String(truoc));

  // xoá sạch sổ trên máy rồi thử đẩy lên -> phải bị chặn
  await B.ev(`(async()=>{const S=window.__app.store; const all=await S.allTx();
      for (const t of all.slice(3)) await S.deleteTx(t.id);})()`);
  const chan = await B.ev(`window.__app.sync.push().then(()=>({chan:false}),
      e=>({chan:true, code:e.code, moi:e.info?.moi, cu:e.info?.cu}))`);
  ok('Google từ chối ghi đè', chan.chan === true && chan.code === 'SHRINK', JSON.stringify(chan));
  ok('bản sao lưu chưa bị đụng tới', (await callSync({ action: 'ping' })).giaoDichDaLuu === truoc);
  ok('báo rõ số liệu hai bên', chan.moi === 3 && chan.cu === truoc, JSON.stringify(chan));

  // gửi lại kèm force -> ghi đè được, không phải sửa script bằng tay
  await B.ev('window.__app.sync.push(true)');
  ok('gửi lại kèm force thì ghi đè được', (await callSync({ action: 'ping' })).giaoDichDaLuu === 3);

  // chạy ngầm gặp chốt này thì im lặng bỏ qua, không ném lỗi
  await B.ev(`(async()=>{const S=window.__app.store;
      for (let i=0;i<25;i++) await S.addTx({amount:(i+1)*1000,direction:'out',
        ts:Date.now()-i*3600000,content:'U'+i,categoryId:'c_food',source:'manual'});})()`);
  await B.ev('window.__app.sync.push()');
  await B.ev(`(async()=>{const S=window.__app.store; const all=await S.allTx();
      for (const t of all.slice(2)) await S.deleteTx(t.id);})()`);
  const ngam = await B.ev('window.__app.sync.syncNow({ silent: true })');
  ok('chạy ngầm không ném lỗi ra ngoài', !!ngam && ngam.pushed === false, JSON.stringify(ngam));
  ok('app vẫn chạy bình thường sau đó',
     (await B.ev('(async()=>(await window.__app.store.allTx()).length)()')) === 2);

  /* ---------- người dùng xoá sạch bảng rồi bấm đồng ý ---------- */
  console.log('\n── xoá sạch bảng tính, có mặt người dùng ──');
  await B.ev('window.__app.sync.push(true)');        // dựng lại bản chiếu 2 dòng
  await callSync({ action: '__xoaSach' });
  const hoiXoa = await B.ev(`(async()=>{
      const p = window.__app.runSync({ silent: false });
      await new Promise(r => setTimeout(r, 800));
      const sh = document.querySelector('.sheet');
      const tieuDe = sh?.querySelector('h2')?.textContent || '';
      const loi = sh?.querySelector('p')?.textContent || '';
      sh?.querySelector('[data-ok]')?.click();
      const r = await p;
      return { hoi: !!sh, tieuDe, loi, removed: r?.removed };
    })()`);
  ok('app HỎI trước khi xoá theo', hoiXoa.hoi === true, JSON.stringify(hoiXoa));
  ok('nói rõ tab GiaoDich đang trống', /trống/i.test(hoiXoa.loi), hoiXoa.loi);
  ok('bấm đồng ý thì xoá đúng 2 giao dịch', hoiXoa.removed === 2, JSON.stringify(hoiXoa));
  ok('sổ trên máy đã sạch',
     (await B.ev('(async()=>(await window.__app.store.allTx()).length)()')) === 0);
  ok('bản sao lưu trên Google cũng sạch theo',
     (await callSync({ action: 'ping' })).giaoDichDaLuu === 0);
  ok('đồng bộ lại không dựng lại gì',
     (await B.ev('window.__app.runSync({ silent: true })'))?.merged?.txAdded === 0);

  /* ---------- ① làm mới nhẹ: không tải cả cuốn sổ ---------- */
  console.log('\n── làm mới nhẹ (chỉ hộp thư) ──');
  const demCall = async (reset = false) => (await callSync({ action: '__dem', reset })).dem;

  // dựng lại một ít dữ liệu rồi chốt mốc bằng một lần đẩy
  await B.ev(`(async()=>{const S=window.__app.store;
      const now = Date.now();
      for (let i = 0; i < 4; i++) await S.addTx({ amount: 60000 + i*1000, direction:'expense',
        categoryId:'c_food', ts: now - i*86400000, note:'nhe '+i, source:'manual' });})()`);
  await B.ev('window.__app.sync.push(true)');
  await demCall(true);

  const lm1 = await B.ev('window.__app.lamMoi()');
  const dem1 = await demCall(true);
  ok('làm mới khi không có gì mới vẫn chạy xong', lm1 === 'xong', String(lm1));
  ok('chỉ hỏi hộp thư, KHÔNG tải bản sao lưu', (dem1.pull || 0) === 0, JSON.stringify(dem1));
  ok('đúng một lần gọi pullInbox', dem1.pullInbox === 1, JSON.stringify(dem1));
  ok('không đẩy lại khi chẳng có gì đổi', (dem1.push || 0) === 0, JSON.stringify(dem1));

  // có biên lai mới -> vẫn về được, và vẫn không phải tải cả sổ
  await callSync({ action: 'inbox', text: 'VCB: SD TK 0071 -45,000VND luc 19-12-2026 08:10. ND GUI XE', src: 'shortcut' });
  const lm2 = await B.ev('window.__app.lamMoi()');
  await sleep(2600);                       // chờ schedulePush(1500) chạy xong
  const dem2 = await demCall(true);
  const co45 = await B.ev(`(async()=>(await window.__app.store.allTx()).some(t=>t.amount===45000))()`);
  ok('biên lai mới về tới sổ', lm2 === 'xong' && co45 === true, String(lm2));
  ok('lấy biên lai mới cũng không tải cả cuốn sổ', (dem2.pull || 0) === 0, JSON.stringify(dem2));
  ok('có đẩy lên để lưu biên lai mới', (dem2.push || 0) >= 1, JSON.stringify(dem2));

  /* ---------- đánh dấu ngầm: màn hình không đứng chờ ---------- */
  console.log('\n── đánh dấu "đã xử lý" không được chặn màn hình ──');
  await callSync({ action: '__chamAck', ms: 2000 });   // Google trả lời ack sau 2 giây
  await callSync({ action: 'inbox', src: 'shortcut',
    text: 'VCB: SD TK 0071 -72,000VND luc 19-12-2026 10:00. ND AN TRUA' });

  const t0 = Date.now();
  const lmNhanh = await B.ev('window.__app.lamMoi()');
  const doGiay = Date.now() - t0;
  const co72 = await B.ev(`(async()=>(await window.__app.store.allTx()).some(t=>t.amount===72000))()`);
  ok(`làm mới xong sau ${doGiay}ms, không chờ lệnh đánh dấu chậm 2000ms`,
     lmNhanh === 'xong' && doGiay < 1200, `${doGiay}ms`);
  ok('số tiền đã vào sổ ngay lúc đó', co72 === true);

  /* Bấm ↻ lần nữa trong lúc Sheet chưa kịp đánh dấu: Google vẫn trả về đúng
     dòng ấy. App phải tự nhớ là đã xử lý rồi, không được bóc tách lần nữa. */
  await B.ev('window.__app.lamMoi()');
  const so72 = await B.ev(`(async()=>(await window.__app.store.allTx()).filter(t=>t.amount===72000).length)()`);
  ok('bấm làm mới lại lúc đang đánh dấu không ghi thành hai lần', so72 === 1, `${so72} giao dịch 72.000`);

  await sleep(2600);                                   // chờ ack chậm xong hẳn
  ok('rốt cuộc Google vẫn được đánh dấu',
     ((await callSync({ action: 'pullInbox' })).inbox || []).length === 0);
  ok('hàng chờ đánh dấu đã rỗng', (await B.ev('window.__app.sync.dangChoAck()')) === 0);

  /* Đánh dấu hỏng giữa chừng thì phải nhớ mà thử lại, không thì dòng đó nằm
     mãi ở trạng thái 'moi' và lần nào mở app cũng bị lấy về lại. */
  await callSync({ action: '__chamAck', ms: 0 });
  await callSync({ action: '__ackLoi', on: true });
  await callSync({ action: 'inbox', src: 'shortcut',
    text: 'VCB: SD TK 0071 -88,000VND luc 19-12-2026 11:00. ND CA PHE' });
  await B.ev('window.__app.lamMoi()');
  await sleep(400);
  ok('đánh dấu hỏng thì giữ lại trong hàng chờ',
     (await B.ev('window.__app.sync.dangChoAck()')) > 0);
  ok('nhưng giao dịch vẫn vào sổ bình thường',
     await B.ev(`(async()=>(await window.__app.store.allTx()).some(t=>t.amount===88000))()`));

  await callSync({ action: '__ackLoi', on: false });
  await B.ev('window.__app.lamMoi()');                 // lượt sau tự thử lại
  await sleep(600);
  ok('mạng tốt trở lại thì tự đánh dấu bù', (await B.ev('window.__app.sync.dangChoAck()')) === 0);
  ok('và hộp thư sạch', ((await callSync({ action: 'pullInbox' })).inbox || []).length === 0);
  await sleep(2200);                                   // để schedulePush chạy nốt

  /* ---------- ① vẫn phải phát hiện thay đổi phía Google ---------- */
  console.log('\n── nhẹ nhưng không bỏ sót ──');
  const idXoa = await B.ev(`(async()=>{const all=await window.__app.store.allTx();
      return all.find(t=>t.amount===45000).id;})()`);
  await callSync({ action: '__xoaHang', ids: [idXoa] });
  await demCall(true);
  await B.ev('window.__app.lamMoi()');
  const dem3 = await demCall(true);
  const con45 = await B.ev(`(async()=>(await window.__app.store.allTx()).some(t=>t.amount===45000))()`);
  ok('xoá hàng trong Sheet thì tự chuyển sang đối chiếu đầy đủ', (dem3.pull || 0) >= 1, JSON.stringify(dem3));
  ok('và giao dịch bị xoá theo', con45 === false);

  await B.ev('window.__app.sync.push(true)');
  await callSync({ action: '__doiBackup' });
  await demCall(true);
  await B.ev('window.__app.lamMoi()');
  const dem4 = await demCall(true);
  ok('máy khác ghi bản sao lưu thì cũng đối chiếu đầy đủ', (dem4.pull || 0) >= 1, JSON.stringify(dem4));

  /* ---------- app mới + script cũ: không được hỏng ---------- */
  console.log('\n── app mới gặp Apps Script bản cũ ──');
  await B.ev('location.reload()'); await sleep(2500);
  await B.ev(`new Promise(r => { const t = setInterval(() => {
      if (window.__app?.store?.state?.ready) { clearInterval(t); r(1); } }, 100); })`);
  await callSync({ action: '__scriptCu', on: true });
  await callSync({ action: 'inbox', text: 'VCB: SD TK 0071 -31,000VND luc 19-12-2026 09:00. ND GUI XE CU', src: 'shortcut' });
  const lmCu = await B.ev('window.__app.lamMoi()');
  ok('nút ↻ vẫn chạy với script bản cũ', lmCu === 'xong', String(lmCu));
  ok('vẫn lấy được biên lai mới qua đường cũ',
     await B.ev(`(async()=>(await window.__app.store.allTx()).some(t=>t.amount===31000))()`));
  ok('app ghi nhận là đang dùng script cũ', (await B.ev('window.__app.sync.dungScriptCu()')) === true);
  await callSync({ action: '__scriptCu', on: false });
  await B.ev('location.reload()'); await sleep(2500);
  await B.ev(`new Promise(r => { const t = setInterval(() => {
      if (window.__app?.store?.state?.ready) { clearInterval(t); r(1); } }, 100); })`);
  await demCall(true);
  await B.ev('window.__app.lamMoi()');
  const demLai = await demCall(true);
  ok('triển khai lại script thì tự dùng lại đường nhẹ', (demLai.pullInbox || 0) >= 1, JSON.stringify(demLai));

  /* ---------- ② tab GiaoDich chỉ chiếu 12 tháng gần nhất ---------- */
  console.log('\n── cửa sổ 12 tháng của tab GiaoDich ──');
  const cu = await B.ev(`(async()=>{const S=window.__app.store;
      const t = await S.addTx({ amount: 777000, direction:'expense', categoryId:'c_food',
        ts: Date.now() - 800*86400000, note:'giao dich hai nam truoc', source:'manual' });
      return t?.id || (await S.allTx()).find(x=>x.amount===777000).id;})()`);
  const pushRes = await B.ev('window.__app.sync.push(true)');
  const tongSo = await B.ev('(async()=>(await window.__app.store.allTx()).length)()');
  ok('giao dịch cũ KHÔNG được chiếu vào tab', pushRes.mirrored === tongSo - 1,
     `chiếu ${pushRes.mirrored} / sổ ${tongSo}`);
  ok('bản sao lưu vẫn giữ đủ giao dịch cũ',
     (await callSync({ action: 'pull' })).data.transactions.length === tongSo);

  // Cái bẫy: vắng mặt trong bảng chiếu KHÔNG được hiểu là đã bị xoá.
  const sauCuaSo = await callSync({ action: 'pull' });
  ok('giao dịch ngoài cửa sổ không bị coi là đã xoá',
     (sauCuaSo.deleted?.ids || []).length === 0, JSON.stringify(sauCuaSo.deleted));
  ok('chỉ đối chiếu phần trong cửa sổ', sauCuaSo.deleted.backupRows === tongSo - 1,
     JSON.stringify(sauCuaSo.deleted));

  await B.ev('window.__app.runSync({ silent: true })');
  const conCu = await B.ev(`(async()=>(await window.__app.store.allTx()).some(t=>t.id===${JSON.stringify(cu)}))()`);
  ok('đồng bộ đầy đủ KHÔNG xoá mất giao dịch cũ', conCu === true);

  /* ---------- xoá rồi hoàn tác: đồng bộ không được giết lại ---------- */
  console.log('\n── hoàn tác sau khi xoá ──');
  const idHT = await B.ev(`(async()=>{const S=window.__app.store;
      const t = await S.addTx({ amount: 123000, direction:'expense', categoryId:'c_food',
        ts: Date.now(), note:'thu hoan tac', source:'manual' });
      return t.id;})()`);
  await B.ev('window.__app.sync.push(true)');

  // xoá, rồi ĐẨY LÊN — tức là bia mộ đã kịp sang tới Google
  const banCu = await B.ev(`window.__app.store.deleteTx(${JSON.stringify(idHT)})`);
  // Lấy ĐÚNG mốc xoá thật. Bịa ra một mốc gần đây là vô nghĩa: cả bài kiểm
  // thử chạy trong vài giây nên mốc bịa dễ cũ hơn cả lúc tạo giao dịch, và
  // khi đó phép thử không phân biệt được đúng sai.
  const mocXoa = await B.ev(`(async()=>{const d = await window.__app.store.exportAll();
      return (d.tombstones.find(b => b.key === 'tx:${idHT}') || {}).deletedAt || 0;})()`);
  await B.ev('window.__app.sync.push(true)');
  ok('lấy được mốc xoá thật để thử', mocXoa > 0, String(mocXoa));
  ok('xoá xong thì Google cũng không còn',
     !((await callSync({ action: 'pull' })).data.transactions || []).some(t => t.id === idHT));

  // giờ mới hoàn tác
  await B.ev(`window.__app.store.khoiPhucTx(${JSON.stringify(banCu)})`);
  await B.ev('window.__app.sync.push(true)');
  ok('hoàn tác thì giao dịch có lại trên máy',
     await B.ev(`(async()=>!!(await window.__app.store.getTx(${JSON.stringify(idHT)})))()`));
  ok('và có lại cả trên Google',
     ((await callSync({ action: 'pull' })).data.transactions || []).some(t => t.id === idHT));

  /* Phép thử thật sự nằm ở đây: bia mộ cũ vẫn còn trên Google (lần xoá
     trước đã đẩy lên). Đồng bộ đầy đủ mà làm sai thứ tự so sánh thời gian
     là giao dịch chết lần thứ hai, lần này thì im lặng. */
  await B.ev('window.__app.sync.resetHash(); window.__app.runSync({ silent: true })');
  await sleep(600);
  ok('đồng bộ lại KHÔNG giết nó lần nữa',
     await B.ev(`(async()=>!!(await window.__app.store.getTx(${JSON.stringify(idHT)})))()`));

  /* Phép thử sắc hơn: bia mộ do MÁY KHÁC đẩy về sau khi mình đã hoàn tác.
     Lần đẩy của mình không xoá được nó khỏi máy kia, nên nó sẽ quay lại.
     Luật phải là: bia mộ cũ hơn lúc hoàn tác thì vô hiệu. */
  const songSotBiaMo = await B.ev(`(async()=>{
      const S = window.__app.store;
      await S.mergeRemote({ app:'so-chi-tieu', transactions: [], categories: [], rules: [],
        tombstones: [{ key:'tx:${idHT}', id:'${idHT}', kind:'tx', deletedAt: ${mocXoa} }] });
      return !!(await S.getTx('${idHT}'));
    })()`);
  ok('bia mộ cũ từ máy khác đẩy về cũng không giết được', songSotBiaMo === true);

  /* Và chiều ngược lại vẫn phải đúng: máy khác xoá SAU khi mình hoàn tác
     thì đó là ý muốn mới nhất, phải nghe theo. */
  const chetDung = await B.ev(`(async()=>{
      const S = window.__app.store;
      await S.mergeRemote({ app:'so-chi-tieu', transactions: [], categories: [], rules: [],
        tombstones: [{ key:'tx:${idHT}', id:'${idHT}', kind:'tx', deletedAt: Date.now() + 60000 }] });
      return !!(await S.getTx('${idHT}'));
    })()`);
  ok('nhưng máy khác xoá SAU khi hoàn tác thì vẫn xoá được', chetDung === false);

  // dựng lại để các phép thử dưới chạy tiếp
  await B.ev(`window.__app.store.khoiPhucTx(${JSON.stringify(banCu)})`);
  await B.ev('window.__app.sync.push(true)');

  // và sống sót cả khi mất sạch máy rồi khôi phục từ Google
  await B.ev('location.reload()'); await sleep(2500);
  await B.ev(`new Promise(r => { const t = setInterval(() => {
      if (window.__app?.store?.state?.ready) { clearInterval(t); r(1); } }, 100); })`);
  await B.ev('window.__app.runSync({ silent: true })');
  await sleep(500);
  ok('mở lại app vẫn còn',
     await B.ev(`(async()=>!!(await window.__app.store.getTx(${JSON.stringify(idHT)})))()`));

  // dọn sạch: phép thử "chịu lỗi" phía sau bắt đầu từ sổ rỗng
  await B.ev('window.__app.store.wipeAll()');
  await B.ev('window.__app.sync.push(true)');
  ok('dọn xong, sổ về rỗng',
     (await B.ev('(async()=>(await window.__app.store.allTx()).length)()')) === 0);

  /* ---------- lỗi mạng không làm hỏng app ---------- */
  console.log('\n── chịu lỗi ──');
  await B.ev(`window.__app.store.savePrefs({ sync: { url: 'https://127.0.0.1:9/exec', token: 'x', auto: true } })`);
  const failed = await B.ev('window.__app.sync.syncNow({ silent: true })');
  ok('mất mạng thì báo lỗi êm, không ném ngoại lệ', failed?.pushed === false && !!failed?.error, JSON.stringify(failed));
  ok('app vẫn hoạt động sau lỗi', (await B.ev('(async()=>(await window.__app.store.allTx()).length)()')) === 0);

  const errs = B.logs.filter(l => !/favicon|sw\.js|vibrate/i.test(l));
  ok('không có ngoại lệ JavaScript', errs.length === 0, errs.slice(0, 3).join(' | '));

} catch (err) {
  console.error('\n💥', err.message);
  problems.push('ngoại lệ: ' + err.message);
} finally {
  await B?.close();
  stopAll();
}

console.log(`\n${problems.length ? '❌' : '✅'}  ${pass} đạt${problems.length ? `, ${problems.length} lỗi:\n   - ` + problems.join('\n   - ') : ''}\n`);
process.exit(problems.length ? 1 : 0);
