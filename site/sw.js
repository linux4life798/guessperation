// Scope all caches and requests to this installation, even on a shared host.
const PREFIX = `guessperation:${self.registration.scope}:`;
const OLD_PREFIX = `pass-it:${self.registration.scope}:`;
const CACHE = `${PREFIX}v10`;
// Cache the canonical directory URL. Some mounted static servers redirect
// explicit index.html requests outside the app's subdirectory.
const ASSETS = [
  './',
  './styles.css',
  './core.js',
  './app.js',
  './sound.js',
  './storage.js',
  './words.json',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
];
self.addEventListener('install', (event) => {
  // A new release must not pin an older response from the HTTP cache.
  const fresh = ASSETS.map((path) => new Request(path, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(fresh)));
  // Do not force a new worker over a running game. Updates apply next visit.
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name !== CACHE && (name.startsWith(PREFIX) || name.startsWith(OLD_PREFIX)))
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (!url.href.startsWith(self.registration.scope) || url.origin !== self.location.origin) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(event.request, { ignoreSearch: true });
      if (cached) return cached;
      try {
        return await fetch(event.request);
      } catch (error) {
        if (event.request.mode === 'navigate') return await cache.match('./');
        throw error;
      }
    })()
  );
});
