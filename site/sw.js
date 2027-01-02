const CACHE = 'radar-gm-v25-2-wind';
const SHELL = [
  './', './index.html', './styles.css', './v4.css', './visual.css', './theme-v17.css', './native.css', './dashboard.css', './radar-map.css', './radar-map.js', './native.js', './app.js', './cptec.js', './v4.js', './v5.js', './tracking.js', './tracking-panel.js', './directions.js', './visual.js', './data/guardamor/v5.json', './privacy.html', './support.html', './manifest.webmanifest',
  './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith("radar-gm-") && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  if (url.origin !== location.origin || event.request.method !== "GET") return;
  const key = new URL(url);
  key.search = "";
  if (!SHELL.some(item => new URL(item, self.registration.scope).href === key.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(event.request);
      if (response.ok) await cache.put(key.href, response.clone()).catch(() => {});
      return response;
    } catch {
      return await cache.match(key.href) || Response.error();
    }
  })());
});
