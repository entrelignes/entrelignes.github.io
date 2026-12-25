const CACHE_NAME = 'avreader-v12';
const APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './boot.js',
  './app.js',
  './db.js',
  './zip.js',
  './markdown.js',
  './readerHelpers.js',
  './manifest.webmanifest',
  './icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const fresh = await fetch(request);
          // Safari refuses a redirected page served from the cache.
          if (fresh && fresh.ok && !fresh.redirected) {
            await cache.put('./index.html', fresh.clone());
          }
          return fresh;
        } catch (err) {
          const fallback =
            (await cache.match(request, { ignoreSearch: true })) ||
            (await cache.match('./index.html'));
          if (fallback) return fallback;
          throw err;
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      const revalidate = fetch(request)
        .then(async (fresh) => {
          if (fresh && fresh.ok) {
            await cache.put(request, fresh.clone());
          }
          return fresh;
        })
        .catch((err) => {
          if (cached) return cached;
          throw err;
        });

      if (cached) {
        if (typeof event.waitUntil === 'function') event.waitUntil(revalidate);
        return cached;
      }

      try {
        return await revalidate;
      } catch (err) {
        const fallback = await cache.match(request, { ignoreSearch: true });
        if (fallback) return fallback;
        throw err;
      }
    })(),
  );
});
