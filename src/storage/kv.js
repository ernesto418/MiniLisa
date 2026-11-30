// Tiny IndexedDB key/value store (remembered folders and settings).

// ---------- IndexedDB ----------
let dbp;

function db() {
  dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('rag-notas', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}

async function kvGet(k) { const d = await db(); return new Promise((res, rej) => { const r = d.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

async function kvSet(k, v) {
  try { const d = await db(); await new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }
  catch (e) { console.warn('No se pudo recordar', k, e); }
}

async function kvDel(k) { const d = await db(); return new Promise((res) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = () => res(); t.onerror = () => res(); }); }

export { dbp, db, kvGet, kvSet, kvDel };
