// Service Worker: network-first for HTML navigation (falling back to cache offline),
// cache-first for hashed Vite /assets/* and static PWA shell files.
// Explicitly excludes WebSocket traffic, /health, and blob: video URLs.

const CACHE_NAME = "watchparty-vite-shell-v10";
const APP_SHELL = [
  "/",
  "/index.html",
  "/hash-worker.js",
  "/manifest.json",
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
];
const SHELL_SET = new Set(APP_SHELL);

self.addEventListener("install", event => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (url.origin !== self.location.origin) return;
  if (req.headers.get("upgrade") === "websocket") return;
  if (url.pathname === "/health") return;

  const cachePath = url.pathname === "/" ? "/" : url.pathname;
  const isHtml = cachePath === "/" || cachePath === "/index.html";
  const isAsset = cachePath.startsWith("/assets/");
  if (!isHtml && !isAsset && !SHELL_SET.has(cachePath)) return;

  if (isHtml) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async cache => {
        try {
          const res = await fetch(req);
          if (res && res.ok) {
            cache.put("/", res.clone());
            cache.put("/index.html", res.clone());
          }
          return res;
        } catch {
          return (await cache.match("/")) || (await cache.match("/index.html")) || new Response("Offline", { status: 503 });
        }
      })
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then(async cache => {
      const cached = await cache.match(cachePath);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          cache.put(cachePath, res.clone());
        }
        return res;
      } catch {
        return new Response("Offline", { status: 503 });
      }
    })
  );
});
