// Only cache the public app shell. Credentials and task traffic bypass this handler.
self.addEventListener("install", (e) =>
  e.waitUntil(caches.open(version).then((c) => c.addAll(files))),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith("bear-app-") && name !== version)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (
    e.request.method !== "GET" ||
    url.origin !== location.origin ||
    url.search ||
    e.request.headers.has("Authorization")
  )
    return;
  const font = /^\/assets\/[\w.-]+\.woff2$/.test(url.pathname);
  if (!font && !files.includes(url.pathname)) return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(version);
      const hit = await cache.match(e.request);
      if (hit) return hit;
      const response = await fetch(e.request);
      if (response.ok && font) await cache.put(e.request, response.clone());
      return response;
    })(),
  );
});
