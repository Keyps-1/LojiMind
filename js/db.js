// IndexedDB: fotoğraflar (orijinal dosya + ayarlar + küçük resim) cihazda saklanır.
const DB_NAME = 'lojimind-foto';
const STORE = 'photos';
let dbp;

function open() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const st = t.objectStore(STORE);
    const out = fn(st);
    t.oncomplete = () => res(out && 'result' in out ? out.result : out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export const db = {
  all: () => tx('readonly', st => st.getAll()).then(list => list.sort((a, b) => b.created - a.created)),
  get: (id) => tx('readonly', st => st.get(id)),
  put: (rec) => tx('readwrite', st => st.put(rec)),
  del: (id) => tx('readwrite', st => st.delete(id)),
};
