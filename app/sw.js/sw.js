/* KILL SWITCH — build __BUILD_ID__
   This worker used to intercept navigations/assets. Repeated live reports of
   "sign in, refresh, logged out" survived four targeted fixes, while
   server-side simulation proved the session cookie flow is correct — the
   remaining suspect is a worker (possibly an old build still controlling a
   tab) sitting between navigation responses and the cookie jar.
   So the worker now removes itself: on activate it clears every cache,
   unregisters, and reloads open clients once so they run worker-free.
   components/pwa-register.tsx no longer registers a new worker; it only
   unregisters any that remain. Offline/PWA caching is sacrificed until
   auth persistence is proven stable without a worker. */
self.addEventListener("install", (event) => { event.waitUntil(self.skipWaiting()); });
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    try { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); } catch {}
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: "window" });
    for (const client of clients) { try { client.navigate(client.url); } catch {} }
  })());
});
self.addEventListener("fetch", () => {});
