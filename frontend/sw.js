// Only public assets belong in this cache. Never store account or sync responses.
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      // addAll commits atomically. A deployment in progress must not mix builds.
      const requests = Object.entries(manifest).map(
        ([path, integrity]) =>
          new Request(path, {
            integrity,
            cache: "reload",
            credentials: "omit",
            redirect: "error",
          }),
      );
      await cache.addAll(requests);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      for (const name of await caches.keys()) {
        if (/^bear-app-[0-9a-f]{16}$/.test(name) && name !== version)
          await caches.delete(name);
      }
      for (const client of await self.clients.matchAll({ type: "window" })) {
        if (new URL(client.url).pathname === "/app")
          client.postMessage({
            type: "bear-app-ready",
            files: Object.keys(manifest),
          });
      }
    })(),
  );
});

async function navigate(request) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(request, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.status >= 400 && response.status < 500) return response;
    if (
      response.ok &&
      response.headers.get("content-type")?.includes("text/html")
    ) {
      // A proxy can return a 200 error page, or drop the connection mid-body.
      const html = await response.clone().text();
      if (html.includes('id="root"') && html.includes("</html>"))
        return response;
    }
    return (await caches.match("/app", { cacheName: version })) || response;
  } catch {
    return (
      (await caches.match("/app", { cacheName: version })) || Response.error()
    );
  } finally {
    clearTimeout(timeout);
  }
}
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== location.origin ||
    request.headers.has("Authorization") ||
    request.headers.has("Range")
  )
    return;
  if (url.pathname === "/app" && request.mode === "navigate") {
    event.respondWith(navigate(request));
    return;
  }
  if (url.search || url.pathname === "/app") return;
  const font = /^\/assets\/[\w.-]+\.woff2$/.test(url.pathname);
  if (!font && !Object.hasOwn(manifest, url.pathname)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(version);
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok && font)
        await cache.put(request, response.clone()).catch(() => {});
      return response;
    })(),
  );
});
