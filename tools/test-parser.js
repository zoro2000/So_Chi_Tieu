/* Kiểm thử bộ phân tích: chạy `npm test` */
import { parseOne, parseAll } from '../js/parser.js';
import { guessCategory, guessForParsed, seedCategories } from '../js/categories.js';
import { parseAmount, fmtVND } from '../js/util.js';

const cats = seedCategories();
let pass = 0, fail = 0;

function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}\n      nhận: ${JSON.stringify(got)}\n      cần : ${JSON.stringify(want)}`); }
}

console.log('\n── parseAmount ──');
check('500.000', parseAmount('500.000'), 500000);
check('500,000VND', parseAmount('500,000VND'), 500000);
check('1.234.567', parseAmount('1.234.567'), 1234567);
check('1,234,567.89', parseAmount('1,234,567.89'), 1234567.89);
check('1.234.567,50', parseAmount('1.234.567,50'), 1234567.5);
check('50k', parseAmount('50k'), 50000);
check('1,5tr', parseAmount('1,5tr'), 1500000);
check('2 triệu', parseAmount('2 triệu'), 2000000);
check('85000', parseAmount('85000'), 85000);
check('-200.000đ', parseAmount('-200.000đ'), -200000);
check('12,5', parseAmount('12,5'), 12.5);

const SAMPLES = [
  {
    name: 'SMS Vietcombank',
    text: `VCB: SD TK 0071000123456 -250,000VND luc 18-12-2026 12:04. SD 4,812,000VND. Ref 073821.ND CHUYEN TIEN AN TRUA CONG TY`,
    want: { amount: 250000, direction: 'expense', cat: 'c_food', day: '2026-12-18' },
  },
  {
    name: 'SMS MB Bank (dấu |)',
    text: `MBBank|TK 0901234567|GD: -1,850,000VND 18/12/26 09:12|So du: 12,044,500VND|ND: THANH TOAN TIEN DIEN THANG 11 EVN`,
    want: { amount: 1850000, direction: 'expense', cat: 'c_utility', day: '2026-12-18' },
  },
  {
    name: 'SMS Techcombank nhận tiền',
    text: `TK 19036xxxxx8011 TAI TECHCOMBANK: +15,000,000VND luc 05/12/2026 08:30. So du: 21,350,000VND. Noi dung: CONG TY ABC TRA LUONG THANG 11`,
    want: { amount: 15000000, direction: 'income', cat: 'i_salary', day: '2026-12-05' },
  },
  {
    name: 'Ảnh chụp màn hình app (nhiều dòng)',
    text: `Chuyển tiền thành công
10:23 - 18/12/2026
Số tiền
500.000 VND
Phí giao dịch
0 VND
Đến
NGUYEN VAN AN
Vietcombank · 0071000998877
Nội dung
Mung cuoi em gai`,
    want: { amount: 500000, direction: 'expense', cat: 'c_gift', day: '2026-12-18' },
  },
  {
    name: 'Biên lai MoMo',
    text: `MoMo
Thanh toán thành công
-89.000đ
Thời gian: 17/12/2026 19:45
Mô tả: Thanh toan don hang ShopeeFood
Số dư ví: 1.240.000đ`,
    want: { amount: 89000, direction: 'expense', cat: 'c_food', day: '2026-12-17' },
  },
  {
    name: 'Không rõ hạng mục (phải hỏi người dùng)',
    text: `ACB: TK 123456789 -2,000,000VND 16/12/2026 15:00. SD 3,000,000VND. ND: CK`,
    want: { amount: 2000000, direction: 'expense', cat: null, day: '2026-12-16' },
  },
  {
    name: 'VietQR / chuyển khoản nhanh',
    text: `GIAO DỊCH THÀNH CÔNG
- 1.200.000 ₫
Tài khoản nguồn 9704 **** 1234
Người nhận: CTY TNHH BAO HIEM PRUDENTIAL
Nội dung chuyển khoản: Dong phi bao hiem nhan tho ky 4
19/12/2026 08:05:12`,
    want: { amount: 1200000, direction: 'expense', cat: 'c_insure', day: '2026-12-19' },
  },
  {
    name: 'Số dư lớn hơn số tiền — không được nhầm',
    text: `Số dư khả dụng: 98.750.000 VND
Số tiền giao dịch: 350.000 VND
Nội dung: Do xang Petrolimex`,
    want: { amount: 350000, direction: 'expense', cat: 'c_transport', day: null },
  },
];

console.log('\n── parseOne ──');
for (const s of SAMPLES) {
  const p = parseOne(s.text);
  if (!p) { fail++; console.log(`  ✗ ${s.name}: không bóc tách được`); continue; }
  const g = guessForParsed(p, cats, []);
  const day = new Date(p.ts).toISOString().slice(0, 10);
  const dayLocal = `${new Date(p.ts).getFullYear()}-${String(new Date(p.ts).getMonth() + 1).padStart(2, '0')}-${String(new Date(p.ts).getDate()).padStart(2, '0')}`;
  void day;
  const got = {
    amount: p.amount,
    direction: p.direction,
    cat: g ? g.categoryId : null,
    day: s.want.day === null ? null : dayLocal,
  };
  check(s.name, got, s.want);
  console.log(`      → ${fmtVND(p.amount)} · ${p.direction} · "${p.note}" · tin cậy ${Math.round(p.confidence * 100)}%`);
}

console.log('\n── parseAll (ảnh sao kê nhiều dòng) ──');
const stmt = `Lịch sử giao dịch tháng 12
18/12/2026  Chuyen tien an trua      -120.000 VND
17/12/2026  Tien dien thang 11       -850.000 VND
15/12/2026  CTY ABC tra luong     +15.000.000 VND
14/12/2026  Mua hang Shopee          -349.000 VND
Số dư cuối kỳ: 20.100.000 VND`;
const many = parseAll(stmt);
check('tách được 4 giao dịch', many.length, 4);
console.log('      ' + many.map(m => `${m.direction === 'income' ? '+' : '-'}${fmtVND(m.amount)}`).join('  |  '));

console.log('\n── guessCategory ──');
const G = (t, type = 'expense') => { const r = guessCategory(t, cats, [], type); return r ? r.categoryId : null; };
check('"an trua voi dong nghiep"', G('an trua voi dong nghiep'), 'c_food');
check('"Tiền điện tháng 11"', G('Tiền điện tháng 11'), 'c_utility');
check('"Mung cuoi ban"', G('Mung cuoi ban'), 'c_gift');
check('"Grab di lam"', G('Grab di lam'), 'c_transport');
check('"Hoc phi con"', G('Hoc phi con'), 'c_edu');
check('"Nap tien chung khoan DNSE"', G('Nap tien chung khoan DNSE'), 'c_invest');
check('"CK"  -> null', G('CK'), null);
check('"chuyen tien"  -> null', G('chuyen tien'), null);
check('"tra luong thang 12" (thu)', G('cong ty tra luong thang 12', 'income'), 'i_salary');

console.log('\n── luật tự học ──');
const { ruleKeyFrom } = await import('../js/categories.js');
const key = ruleKeyFrom('CK karaoke voi ban be toi nay');
check('tạo khoá luật từ nội dung', key, 'karaoke ban toi');
const learned = [{ id: 'r1', key, categoryId: 'c_fun', hits: 1 }];
check('luật khớp nội dung khác chữ', guessCategory('Chuyen tien karaoke cung ban toi mai', cats, learned, 'expense')?.categoryId, 'c_fun');
check('luật không khớp nội dung lạ', guessCategory('tien dien thang 12', cats, learned, 'expense')?.categoryId, 'c_utility');

console.log(`\n${fail === 0 ? '✅' : '❌'}  ${pass} đạt, ${fail} lỗi\n`);
process.exit(fail ? 1 : 0);
