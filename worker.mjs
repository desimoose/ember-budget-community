const cacheName = 'ember-budget-web-2.2.0';
const cache = globalThis.caches;
// Ember's own shell caches: the 1.x names (-v11-2) and the versioned names from 2.0.0 on.
const emberCache = /^ember-budget-(web|shell)-(?:v\d+(?:-\d+)?|\d+\.\d+\.\d+)$/;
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
          keys.filter((k) => emberCache.test(k) && k !== cacheName).map((k) => cache.delete(k)),
        ),
      )
      .then(() => globalThis.clients.claim()),
  ),
);
globalThis.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin)
    return;
  event.respondWith(
    fetch(event.request, { signal: globalThis.AbortSignal?.timeout?.(8000) })
      .then((response) => {
        if (response.status >= 500) throw Error('Host unavailable');
        return response;
      })
      .catch(async (error) => {
        const cached = await (
          await cache.open(cacheName)
        ).match(event.request, { ignoreSearch: event.request.mode === 'navigate' });
        if (!cached) throw error;
        return cached;
      }),
  );
});
