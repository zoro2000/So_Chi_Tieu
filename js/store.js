/* ============================================================
   store.js — trạng thái ứng dụng + truy vấn thống kê
   Gom nhóm: NGÀY → THÁNG → NĂM
   ============================================================ */

import * as db from './db.js';
import { STORE } from './db.js';
import { seedCategories, guessForParsed, ruleKeyFrom } from './categories.js';
import {
  uid, dayKey, monthKey, yearKey, mkOf, ykOf, addMonths, monthRange,
  groupBy, sum, hashStr, noDia, daysInMonth, pad2,
} from './util.js';

export const state = {
  categories: [],
  rules: [],
  txCache: new Map(),       // monthKey -> transactions[]
  settings: { theme: 'auto', ocrLang: 'vie+eng', askWhenUnknown: true, learnRules: true },
  ready: false,
};

const listeners = new Set();
export const onChange = fn => (listeners.add(fn), () => listeners.delete(fn));
const emit = () => listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } });

/* ---------------- khởi động ---------------- */
export async function init() {
  await db.open();
  let cats = await db.all(STORE.cat);
  if (!cats.length) {
    cats = seedCategories();
    await db.putMany(STORE.cat, cats);
  }
  state.categories = cats.sort((a, b) => a.order - b.order);
  state.rules = await db.all(STORE.rule);
  const saved = await db.getSetting('prefs', null);
  if (saved) state.settings = { ...state.settings, ...saved };
  state.ready = true;
  emit();
}

export const savePrefs = async (patch) => {
  state.settings = { ...state.settings, ...patch };
  await db.setSetting('prefs', state.settings);
  emit();
};

/* ---------------- hạng mục ---------------- */
export const catById = id => state.categories.find(c => c.id === id) || null;
export const catsOf  = type => state.categories.filter(c => !c.archived && c.type === type)
                                               .sort((a, b) => a.order - b.order);
export function catName(id) { return catById(id)?.name ?? 'Chưa phân loại'; }
export function catIcon(id) { return catById(id)?.icon ?? '❓'; }

export async function saveCategory(cat) {
  await db.put(STORE.cat, cat);
  const i = state.categories.findIndex(c => c.id === cat.id);
  if (i >= 0) state.categories[i] = cat; else state.categories.push(cat);
  state.categories.sort((a, b) => a.order - b.order);
  emit();
  return cat;
}
/** Xoá hạng mục: chuyển mọi giao dịch của nó về "Khác" cùng loại */
export async function deleteCategory(id) {
  const c = catById(id);
  if (!c || c.isOther) return false;
  const fallback = state.categories.find(x => x.isOther && x.type === c.type);
  const affected = await db.byIndex(STORE.tx, 'categoryId', id);
  if (affected.length) {
    for (const t of affected) { t.categoryId = fallback?.id ?? null; t.updatedAt = Date.now(); }
    await db.putMany(STORE.tx, affected);
  }
  await db.del(STORE.cat, id);
  await db.put(STORE.tomb, { key: 'cat:' + id, id, kind: 'cat', deletedAt: Date.now() });
  state.categories = state.categories.filter(x => x.id !== id);
  state.rules = state.rules.filter(r => r.categoryId !== id);
  state.txCache.clear();
  emit();
  return true;
}

/* ---------------- luật tự học ---------------- */
export async function learnRule(text, categoryId) {
  if (!state.settings.learnRules) return null;
  const key = ruleKeyFrom(text);
  if (!key || key.length < 4) return null;
  const existing = state.rules.find(r => r.key === key);
  if (existing) {
    existing.categoryId = categoryId; existing.hits = (existing.hits || 1) + 1;
    await db.put(STORE.rule, existing);
  } else {
    const r = { id: uid('rule'), key, categoryId, hits: 1, createdAt: Date.now() };
    state.rules.push(r);
    await db.put(STORE.rule, r);
    await db.del(STORE.tomb, 'rule:' + key);   // dạy lại thì bia mộ cũ hết hiệu lực
  }
  emit();
  return key;
}
export async function deleteRule(id) {
  const r = state.rules.find(x => x.id === id);
  await db.del(STORE.rule, id);
  // Luật được hợp nhất theo "key" và chỉ gộp thêm, nên không có bia mộ thì
  // lần kéo dữ liệu về kế tiếp sẽ dựng lại đúng luật vừa xoá.
  if (r?.key) await db.put(STORE.tomb, { key: 'rule:' + r.key, kind: 'rule', deletedAt: Date.now() });
  state.rules = state.rules.filter(x => x.id !== id);
  emit();
}

/* ---------------- giao dịch ---------------- */
export function makeTx(draft) {
  const ts = draft.ts ?? Date.now();
  const d = new Date(ts);
  return {
    id: draft.id ?? uid('tx'),
    amount: Math.abs(Number(draft.amount) || 0),
    type: draft.direction === 'income' || draft.type === 'income' ? 'income' : 'expense',
    categoryId: draft.categoryId ?? null,
    note: (draft.note ?? '').trim(),
    counterparty: (draft.counterparty ?? '').trim(),
    bank: draft.bank ?? '',
    account: draft.account ?? '',
    fee: Number(draft.fee) || 0,
    source: draft.source ?? 'manual',
    raw: draft.raw ?? '',
    ts,
    dayKey: dayKey(d), monthKey: monthKey(d), yearKey: yearKey(d),
    hash: draft.hash ?? hashStr(`${draft.amount}|${draft.direction || draft.type}|${new Date(ts).toISOString().slice(0, 16)}|${noDia(draft.note || '')}`),
    createdAt: draft.createdAt ?? Date.now(),
    updatedAt: Date.now(),
  };
}

export async function addTx(draft) {
  const t = makeTx(draft);
  await db.put(STORE.tx, t);
  state.txCache.delete(t.monthKey);
  emit();
  return t;
}
export async function addMany(drafts) {
  const list = drafts.map(makeTx);
  await db.putMany(STORE.tx, list);
  for (const t of list) state.txCache.delete(t.monthKey);
  emit();
  return list;
}
export async function updateTx(t) {
  const d = new Date(t.ts);
  t.dayKey = dayKey(d); t.monthKey = monthKey(d); t.yearKey = yearKey(d);
  t.amount = Math.abs(Number(t.amount) || 0);
  t.updatedAt = Date.now();
  await db.put(STORE.tx, t);
  state.txCache.clear();
  emit();
  return t;
}
/**
 * Xoá nhiều giao dịch cùng lúc (dùng khi người dùng xoá hàng trong Google Sheet).
 * Có ghi bia mộ nên các máy khác cũng xoá theo, và bản ghi không sống lại.
 */
export async function deleteMany(ids) {
  if (!ids?.length) return 0;
  const now = Date.now();
  let n = 0;
  for (const id of ids) {
    const cur = await db.get(STORE.tx, id);
    if (!cur) continue;
    await db.del(STORE.tx, id);
    await db.put(STORE.tomb, { key: 'tx:' + id, id, kind: 'tx', deletedAt: now });
    n++;
  }
  if (n) { state.txCache.clear(); emit(); }
  return n;
}

/**
 * Xoá một giao dịch.
 * @returns {Promise<object|null>} bản ghi vừa xoá — giữ lại để còn hoàn tác
 */
export async function deleteTx(id) {
  const cu = await db.get(STORE.tx, id);
  await db.del(STORE.tx, id);
  await db.put(STORE.tomb, { key: 'tx:' + id, id, kind: 'tx', deletedAt: Date.now() });
  state.txCache.clear();
  emit();
  return cu || null;
}

/**
 * Hoàn tác một lần xoá.
 *
 * Phải làm đủ HAI việc, thiếu một là giao dịch chết lần nữa:
 *   1. Ghi lại bản ghi với updatedAt mới hơn mốc bia mộ. mergeRemote chỉ xoá
 *      khi updatedAt <= deletedAt, nên bia mộ từ máy khác đẩy về cũng không
 *      giết được nó nữa.
 *   2. Bỏ bia mộ ở máy này, để lần đẩy tới không mang nó lên Google.
 * Nếu lần xoá đã kịp đẩy lên Google rồi thì bia mộ trên đó vẫn còn, nhưng
 * mốc thời gian mới hơn ở bước 1 thắng — giao dịch sống lại ở mọi máy.
 */
export async function khoiPhucTx(t) {
  if (!t?.id) return null;
  const lai = { ...t, updatedAt: Date.now() };
  await db.put(STORE.tx, lai);
  await db.del(STORE.tomb, 'tx:' + t.id);
  state.txCache.clear();
  emit();
  return lai;
}
export const getTx = id => db.get(STORE.tx, id);

/** Giao dịch đã tồn tại chưa (chống quét trùng 1 biên lai 2 lần) */
export async function findDuplicate(hash) {
  if (!hash) return null;
  const hits = await db.byIndex(STORE.tx, 'hash', hash);
  return hits[0] || null;
}

/* ---------------- đọc theo tháng / năm ---------------- */
export async function txOfMonth(mk) {
  if (state.txCache.has(mk)) return state.txCache.get(mk);
  const list = (await db.byIndex(STORE.tx, 'monthKey', mk)).sort((a, b) => b.ts - a.ts);
  state.txCache.set(mk, list);
  return list;
}
export async function txOfYear(yk) {
  return (await db.byIndex(STORE.tx, 'yearKey', String(yk))).sort((a, b) => b.ts - a.ts);
}
export async function txOfMonths(mks) {
  const out = [];
  for (const mk of mks) out.push(...await txOfMonth(mk));
  return out;
}
export const allTx = () => db.all(STORE.tx);

/** Các tháng có dữ liệu, mới nhất trước */
export async function monthsWithData() {
  const list = await db.all(STORE.tx);
  return [...new Set(list.map(t => t.monthKey))].sort().reverse();
}

/* ============================================================
   THỐNG KÊ
   ============================================================ */

/** Tổng hợp một tháng: tổng chi, tổng thu, theo hạng mục, theo ngày */
export async function monthSummary(mk) {
  const list = await txOfMonth(mk);
  const exp = list.filter(t => t.type === 'expense');
  const inc = list.filter(t => t.type === 'income');

  const byCat = [...groupBy(exp, t => t.categoryId || '_none').entries()]
    .map(([categoryId, items]) => ({
      categoryId: categoryId === '_none' ? null : categoryId,
      total: sum(items, t => t.amount),
      count: items.length,
    }))
    .sort((a, b) => b.total - a.total);

  const n = daysInMonth(mk);
  const byDay = Array.from({ length: n }, (_, i) => {
    const dk = `${mk}-${pad2(i + 1)}`;
    const dayItems = exp.filter(t => t.dayKey === dk);
    return { dayKey: dk, day: i + 1, total: sum(dayItems, t => t.amount), count: dayItems.length };
  });

  const totalExpense = sum(exp, t => t.amount);
  const now = new Date();
  const elapsed = mk === monthKey(now) ? now.getDate() : n;

  return {
    monthKey: mk,
    totalExpense,
    totalIncome: sum(inc, t => t.amount),
    net: sum(inc, t => t.amount) - totalExpense,
    count: list.length,
    uncategorized: exp.filter(t => !t.categoryId).length,
    byCat, byDay,
    avgPerDay: elapsed ? totalExpense / elapsed : 0,
    projected: mk === monthKey(now) && elapsed ? (totalExpense / elapsed) * n : totalExpense,
    biggest: exp.slice().sort((a, b) => b.amount - a.amount)[0] || null,
  };
}

/** So sánh tháng này với tháng trước, kèm chênh lệch từng hạng mục */
export async function compareMonths(mk, prevMk = addMonths(mk, -1)) {
  const [a, b] = await Promise.all([monthSummary(mk), monthSummary(prevMk)]);
  const ids = new Set([...a.byCat, ...b.byCat].map(x => x.categoryId));
  const rows = [...ids].map(id => {
    const cur = a.byCat.find(x => x.categoryId === id)?.total || 0;
    const prev = b.byCat.find(x => x.categoryId === id)?.total || 0;
    return {
      categoryId: id, current: cur, previous: prev,
      delta: cur - prev,
      pct: prev > 0 ? ((cur - prev) / prev) * 100 : (cur > 0 ? Infinity : 0),
    };
  }).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));

  const d = a.totalExpense - b.totalExpense;
  return {
    current: a, previous: b, rows,
    delta: d,
    pct: b.totalExpense > 0 ? (d / b.totalExpense) * 100 : (a.totalExpense > 0 ? Infinity : 0),
  };
}

/** Chuỗi tổng chi/thu của n tháng gần nhất tính đến mk */
export async function monthlySeries(mk, n = 6) {
  const mks = monthRange(mk, n);
  const out = [];
  for (const m of mks) {
    const s = await monthSummary(m);
    out.push({ monthKey: m, expense: s.totalExpense, income: s.totalIncome, count: s.count });
  }
  return out;
}

/** Chi tiêu của MỘT hạng mục qua n tháng */
export async function categorySeries(categoryId, mk, n = 12) {
  const mks = monthRange(mk, n);
  const out = [];
  for (const m of mks) {
    const list = await txOfMonth(m);
    const items = list.filter(t => t.type === 'expense' && (t.categoryId || null) === (categoryId || null));
    out.push({ monthKey: m, total: sum(items, t => t.amount), count: items.length });
  }
  return out;
}

/** Tổng hợp cả năm: 12 tháng + xếp hạng hạng mục */
export async function yearSummary(yk) {
  const list = await txOfYear(yk);
  const exp = list.filter(t => t.type === 'expense');
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = `${yk}-${pad2(i + 1)}`;
    const items = exp.filter(t => t.monthKey === m);
    const incItems = list.filter(t => t.type === 'income' && t.monthKey === m);
    return { monthKey: m, expense: sum(items, t => t.amount), income: sum(incItems, t => t.amount), count: items.length };
  });
  const byCat = [...groupBy(exp, t => t.categoryId || '_none').entries()]
    .map(([categoryId, items]) => ({
      categoryId: categoryId === '_none' ? null : categoryId,
      total: sum(items, t => t.amount), count: items.length,
      months: new Set(items.map(t => t.monthKey)).size,
    }))
    .sort((a, b) => b.total - a.total);
  const activeMonths = months.filter(m => m.count > 0).length;
  const totalExpense = sum(exp, t => t.amount);
  return {
    yearKey: String(yk), months, byCat, totalExpense,
    totalIncome: sum(list.filter(t => t.type === 'income'), t => t.amount),
    count: list.length,
    avgPerMonth: activeMonths ? totalExpense / activeMonths : 0,
    activeMonths,
  };
}

/** Các năm có dữ liệu */
export async function yearsWithData() {
  const list = await db.all(STORE.tx);
  return [...new Set(list.map(t => t.yearKey))].sort().reverse();
}

/* ---------------- tìm kiếm ---------------- */
export async function search({ text = '', type = null, categoryId = null, from = null, to = null, limit = 300 } = {}) {
  const q = noDia(text).trim();
  let list = await db.all(STORE.tx);
  list = list.filter(t => {
    if (type && t.type !== type) return false;
    if (categoryId && t.categoryId !== categoryId) return false;
    if (from && t.dayKey < from) return false;
    if (to && t.dayKey > to) return false;
    if (q) {
      const hay = noDia([t.note, t.counterparty, t.bank, catName(t.categoryId), String(t.amount)].join(' '));
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  return list.sort((a, b) => b.ts - a.ts).slice(0, limit);
}

/* ---------------- xuất / nhập dữ liệu ---------------- */
export async function exportAll() {
  return {
    app: 'so-chi-tieu', version: 2,
    exportedAt: new Date().toISOString(),
    deviceId: await deviceId(),
    settings: { ...state.settings, sync: undefined },   // không xuất URL/mã đồng bộ
    categories: await db.all(STORE.cat),
    rules: await db.all(STORE.rule),
    transactions: await db.all(STORE.tx),
    tombstones: await db.all(STORE.tomb),
  };
}

/** Mã thiết bị, chỉ dùng để phân biệt máy nào ghi sau cùng */
export async function deviceId() {
  let id = await db.getSetting('deviceId', null);
  if (!id) { id = uid('dev'); await db.setSetting('deviceId', id); }
  return id;
}

/* ============================================================
   HỢP NHẤT DỮ LIỆU TỪ ĐÁM MÂY
   Quy tắc: cùng id thì bản ghi có updatedAt mới hơn thắng;
   bản ghi đã bị xoá (có bia mộ mới hơn) thì không sống lại.
   ============================================================ */
export async function mergeRemote(remote) {
  if (!remote || remote.app !== 'so-chi-tieu') throw new Error('Dữ liệu trên Google không đúng định dạng.');

  // gộp bia mộ hai bên
  const localTombs = await db.all(STORE.tomb);
  const tombMap = new Map(localTombs.map(t => [t.key, t]));
  for (const t of (remote.tombstones || [])) {
    const cur = tombMap.get(t.key);
    if (!cur || t.deletedAt > cur.deletedAt) tombMap.set(t.key, t);
  }
  const newTombs = [...tombMap.values()].filter(t => !localTombs.some(l => l.key === t.key && l.deletedAt >= t.deletedAt));
  if (newTombs.length) await db.putMany(STORE.tomb, newTombs);
  const deadAt = kind => id => tombMap.get(kind + ':' + id)?.deletedAt ?? 0;

  const report = { txAdded: 0, txUpdated: 0, txRemoved: 0, catAdded: 0, ruleAdded: 0 };

  /* ----- giao dịch ----- */
  const localTx = await db.all(STORE.tx);
  const byId = new Map(localTx.map(t => [t.id, t]));
  const toPut = [];
  for (const r of (remote.transactions || [])) {
    if (!r?.id) continue;
    if ((r.updatedAt || 0) <= deadAt('tx')(r.id)) continue;        // đã xoá ở nơi khác
    const cur = byId.get(r.id);
    if (!cur) { toPut.push(makeTx({ ...r, direction: r.type })); report.txAdded++; }
    else if ((r.updatedAt || 0) > (cur.updatedAt || 0)) { toPut.push(makeTx({ ...r, direction: r.type })); report.txUpdated++; }
  }
  if (toPut.length) await db.putMany(STORE.tx, toPut);

  // xoá cục bộ những bản ghi có bia mộ mới hơn
  for (const t of localTx) {
    if ((t.updatedAt || 0) <= deadAt('tx')(t.id) && deadAt('tx')(t.id) > 0) {
      await db.del(STORE.tx, t.id); report.txRemoved++;
    }
  }

  /* ----- hạng mục ----- */
  const localCats = await db.all(STORE.cat);
  const catById = new Map(localCats.map(c => [c.id, c]));
  const catPut = [];
  for (const r of (remote.categories || [])) {
    if (!r?.id) continue;
    if (deadAt('cat')(r.id) > 0) continue;
    if (!catById.has(r.id)) { catPut.push(r); report.catAdded++; }
  }
  if (catPut.length) await db.putMany(STORE.cat, catPut);

  /* ----- luật tự học ----- */
  const localRules = await db.all(STORE.rule);
  const ruleKeys = new Set(localRules.map(r => r.key));
  const rulePut = (remote.rules || [])
    .filter(r => r?.key && !ruleKeys.has(r.key) && !tombMap.has('rule:' + r.key));
  if (rulePut.length) { await db.putMany(STORE.rule, rulePut); report.ruleAdded = rulePut.length; }

  state.txCache.clear();
  state.categories = (await db.all(STORE.cat)).sort((a, b) => a.order - b.order);
  state.rules = await db.all(STORE.rule);
  emit();
  return report;
}

/**
 * Xoá sạch sổ — nhưng ĐỂ LẠI BIA MỘ cho mọi thứ vừa xoá.
 *
 * Xoá trắng kho (db.wipe) là chưa đủ khi đã bật đồng bộ: lần kéo dữ liệu về
 * kế tiếp chạy TRƯỚC lần đẩy lên, nên toàn bộ bản sao lưu trên Google sẽ
 * được coi là "bản ghi mới" và nhập ngược lại vào sổ. Có bia mộ thì những
 * bản ghi đó bị bỏ qua, và lần đẩy lên sau đó dọn luôn bản sao lưu.
 *
 * Giữ nguyên: cấu hình đồng bộ và các hạng mục mặc định — xoá hạng mục mặc
 * định thì app không còn gì để phân loại, mà bia mộ của chúng cũng sẽ giết
 * luôn bộ hạng mục vừa dựng lại.
 */
export async function wipeAll() {
  const now = Date.now();
  const tombs = [];

  const txs = await db.all(STORE.tx);
  for (const t of txs) tombs.push({ key: 'tx:' + t.id, id: t.id, kind: 'tx', deletedAt: now });

  const cats = await db.all(STORE.cat);
  const seedIds = new Set(seedCategories().map(c => c.id));
  const riengCats = cats.filter(c => !seedIds.has(c.id));
  for (const c of riengCats) tombs.push({ key: 'cat:' + c.id, id: c.id, kind: 'cat', deletedAt: now });

  const rules = await db.all(STORE.rule);
  for (const r of rules) if (r.key) tombs.push({ key: 'rule:' + r.key, kind: 'rule', deletedAt: now });

  await db.clear(STORE.tx);
  await db.clear(STORE.rule);
  for (const c of riengCats) await db.del(STORE.cat, c.id);
  if (tombs.length) await db.putMany(STORE.tomb, tombs);

  state.txCache.clear();
  state.categories = (await db.all(STORE.cat)).sort((a, b) => a.order - b.order);
  state.rules = [];
  emit();
  return { tx: txs.length, cat: riengCats.length, rule: rules.length };
}

export async function importAll(data, { merge = true } = {}) {
  if (!data || data.app !== 'so-chi-tieu') throw new Error('Tệp sao lưu không hợp lệ.');
  if (!merge) await db.wipe();
  if (data.categories?.length) await db.putMany(STORE.cat, data.categories);
  if (data.rules?.length) await db.putMany(STORE.rule, data.rules);
  if (data.tombstones?.length) await db.putMany(STORE.tomb, data.tombstones);

  let added = 0, skipped = 0;
  if (data.transactions?.length) {
    const existing = new Set((await db.all(STORE.tx)).map(t => t.id));
    const fresh = [];
    for (const t of data.transactions) {
      if (merge && existing.has(t.id)) { skipped++; continue; }
      fresh.push(makeTx({ ...t, direction: t.type }));
      added++;
    }
    if (fresh.length) await db.putMany(STORE.tx, fresh);
  }
  if (data.settings) await db.setSetting('prefs', { ...state.settings, ...data.settings });

  state.txCache.clear();
  state.categories = (await db.all(STORE.cat)).sort((a, b) => a.order - b.order);
  state.rules = await db.all(STORE.rule);
  emit();
  return { added, skipped };
}

export async function exportCSV() {
  const list = (await db.all(STORE.tx)).sort((a, b) => a.ts - b.ts);
  const head = ['Ngày', 'Giờ', 'Loại', 'Số tiền', 'Hạng mục', 'Ghi chú', 'Đối tác', 'Ngân hàng', 'Nguồn'];
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = list.map(t => {
    const d = new Date(t.ts);
    return [
      t.dayKey,
      `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
      t.type === 'income' ? 'Thu' : 'Chi',
      t.amount,
      catName(t.categoryId),
      t.note, t.counterparty, t.bank, t.source,
    ].map(q).join(',');
  });
  return '\uFEFF' + [head.map(q).join(','), ...rows].join('\r\n');
}

/* ---------------- đoán hạng mục ---------------- */
export const guess = (parsed) => guessForParsed(parsed, state.categories, state.rules);

/* tiện ích dùng chung cho view */
export { mkOf, ykOf, addMonths, monthRange, monthKey, dayKey, yearKey };
