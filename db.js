/* Baisa — local IndexedDB storage. Everything stays on the device. */
(function (root) {
  'use strict';
  const DB_NAME = 'baisa';
  const DB_VERSION = 1;
  const STORES = {
    meta: { keyPath: 'key' },
    spaces: { keyPath: 'id' },
    categories: { keyPath: 'id', indexes: ['spaceId'] },
    transactions: { keyPath: 'id', indexes: ['spaceId', 'date'] },
    receipts: { keyPath: 'id' },
    budgets: { keyPath: 'id', indexes: ['spaceId', 'month'] },
    goals: { keyPath: 'id', indexes: ['spaceId'] },
    goalEntries: { keyPath: 'id', indexes: ['spaceId', 'goalId'] },
    recurring: { keyPath: 'id', indexes: ['spaceId'] },
  };
  const DATA_STORES = Object.keys(STORES).filter((s) => s !== 'meta');
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const [name, cfg] of Object.entries(STORES)) {
          if (db.objectStoreNames.contains(name)) continue;
          const os = db.createObjectStore(name, { keyPath: cfg.keyPath });
          (cfg.indexes || []).forEach((ix) => os.createIndex(ix, ix));
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); location.reload(); };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Database blocked — close other tabs of this app.'));
    });
    return dbp;
  }
  const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('aborted')); });
  const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  async function get(store, key) { const db = await open(); return reqP(db.transaction(store).objectStore(store).get(key)); }
  async function all(store) { const db = await open(); return reqP(db.transaction(store).objectStore(store).getAll()); }
  async function byIndex(store, index, value) { const db = await open(); return reqP(db.transaction(store).objectStore(store).index(index).getAll(value)); }
  async function put(store, value) { const db = await open(); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(value); await done(tx); return value; }
  async function putMany(store, values) { const db = await open(); const tx = db.transaction(store, 'readwrite'); const os = tx.objectStore(store); values.forEach((v) => os.put(v)); await done(tx); }
  async function del(store, key) { const db = await open(); const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).delete(key); await done(tx); }

  async function getMeta(key, fallback) { const r = await get('meta', key); return r ? r.value : fallback; }
  async function setMeta(key, value) { return put('meta', { key, value }); }

  // Atomic multi-store write: ops = [{store, put?: value, del?: key}]
  async function batch(ops) {
    const db = await open();
    const names = [...new Set(ops.map((o) => o.store))];
    const tx = db.transaction(names, 'readwrite');
    for (const o of ops) { const os = tx.objectStore(o.store); if (o.del !== undefined) os.delete(o.del); else os.put(o.put); }
    await done(tx);
  }

  async function dumpAll() {
    const out = {};
    for (const s of Object.keys(STORES)) out[s] = await all(s);
    return out;
  }
  // Replace everything (inside one transaction so a failure leaves old data intact)
  async function replaceAll(data) {
    const db = await open();
    const names = Object.keys(STORES);
    const tx = db.transaction(names, 'readwrite');
    for (const s of names) { const os = tx.objectStore(s); os.clear(); (data[s] || []).forEach((v) => os.put(v)); }
    await done(tx);
  }
  async function mergeAll(data) {
    const db = await open();
    const names = Object.keys(STORES).filter((s) => s !== 'meta');
    const tx = db.transaction(names, 'readwrite');
    for (const s of names) { const os = tx.objectStore(s); (data[s] || []).forEach((v) => os.put(v)); }
    await done(tx);
  }
  async function wipe() { const db = await open(); const names = Object.keys(STORES); const tx = db.transaction(names, 'readwrite'); names.forEach((s) => tx.objectStore(s).clear()); await done(tx); }

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

  root.DB = { open, get, all, byIndex, put, putMany, del, getMeta, setMeta, batch, dumpAll, replaceAll, mergeAll, wipe, uid, STORES, DATA_STORES, DB_VERSION };
})(self);
