// Po pierwszym wejściu apka działa bez internetu. Najpierw sieć, w razie braku kopia.
const CACHE = 'obd-app-v2';
const FILES = ['./', 'style.css', 'icon.svg', ...['app', 'brands', 'dtc', 'elm', 'obd', 'session', 'sim', 'store', 'ble', 'knowledge', 'units'].map(f => `js/${f}.js`),
  ...['dtc', 'brand-dtc', 'units'].map(f => `data/${f}.json`)];
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
});
self.addEventListener('activate', e => e.waitUntil(Promise.all([self.clients.claim(), caches.delete('obd-app-v1')])));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const r = await fetch(e.request.url, { cache: 'no-cache' });
      if (r.ok) e.waitUntil(cache.put(e.request.url, r.clone()));
      return r;
    } catch (err) {
      const hit = await cache.match(e.request.url, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
