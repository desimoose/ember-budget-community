const cacheName = 'ember-budget-web-v10-3';
const cache = globalThis.caches;
globalThis.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const response = await fetch('./assets.json', { cache: 'reload' });
      if (!response.ok) throw Error('App files unavailable.');
      const files = await response.json();
      const store = await cache.open(cacheName);
      await store.addAll(['./', ...files.map((file) => './' + file)]);
      await globalThis.skipWaiting();
    })(),
  );
});
globalThis.addEventListener('activate', (e) =>
  e.waitUntil(
    cache
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('ember-budget-web-') && k !== cacheName)
            .map((k) => cache.delete(k)),
        ),
      )
      .then(() => globalThis.clients.claim()),
  ),
);
globalThis.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin)
    return;
  event.respondWith(
    fetch(event.request).catch(async (error) => {
      const cached = await (
        await cache.open(cacheName)
      ).match(event.request, { ignoreSearch: event.request.mode === 'navigate' });
      if (!cached) throw error;
      return cached;
    }),
  );
});
