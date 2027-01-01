const CACHE = 'saber-v1';
const ASSETS = [
  './', './index.html', './saber.css', './saber.js', './manifest.webmanifest',
  './icons/hilt.svg', './icons/saber.svg', './icons/apple-touch-icon.png',
  './icons/saber-192.png', './icons/saber-512.png',
  './audio/ignite.mp3', './audio/hum.wav', './audio/swing-fast.mp3',
  './audio/swing-heavy.mp3', './audio/retract.mp3',
];
const urls = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(
    ASSETS.map(path => new Request(new URL(path, self.registration.scope), { cache: 'reload' })),
  )));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('saber-') && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const asset = `${url.origin}${url.pathname}`;
  if (!urls.has(asset) || request.headers.has('range')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) {
        try { await cache.put(asset, response.clone()); } catch { /* Cache storage can be unavailable. */ }
      }
      return response;
    } catch {
      return (await cache.match(asset)) ?? Response.error();
    }
  })());
});
