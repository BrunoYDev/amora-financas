const version = "amora-shell-31";
const files = ["/", "/ui.js", "/engine.js", "/planning.js", "/style.css", "/pwa.js",
  "/amora-glass-192.png", "/amora-glass-512.png", "/amora-badge.png", "/manifest.webmanifest"];
self.addEventListener("install", e => e.waitUntil((async () => {
  const cache = await caches.open(version);
  await cache.addAll(files);
  await self.skipWaiting();
})()));
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys())
    if (k.startsWith("amora-shell-") && k !== version) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin ||
      !files.includes(url.pathname) || url.search) return;
  e.respondWith((async () => {
    try {
      const response = await fetch(e.request);
      if (response.ok) return response;
    } catch {}
    return (await caches.match(e.request)) || Response.error();
  })());
});

self.addEventListener("push", event => {
  event.waitUntil((async () => {
    await self.registration.showNotification("Amora", {
      body:"Dados atualizados. Toque para conferir.",
      icon:"/amora-glass-192.png", badge:"/amora-badge.png", tag:"amora-update", renotify:true
    });
    for (const client of await self.clients.matchAll({type:"window"}))
      client.postMessage({type:"amora-update"});
  })());
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const targets = await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const current = targets.find(c=>new URL(c.url).origin===self.location.origin);
    if (current) {
      current.postMessage({type:"amora-update"});
      return current.focus();
    }
    return self.clients.openWindow("/");
  })());
});
