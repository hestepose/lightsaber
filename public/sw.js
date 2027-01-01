const CACHE = 'saber-v22';
const fontFiles = ['hum.wav', 'swing-low.wav', 'swing-high.wav', 'ignite.mp3', 'retract.mp3',
  'clash-1.mp3', 'clash-2.mp3', 'clash-3.mp3', 'CREDITS.txt', 'LICENSE.txt'];
const ASSETS = [
  './', './index.html', './saber.css', './saber.css?v=21', './saber.js', './saber.js?v=22',
  './motion.js', './motion.js?v=22', './sound.js', './manifest.webmanifest',
  './effects.js', './plasma.js', './wake.js', './torch.js',
  './icons/hilt-classic.svg', './icons/hilt-curved.svg', './icons/hilt-guard.svg',
  './icons/hilt-thin-neck.svg', './icons/hilt-scavenger.svg', './icons/hilt-sentinel.svg',
  './icons/launch-saber.svg', './icons/launch-saber-180.png', './icons/launch-saber-192.png', './icons/launch-saber-512.png',
  ...['coda', 'teensy'].flatMap(font => fontFiles.map(file => `./audio/${font}/${file}`)),
];
const urls = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(
    ASSETS.map(path => new Request(new URL(path, self.registration.scope), { cache: 'reload' })),
  )).then(() => self.skipWaiting()));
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
  const navigation = request.mode === 'navigate';
  // Navigation queries share the app shell; asset query strings identify specific revisions.
  const asset = navigation ? `${url.origin}${url.pathname}` : url.href;
  if (!urls.has(asset) || request.headers.has('range')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (!navigation && url.search) {
      const cached = await cache.match(asset);
      if (cached) return cached;
    }
    try {
      const response = navigation ? await fetch(request, { cache: 'no-cache' }) : await fetch(request);
      if (response.ok) {
        try { await cache.put(asset, response.clone()); } catch { /* Cache storage can be unavailable. */ }
      }
      return response;
    } catch {
      return (await cache.match(asset)) ?? Response.error();
    }
  })());
});
