/// <reference lib="webworker" />
// Service worker: precaches the app shell and assets so everything works offline.
// The build replaces these placeholders with the version and the list of files.

declare const __BUILD_VERSION__: string;
declare const __PRECACHE__: string[];

const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `piano-scales-${__BUILD_VERSION__}`;
const INDEX = new URL("./", sw.registration.scope).href;

sw.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(__PRECACHE__.map((path) => new URL(path, sw.registration.scope).href));
      await sw.skipWaiting();
    })(),
  );
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith("piano-scales-") && key !== CACHE) await caches.delete(key);
      }
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== sw.location.origin) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // Navigations always get the app shell, so deep links work offline.
      const key = request.mode === "navigate" ? INDEX : request;
      const cached = await cache.match(key, { ignoreSearch: request.mode === "navigate" });
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type === "basic") await cache.put(request, response.clone());
      return response;
    })(),
  );
});
