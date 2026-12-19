/* ============================================================
   categories.js — hạng mục mặc định + bộ luật nhận diện từ khoá
   Từ khoá viết KHÔNG DẤU, chữ thường (khớp qua noDia()).
   ============================================================ */

import { noDia, uid } from './util.js';

/** slot: màu biểu đồ ưu tiên (1..8) — gắn cố định theo hạng mục, không theo thứ hạng */
export const DEFAULT_CATEGORIES = [
  // ---------- CHI ----------
  { id: 'c_food',   name: 'Ăn uống',            icon: '🍜', type: 'expense', slot: 1, keywords: [
    'an uong','an trua','an toi','an sang','com trua','com toi','com','quan an','nha hang','do an','dat do an',
    'tra sua','ca phe','cafe','coffee','highlands','starbucks','phuc long','the coffee house','katinat',
    'grabfood','shopeefood','beamin','baemin','gojek food','befood','bun','pho ','banh mi','banh','lau','nuong',
    'bbq','buffet','pizza','kfc','lotteria','jollibee','mcdonald','burger','ga ran','tra tac','nuoc ep','sinh to',
    'bia','beer','ruou','nhau','di an','tiec','an vat','che ','kem ','do uong','suat an','canteen','căng tin'] },

  { id: 'c_grocery',name: 'Siêu thị & Tạp hoá', icon: '🛒', type: 'expense', slot: 3, keywords: [
    'sieu thi','bach hoa','bach hoa xanh','bhx','winmart','vinmart','coopmart','co.opmart','co op','big c','bigc',
    'go!','emart','lotte mart','mega market','aeon','tap hoa','cho ','di cho','rau cu','thit ca','thuc pham',
    'gao','trung','sua ','dau an','gia vi','nuoc mam','circle k','ministop','gs25','familymart','7-eleven'] },

  { id: 'c_transport', name: 'Đi lại & Xăng xe', icon: '⛽', type: 'expense', slot: 2, keywords: [
    'xang','do xang','dau xe','grab','grabbike','grabcar','be ','gojek','taxi','xe om','xeom','vinasun','mai linh',
    've xe','ve tau','ve may bay','vemaybay','may bay','vietjet','bamboo','vietnam airlines','gui xe','giu xe',
    'do xe','parking','vetc','epass','thu phi','cao toc','tram thu phi','xe buyt','xe bus','metro','sua xe',
    'rua xe','thay nhot','vo xe','lop xe','dang kiem','bang lai','phi cau duong'] },

  { id: 'c_home',   name: 'Nhà cửa',            icon: '🏠', type: 'expense', slot: 7, keywords: [
    'tien nha','thue nha','thue phong','tien phong','phong tro','nha tro','coc nha','tien coc','dat coc',
    'sua nha','sua chua nha','noi that','do gia dung','ban ghe','tu lanh','may giat','may lanh','dieu hoa',
    'quat ','nem ','chan ga','ve sinh nha','giup viec','phi quan ly','phi chung cu'] },

  { id: 'c_utility',name: 'Điện nước & Internet',icon: '💡', type: 'expense', slot: 4, keywords: [
    'tien dien','hoa don dien','evn','tien nuoc','hoa don nuoc','sawaco','tien gas','binh gas','tien rac',
    'internet','wifi','cap quang','truyen hinh','fpt telecom','vnpt','viettel telecom','sctv','vtvcab','k+'] },

  { id: 'c_phone',  name: 'Điện thoại & Cước',  icon: '📱', type: 'expense', slot: 5, keywords: [
    'nap the','nap tien dien thoai','nap dien thoai','card dien thoai','cuoc dien thoai','tra sau','tra truoc',
    'goi cuoc','data 4g','4g','5g','mobifone','vinaphone','vietnamobile','topup','nap tk'] },

  { id: 'c_shopping',name:'Mua sắm',            icon: '🛍️', type: 'expense', slot: 6, keywords: [
    'shopee','lazada','tiki','sendo','tiktok shop','tiktokshop','mua hang','hoan tat don hang','giao hang tiet kiem','ghtk',
    // tên đơn vị giao hàng: biên lai Shopee/Lazada thường không nhắc tên sàn, chỉ có mã vận đơn
    'spx express','spxvn','giao hang nhanh','ninja van','best express','viettel post','vnpost','j t express',
    'quan ao','ao ','quan jean','vay ','giay','dep ','tui xach','balo','phu kien','dong ho','kinh mat',
    'my pham','son moi','skincare','nuoc hoa','dien may','thegioididong','the gioi di dong','fpt shop',
    'dien thoai moi','laptop','tai nghe','sach vo','van phong pham'] },

  { id: 'c_health', name: 'Sức khoẻ & Y tế',    icon: '🏥', type: 'expense', slot: 8, keywords: [
    'benh vien','phong kham','kham benh','kham suc khoe','bac si','nha khoa','rang ham mat','nieng rang',
    'thuoc','nha thuoc','pharmacity','long chau','an khang','vien phi','xet nghiem','sieu am','chup x quang',
    'tiem chung','vacxin','vaccine','vitamin','thuc pham chuc nang','san phu khoa','noi soi'] },

  { id: 'c_edu',    name: 'Giáo dục',           icon: '📚', type: 'expense', slot: 1, keywords: [
    'hoc phi','dong hoc','tien hoc','khoa hoc','lop hoc','trung tam','gia su','day them','tieng anh','ielts','toeic',
    'chung chi','le phi thi','thi cu','sach giao khoa','dong phuc','udemy','coursera','edumall','kyna','hoc online'] },

  { id: 'c_fun',    name: 'Giải trí',           icon: '🎬', type: 'expense', slot: 5, keywords: [
    've phim','xem phim','rap phim','cgv','lotte cinema','bhd','galaxy cinema','netflix','spotify','youtube premium',
    'apple music','disney','game','steam','nap game','lien quan','lol','karaoke','ktv','bar ','pub ','club ',
    'concert','ve nhac','bowling','bida','cong vien','khu vui choi','massage','spa ','lam toc','cat toc','nail'] },

  { id: 'c_travel', name: 'Du lịch',            icon: '✈️', type: 'expense', slot: 3, keywords: [
    'du lich','di choi','khach san','hotel','resort','homestay','booking','agoda','airbnb','tour ','tour du lich',
    've tham quan','nghi duong','phong khach san','di phuot','camping'] },

  { id: 'c_sport',  name: 'Thể thao & Gym',     icon: '🏋️', type: 'expense', slot: 6, keywords: [
    'gym','phong gym','fitness','california','citigym','yoga','boi ','be boi','san bong','da bong','cau long',
    'tennis','pickleball','chay bo','marathon','the thao','do the thao','whey','ca nhan hoa pt'] },

  { id: 'c_family', name: 'Gia đình & Người thân', icon: '❤️', type: 'expense', slot: 8, keywords: [
    'gui me','gui bo','bieu me','bieu bo','cho me','cho bo','gui ba','gui ong','gui ba ngoai','gui ba noi',
    'gia dinh','phu giup gia dinh','tien an cho con','sua cho con','bim ','ta bim','do choi cho con',
    'gui vo','gui chong','gui em','gui anh','gui chi','tieu vat'] },

  { id: 'c_gift',   name: 'Quà tặng & Hiếu hỉ', icon: '🎁', type: 'expense', slot: 5, keywords: [
    'mung cuoi','dam cuoi','di cuoi','cuoi hoi','an cuoi','thoi noi','day thang','day day thang','sinh nhat',
    'phung dieu','dam tang','dam ma','mung tho','mung tuoi','li xi','lixi','lì xì','tan gia','qua tang','qua sinh nhat',
    'tham hoi','hieu hi','phong bi'] },

  { id: 'c_insure', name: 'Bảo hiểm',           icon: '🛡️', type: 'expense', slot: 7, keywords: [
    'bao hiem','bhyt','bhxh','bao hiem y te','bao hiem xa hoi','bao hiem nhan tho','bao hiem xe','bao hiem oto',
    'prudential','manulife','aia','dai-ichi','bao viet','pvi','pti','generali','chubb','phi bao hiem'] },

  { id: 'c_debt',   name: 'Vay & Trả nợ',       icon: '💳', type: 'expense', slot: 2, keywords: [
    'tra no','tra gop','tra nợ','thanh toan the','thanh toan du no','du no the','sao ke the','the tin dung',
    'fe credit','home credit','mirae','shinhan finance','mcredit','vay tieu dung','lai vay','goc vay','tra ngan hang',
    'tra tien vay','muon tien','tra lai'] },

  { id: 'c_invest', name: 'Đầu tư & Tiết kiệm', icon: '📈', type: 'expense', slot: 6, keywords: [
    'tiet kiem','gui tiet kiem','so tiet kiem','dau tu','chung khoan','co phieu','trai phieu','chung chi quy',
    'quy mo','etf','vn30','nap tien chung khoan','ssi','vps','tcbs','dnse','vndirect','mbs','finhay','infina',
    'vang','vang sjc','pnj','bitcoin','crypto','binance','usdt','dca'] },

  { id: 'c_fee',    name: 'Phí & Thuế',         icon: '🧾', type: 'expense', slot: 4, keywords: [
    'phi dich vu','phi chuyen khoan','phi chuyen tien','phi giao dich','phi thuong nien','phi duy tri',
    'phi quan ly tai khoan','phi sms','phi banking','phi rut tien','le phi','thue thu nhap','thue tncn','nop thue',
    'thue mon bai','phat nguoi','phat vi pham','tien phat'] },

  { id: 'c_pet',    name: 'Thú cưng',           icon: '🐶', type: 'expense', slot: 3, keywords: [
    'thu cung','thuc an cho meo','thuc an cho cho','hat cho meo','cat ve sinh','thu y','benh vien thu y','petshop',
    'pet shop','tiem cho cho','tiem cho meo','spa thu cung','vong co'] },

  { id: 'c_charity',name: 'Từ thiện',           icon: '🤝', type: 'expense', slot: 6, keywords: [
    'tu thien','ung ho','quyen gop','cuu tro','bao lu','thien nguyen','cong duc','cung duong','nha tho','nha chua',
    'mat tran to quoc','hoi chu thap do'] },

  { id: 'c_other',  name: 'Khác',               icon: '🔖', type: 'expense', slot: 7, keywords: [], isOther: true },

  // ---------- THU ----------
  { id: 'i_salary', name: 'Lương',              icon: '💰', type: 'income', slot: 6, keywords: [
    'luong','tra luong','tien luong','thanh toan luong','salary','payroll','luong thang','tam ung luong','ung luong'] },
  { id: 'i_bonus',  name: 'Thưởng',             icon: '🎉', type: 'income', slot: 4, keywords: [
    'thuong','tien thuong','bonus','thuong tet','thuong du an','thuong kpi','hoa hong','commission','thang 13'] },
  { id: 'i_invest', name: 'Lãi & Đầu tư',       icon: '🏦', type: 'income', slot: 1, keywords: [
    'lai tiet kiem','tien lai','lai suat','interest','co tuc','dividend','chot lai','ban co phieu','rut chung khoan',
    'tat toan','dao han'] },
  { id: 'i_refund', name: 'Hoàn tiền',          icon: '↩️', type: 'income', slot: 3, keywords: [
    'hoan tien','hoan tra','refund','cashback','hoan phi','tra lai tien','boi thuong','den bu'] },
  { id: 'i_other',  name: 'Thu khác',           icon: '💵', type: 'income', slot: 5, keywords: [
    'nhan tien','ban hang','ban do','freelance','lam them','thu nhap','ho tro','tang','cho muon tra lai'], isOther: true },
];

/** Tạo bản ghi hạng mục đầy đủ (thêm order, budget, archived) */
export function seedCategories() {
  return DEFAULT_CATEGORIES.map((c, i) => ({
    ...c,
    keywords: [...c.keywords],
    order: i,
    budget: 0,
    archived: false,
    builtin: true,
  }));
}

export function makeCategory({ name, icon = '🔖', type = 'expense', slot = 1, order = 999 }) {
  return {
    id: uid('cat'), name: name.trim(), icon, type, slot,
    keywords: [], order, budget: 0, archived: false, builtin: false,
  };
}

/* ------------------------------------------------------------------
   Khớp từ khoá → hạng mục
   ------------------------------------------------------------------ */

const reCache = new Map();
function kwRegex(kw) {
  if (!reCache.has(kw)) {
    const safe = kw.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // biên "từ": không phải chữ/số ở hai đầu
    reCache.set(kw, new RegExp(`(^|[^a-z0-9])${safe}([^a-z0-9]|$)`));
  }
  return reCache.get(kw);
}

/**
 * Đoán hạng mục từ nội dung giao dịch.
 * @returns {{categoryId:string, score:number, matched:string, via:'rule'|'keyword'}|null}
 *          null  => KHÔNG đoán được -> app sẽ popup hỏi người dùng.
 */
export function guessCategory(text, categories, rules = [], type = 'expense') {
  const hay = ' ' + noDia(text).replace(/\s+/g, ' ').trim() + ' ';
  if (!hay.trim()) return null;

  // 1) Luật do người dùng tự dạy (ưu tiên cao nhất, luật cụ thể hơn khớp trước).
  //    Khớp theo TỪ chứ không theo chuỗi liền: "karaoke ban" vẫn nhận ra
  //    "karaoke voi ban be", vì nội dung chuyển khoản mỗi lần một khác.
  const sorted = [...rules].sort((a, b) => (b.key || '').length - (a.key || '').length);
  for (const r of sorted) {
    if (!r.key) continue;
    const words = r.key.split(/\s+/).filter(w => w.length >= 3);
    if (words.length && words.every(w => kwRegex(w).test(hay))) {
      return { categoryId: r.categoryId, score: 100 + r.key.length, matched: r.key, via: 'rule' };
    }
  }

  // 2) Từ khoá mặc định — chấm điểm theo độ dài từ khoá (cụ thể hơn = điểm cao hơn)
  let best = null;
  for (const c of categories) {
    if (c.archived || c.type !== type) continue;
    let score = 0, matched = '';
    for (const kw of (c.keywords || [])) {
      const k = kw.trim();
      if (k.length < 3) continue;
      if (kwRegex(k).test(hay)) {
        const w = 4 + (k.length - 3) + (k.includes(' ') ? 4 : 0); // cụm từ đáng tin hơn từ đơn
        if (w > score) { score = w; matched = k; }
      }
    }
    if (score && (!best || score > best.score)) best = { categoryId: c.id, score, matched, via: 'keyword' };
  }

  // Ngưỡng tin cậy: dưới mức này coi như chưa biết → hỏi người dùng
  return best && best.score >= 4 ? best : null;
}

/** Tạo khoá luật từ nội dung người dùng vừa gán hạng mục thủ công */
export function ruleKeyFrom(text) {
  const words = noDia(text)
    .replace(/[0-9]/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !STOPWORDS.has(w));
  // lấy tối đa 3 từ đặc trưng liền nhau
  return words.slice(0, 3).join(' ').trim();
}

const STOPWORDS = new Set([
  'chuyen','tien','thanh','toan','gui','nhan','cho','tu','den','khoan','tai','ngan','hang','noi','dung','tk','ck',
  'the','va','cua','voi','ngay','thang','nam','luc','ref','ma','gd','giao','dich','so','vnd','dong','tra','sang',
  'bank','vietcombank','techcombank','mbbank','acb','bidv','vietinbank','tpbank','vpbank','sacombank','agribank',
  'momo','zalopay','vnpay','ib','ibft','napas','ec','ft','trace','bo','ung','ho','vietqr','qr','online','app'
]);

/* ------------------------------------------------------------------
   Gán màu biểu đồ: mỗi hạng mục giữ slot riêng; nếu trùng trong cùng
   một biểu đồ thì dịch sang slot trống kế tiếp (ổn định, không đổi
   màu khi lọc lại).
   ------------------------------------------------------------------ */
export function assignSlots(cats) {
  const used = new Set();
  const out = new Map();
  for (const c of cats) {
    let s = Math.min(8, Math.max(1, c?.slot || 1));
    let guard = 0;
    while (used.has(s) && guard++ < 8) s = (s % 8) + 1;
    used.add(s);
    out.set(c.id, s);
  }
  return out;
}

/**
 * Đoán hạng mục cho một giao dịch vừa bóc tách được.
 * Thứ tự: nội dung CK + người nhận  →  toàn bộ text (đã lọc bỏ dòng số dư / phí).
 * Trả về null khi không đoán nổi — app sẽ hiện popup hỏi người dùng.
 */
export function guessForParsed(p, categories, rules = []) {
  const type = p.direction === 'income' ? 'income' : 'expense';
  const primary = [p.content, p.counterparty].filter(Boolean).join(' · ');
  return guessCategory(primary, categories, rules, type)
      || guessCategory(p.searchText || p.raw || '', categories, rules, type);
}
