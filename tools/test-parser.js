/* Kiểm thử bộ phân tích: chạy `npm test` */
import { parseOne, parseAll } from '../js/parser.js';
import { guessCategory, guessForParsed, seedCategories } from '../js/categories.js';
import { parseAmount, fmtVND, fmtShort } from '../js/util.js';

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

/* ---- fmtShort: chia cho một triệu, giữ tối đa 3 chữ số thập phân ----
   Bốn ca đầu là nguyên văn quy tắc người dùng đặt ra. Trước đây hàm này
   làm tròn tới 100.000đ, nên 2.251.000 và 2.349.000 — chênh 98.000đ —
   hiện ra giống hệt nhau. Không bài kiểm thử nào bắt, vì chẳng có bài
   nào chạm tới fmtShort. Giờ thì có. */
console.log('\n── fmtShort ──');
check('123.000.000 -> 123tr',     fmtShort(123000000), '123tr');
check('123.420.000 -> 123,42tr',  fmtShort(123420000), '123,42tr');
check('1.231.000 -> 1,231tr',     fmtShort(1231000),   '1,231tr');
check('1.234.567 -> 1,235tr',     fmtShort(1234567),   '1,235tr');
check('2.251.000 -> 2,251tr',     fmtShort(2251000),   '2,251tr');
// hai số chênh 98.000đ phải hiện KHÁC nhau — đây là cả lý do thay đổi
check('2.349.000 khác 2.251.000', fmtShort(2349000) !== fmtShort(2251000), true);
check('1.000.000 -> 1tr',         fmtShort(1000000),   '1tr');
check('999.999 -> 1tr',           fmtShort(999999),    '1tr');
check('999.499 -> 999N',          fmtShort(999499),    '999N');
check('980.000 -> 980N',          fmtShort(980000),    '980N');
check('500 -> 500',               fmtShort(500),       '500');
check('số âm giữ dấu',            fmtShort(-2251000),  '-2,251tr');
check('tiền tỷ không còn làm tròn thô', fmtShort(1234567000), '1.234,567tr');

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

console.log('\n── đuôi tiền tệ tiếng Việt ──');
/* 'đ' và '₫' không phải ký tự \w nên \b sau chúng không bao giờ thành lập.
   Trước khi vá, "250.000đ" chỉ lọt qua luật yếu nhất. */
for (const [t, want] of [['Chuyen tien thanh cong\n250.000đ', 250000],
                         ['Thanh toan\n1.500.000₫', 1500000],
                         ['So tien: 99.000đ', 99000],
                         ['Tong cong 2.000.000 đ', 2000000],
                         ['GD -350,000VND', 350000]]) {
  check(`đọc được ${JSON.stringify(t.split('\n').pop())}`, parseAll(t)[0]?.amount, want);
}

console.log('\n── ảnh chụp app ví điện tử: quảng cáo + bố cục hai cột ──');
/* Biên lai Viettel Money thật: dưới giao dịch 250.000đ có banner
   "Nhận tới 5.000.000đ — Hạn mức ví trả sau". Trước khi vá, app lấy nhầm
   5 triệu và xếp vào "Điện thoại & Cước" vì chữ "trả sau" trong quảng cáo. */
const VI_VI = `10:25 1
Tin biến động số dư
Thời gian: 19/12/2026 10:25
Tài khoán: 105868672765...
bây giờ
Tên người nhận
Tài khoản nhận
Ngân hàng nhận
Nội dung giao dịch
Chuyển tiền thành công
250.000đ
NGUYEN XUAN NHU
105868672765
• VietinBank
Nguyen Xuan Nhu chuyen tien tu Viettel Money
Xem chi tiết v
Nhận tới
5.000.000đ
Hạn mức ví trả sau
Tiệu trước trả sau, miễn lài 45 ngày
9và
45 ngày
Về trang chủ
Tiếp tục chuyển tiền`;

const vi = parseAll(VI_VI)[0];
check('lấy 250.000 chứ không lấy 5 triệu quảng cáo', vi.amount, 250000);
check('5 triệu bị đẩy xuống "số khác"', vi.altAmounts.includes(5000000), true);
check('đúng chiều: khoản chi', vi.direction, 'expense');
check('đúng thời gian 19/12/2026 10:25',
  new Date(vi.ts).toISOString().slice(0, 16), '2026-12-19T03:25');
check('nội dung: lấy dòng chữ thật, không lấy nhãn',
  vi.content, 'Nguyen Xuan Nhu chuyen tien tu Viettel Money');
check('đối tác: tên người, không phải nhãn "Tài khoản nhận"', vi.counterparty, 'NGUYEN XUAN NHU');
check('nhận ra VietinBank', vi.bank, 'VietinBank');
check('KHÔNG đoán bừa hạng mục từ chữ "trả sau" trong quảng cáo',
  guessForParsed(vi, cats, []), null);

/* Quảng cáo nằm TRƯỚC giao dịch thì cũng không được thắng */
const AD_FIRST = parseAll(`Vay ngay toi 50.000.000d lai suat 0%
Thanh toan thanh cong
1.250.000d
Noi dung: thanh toan tien dien`)[0];
check('quảng cáo đứng trước cũng bị loại', AD_FIRST.amount, 1250000);

console.log('\n── ảnh chụp trang đơn hàng sàn thương mại điện tử ──');
/* Trang "Thông tin đơn hàng" của Shopee. Ba cái bẫy cùng lúc:
     1. nút "Trả hàng/Hoàn tiền" ở chân trang -> RE_IN thấy "hoan tien"
        và lật cả đơn hàng thành khoản THU, xếp vào hạng mục "Hoàn tiền";
     2. banner voucher ở đầu trang có ngày riêng -> ngày quảng cáo thắng ngày thật;
     3. "50.000" chứa chuỗi "0.00" khớp mẫu ngày cũ -> ba dòng tiền bị tưởng là
        ảnh sao kê rồi tách thành ba giao dịch rác. */
const SHOPEE = `20:50 1
45
Thông tin đơn hàng
Đơn hàng đã hoàn thành
Giao nhanh đúng hẹn: nhận Voucher 15.000đ nếu đơn hàng được giao đến bạn sau ngày 14-12-2026. Xem thêm
Thông tin vận chuyển
SPX Express: SPXVN06354287161C
Giao hàng thành công
14-12-2026 11:32
Địa chỉ nhận hàng
Nguyễn như (+84) 965 082 306
Tòa Nhà Viettel, tòa nhà, 285 Cách Mạng Th... Xem thêm
Yêu thích+
Yêu Việc Nhà
Bọc Cạnh, Góc Bàn Mềm, Trong Suốt...
Rộng 10mm-Dài 1m
×1
50.000₫ 38.125đ
Thành tiền: 23.125đ v
Bạn cần hỗ trợ?
Gửi yêu cầu Trả hàng/Hoàn tiền
Gửi yêu cầu trễ nhất vào 29 Thg 12
Yêu cầu Trả hàng/ Hoàn tiền
Đánh giá`;

const sp = parseAll(SHOPEE);
check('một đơn hàng là MỘT giao dịch, không tách thành sao kê', sp.length, 1);
check('lấy "Thành tiền", không lấy giá gốc gạch ngang', sp[0].amount, 23125);
check('đơn hàng là khoản CHI, không phải hoàn tiền', sp[0].direction, 'expense');
check('ngày lấy ở dòng giao hàng, không lấy ngày trong banner voucher',
  new Date(sp[0].ts).toISOString().slice(0, 16), '2026-12-14T04:32');
check('đoán ra Mua sắm qua đơn vị vận chuyển',
  guessForParsed(sp[0], cats, [])?.categoryId, 'c_shopping');
check('độ tin cậy dưới ngưỡng tự ghi vì còn giá gốc gây nhiễu',
  sp[0].confidence < 0.7, true);
check('giá gốc nằm trong danh sách "số khác"', sp[0].altAmounts.includes(50000), true);

/* Nút "Trả hàng/Hoàn tiền" không được lật chiều, nhưng một khoản hoàn tiền
   THẬT thì vẫn phải nhận ra là tiền vào. */
check('nút đòi hoàn tiền không lật chiều',
  parseAll(`Don hang da hoan thanh\n120.000d\nGui yeu cau Tra hang/Hoan tien`)[0].direction, 'expense');
check('hoàn tiền thật vẫn là khoản THU',
  parseAll(`Hoan tien don hang\n+120.000d\nSo du: 2.000.000d`)[0].direction, 'income');

/* Mẫu ngày không được khớp vào bên trong số tiền */
check('"50.000₫ 38.125đ" không bị coi là dòng sao kê',
  parseAll(`Tong cong\n50.000₫ 38.125đ\nThanh tien: 23.125d\nGiam gia: 11.875d`).length, 1);

console.log('\n── luật tự học ──');
const { ruleKeyFrom } = await import('../js/categories.js');
const key = ruleKeyFrom('CK karaoke voi ban be toi nay');
check('tạo khoá luật từ nội dung', key, 'karaoke ban toi');
const learned = [{ id: 'r1', key, categoryId: 'c_fun', hits: 1 }];
check('luật khớp nội dung khác chữ', guessCategory('Chuyen tien karaoke cung ban toi mai', cats, learned, 'expense')?.categoryId, 'c_fun');
check('luật không khớp nội dung lạ', guessCategory('tien dien thang 12', cats, learned, 'expense')?.categoryId, 'c_utility');

console.log(`\n${fail === 0 ? '✅' : '❌'}  ${pass} đạt, ${fail} lỗi\n`);
process.exit(fail ? 1 : 0);
