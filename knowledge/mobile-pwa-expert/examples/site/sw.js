// App-shell pre-cache + network-first navigation with offline fallback.
// Console and API auth routes are never cached.
const VERSION = "v1";
const SHELL = `shell-${VERSION}`;
const SHELL_URLS = ["/", "/index.html", "/install.js", "/manifest.webmanifest", "/icons/icon-192.png"];
const NEVER_CACHE = [/^\/console(\/|$)/, /^\/api\/(login|logout|agents|jobs|proposals)/];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_URLS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== SHELL) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  if (NEVER_CACHE.some((re) => re.test(url.pathname))) return; // straight to network
  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request).catch(() => caches.match("/index.html")));
    return;
  }
  event.respondWith(caches.match(event.request).then((hit) => hit || fetch(event.request)));
});
