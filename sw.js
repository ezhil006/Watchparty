// Service Worker: caches ONLY the static app shell for instant offline startup.
// Explicitly excludes WebSocket traffic, /health, and blob: video URLs.

const CACHE_NAME = "watchparty-shell-v1";
const APP_SHELL = [
  "/",
  "/index.html",
  "/styles.css",
  "/app.js",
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

  // Never intercept non-http(s) schemes (e.g. blob:, data:, ws:, wss:)
  const url = new URL(req.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (url.origin !== self.location.origin) return;
  if (req.headers.get("upgrade") === "websocket") return;

  // Normalize query strings like /?room=ABC123 to the cached "/" shell
  const cachePath = url.pathname === "/" ? "/" : url.pathname;
  if (!SHELL_SET.has(cachePath)) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async cache => {
      const cached = await cache.match(cachePath);
      const networkPromise = fetch(req)
        .then(res => {
          if (res && res.ok) {
            cache.put(cachePath, res.clone());
          }
          return res;
        })
        .catch(() => null);

      return cached || (await networkPromise) || new Response("Offline", { status: 503 });
    })
  );
});
