/* ============================================================
   db.js — lớp lưu trữ IndexedDB (100% trên máy, không server)
   ============================================================ */

const DB_NAME = 'so-chi-tieu';
const DB_VER  = 2;

export const STORE = {
  tx: 'transactions',
  cat: 'categories',
  rule: 'rules',
  setting: 'settings',
  tomb: 'tombstones',      // bản ghi đã xoá — để đồng bộ không "hồi sinh" chúng
};

let _db = null;

export function open() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE.tx)) {
        const s = db.createObjectStore(STORE.tx, { keyPath: 'id' });
        s.createIndex('dayKey', 'dayKey');
        s.createIndex('monthKey', 'monthKey');
        s.createIndex('yearKey', 'yearKey');
        s.createIndex('categoryId', 'categoryId');
        s.createIndex('ts', 'ts');
        s.createIndex('hash', 'hash');
      }
      if (!db.objectStoreNames.contains(STORE.cat)) {
        db.createObjectStore(STORE.cat, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE.rule)) {
        const s = db.createObjectStore(STORE.rule, { keyPath: 'id' });
        s.createIndex('key', 'key', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE.setting)) {
        db.createObjectStore(STORE.setting, { keyPath: 'k' });
      }
      if (!db.objectStoreNames.contains(STORE.tomb)) {
        db.createObjectStore(STORE.tomb, { keyPath: 'key' });   // key = "tx:<id>" / "cat:<id>"
      }
      void e;
    };
    req.onsuccess = () => {
      _db = req.result;
      _db.onversionchange = () => { _db.close(); _db = null; };
      resolve(_db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB đang bị khoá bởi một tab khác.'));
  });
}

function tx(store, mode = 'readonly') {
  return open().then(db => db.transaction(store, mode).objectStore(store));
}
const wrap = req => new Promise((res, rej) => {
  req.onsuccess = () => res(req.result);
  req.onerror = () => rej(req.error);
});

export const get      = (store, key)  => tx(store).then(s => wrap(s.get(key)));
export const all      = (store)       => tx(store).then(s => wrap(s.getAll()));
export const put      = (store, val)  => tx(store, 'readwrite').then(s => wrap(s.put(val)));
export const del      = (store, key)  => tx(store, 'readwrite').then(s => wrap(s.delete(key)));
export const clear    = (store)       => tx(store, 'readwrite').then(s => wrap(s.clear()));
export const count    = (store)       => tx(store).then(s => wrap(s.count()));

export function putMany(store, vals) {
  return open().then(db => new Promise((res, rej) => {
    const t = db.transaction(store, 'readwrite');
    const s = t.objectStore(store);
    for (const v of vals) s.put(v);
    t.oncomplete = () => res(vals.length);
    t.onerror = () => rej(t.error);
  }));
}

export function byIndex(store, index, query) {
  return tx(store).then(s => wrap(s.index(index).getAll(query)));
}

/** Lấy giao dịch theo khoảng khoá chuỗi, ví dụ monthKey '2026-01'..'2026-12' */
export function byIndexRange(store, index, lower, upper) {
  return tx(store).then(s => wrap(s.index(index).getAll(IDBKeyRange.bound(lower, upper))));
}

/* ---------- settings tiện dụng ---------- */
export async function getSetting(k, fallback = null) {
  const r = await get(STORE.setting, k);
  return r === undefined ? fallback : (r?.v ?? fallback);
}
export const setSetting = (k, v) => put(STORE.setting, { k, v });

/** Xoá sạch toàn bộ dữ liệu (dùng cho "khôi phục cài đặt gốc") */
export async function wipe() {
  for (const s of Object.values(STORE)) await clear(s);
}
