// Çevrimdışı çalışma için uygulama kabuğunu önbelleğe alır.
const CACHE = 'lojimind-foto-v3';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/renderer.js', 'js/settings.js', 'js/panels.js', 'js/crop.js', 'js/masks.js',
  'js/ui.js', 'js/db.js', 'js/curve.js', 'js/color.js',
  'js/heal.js', 'js/inpaint-worker.js', 'js/analyze.js', 'js/ai.js', 'js/ai-worker.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  // ağ öncelikli, çevrimdışıyken önbellek
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok && new URL(e.request.url).origin === location.origin) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
