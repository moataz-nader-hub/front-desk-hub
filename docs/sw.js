// Offline app shell. Bump VERSION on every release so phones fetch the new files.
const VERSION = '2.0.0-mx9iln10';
const CACHE = 'hub-' + VERSION;
const SHELL = ['./', 'index.html', 'main.js', 'main.css', 'host.js', 'main.js?v=' + VERSION, 'main.css?v=' + VERSION, 'host.js?v=' + VERSION, 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('hub-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('message', (e) => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return; // Firebase, Google Fonts, relay: always network
  if (r.mode === 'navigate') {
    e.respondWith(Promise.race([fetch(r).then((res) => { const cp = res.clone(); caches.open(CACHE).then((c) => c.put('index.html', cp)); return res; }), new Promise((_, rej) => setTimeout(rej, 1200))]).catch(() => caches.match('index.html').then((m) => m || fetch(r)))); // slow or no network: open from the cached shell
    return;
  }
  e.respondWith(caches.match(r).then((hit) => hit || fetch(r).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(r, cp)); } return res; })));
});
