// Lets the app open without internet. It keeps only the app's own files and never sees requests to the two services.
const CACHE = 'bothwise';
const FILES = ['./', 'app.js', 'core.js', 'store.js', 'style.css', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // The newest version wins, checked each time so old and new files never mix. The saved copy is for when there is no connection.
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(async r => {
    if (r.ok) (await caches.open(CACHE)).put(e.request, r.clone());
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error()));
});
