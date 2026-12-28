// Dane zostają w tej przeglądarce (IndexedDB).
let opening;
function db() {
  return opening ??= new Promise((ok, bad) => {
    const r = indexedDB.open('obd-app', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('codes', { keyPath: 'id' });
      r.result.createObjectStore('trips', { keyPath: 'id' });
      r.result.createObjectStore('rows', { autoIncrement: true }).createIndex('trip', 'trip');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { opening = null; bad(r.error); };
  });
}

// Rozwiązuje się dopiero po zapisaniu całej transakcji.
async function tx(names, mode, fn) {
  const t = (await db()).transaction(names, mode);
  return new Promise((ok, bad) => {
    let req;
    t.oncomplete = () => ok(req?.result);
    t.onerror = t.onabort = () => bad(t.error);
    req = fn(t);
  });
}

export const store = {
  put: (name, item) => tx([name], 'readwrite', t => t.objectStore(name).put(item)),
  list: async name => (await tx([name], 'readonly', t => t.objectStore(name).getAll())).reverse(),
  addRows: (trip, text) => tx(['rows'], 'readwrite', t => t.objectStore('rows').add({ trip, text })),
  rows: async trip => (await tx(['rows'], 'readonly', t => t.objectStore('rows').index('trip').getAll(trip))).map(r => r.text),
  remove: (name, id) => tx(name === 'trips' ? ['trips', 'rows'] : [name], 'readwrite', t => {
    t.objectStore(name).delete(id);
    if (name === 'trips') t.objectStore('rows').index('trip').openCursor(id).onsuccess = e => {
      const c = e.target.result;
      if (c) { c.delete(); c.continue(); }
    };
  }),
};
