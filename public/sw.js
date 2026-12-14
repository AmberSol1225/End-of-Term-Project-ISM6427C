// SoFlo Plates service worker. Deny by default (docs/02-pwa-installability.md 2.3).
// Only the requests allowed below are handled; everything else returns WITHOUT respondWith(),
// so the browser goes straight to the network and nothing is stored.
// BUMP `VERSION` ON EVERY RELEASE that changes any shell file (HTML/CSS/JS/icons/manifest).
const VERSION = "v1";

// ---- One list of app-shell files, pre-cached at install. Missing files are tolerated. ----
const SHELL_URLS = [
  "/",
  "/index.html",
  "/offline.html",
  "/css/tokens.css",
  "/css/app.css",
  "/js/app.js",
  "/js/api.js",
  "/js/router.js",
  "/js/install.js",
  "/js/sw-register.js",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon-180.png",
  "/icons/favicon.svg",
  "/icons/favicon-32.png",
];

const SHELL = `shell-${VERSION}`;
const API = `api-${VERSION}`;
const IMG = "img";     // unversioned: survives releases, capped
const SAVED = "saved"; // unversioned: user's saved recipes, kept until removed
const KEEP = new Set([SHELL, API, IMG, SAVED]);

const IMG_MAX = 60;
const API_MAX = 150;
const NAV_TIMEOUT_MS = 4000;
const MEAL_IMG_PREFIX = "https://www.themealdb.com/images/";

// NEVER touch these (checked first; pass straight to the network, no respondWith).
const NEVER = [
  /^\/api\/(me|config)(\/|$)/,
  /^\/api\/(agents|jobs|proposals|agent-job-run)/,
  /^\/console(\/|$)/,
  /^\/js\/console\//,       // console client code is never served from cache
  /^\/auth(\/|$)/,
  /^\/reset-password(\/|$)/,
  /^\/vendor(\/|$)/,
];
// Stale-while-revalidate, same-origin GET only.
const API_ALLOW = [/^\/api\/restaurants(\/|$)/, /^\/api\/meal\//, /^\/api\/today(\/|$)/, /^\/api\/search(\/|$)/];
// Static public assets, cache-first (filled at install and lazily).
const STATIC_ALLOW = /^\/(css|js|icons|screens)\//;

// ------------------------------------------------------------------ lifecycle
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // Per-item add so one missing file (files arrive in later waves) never fails the install.
    await Promise.all(SHELL_URLS.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: "reload" }));
        if (res.ok) await cache.put(url, res);
      } catch { /* offline during install or file not there yet */ }
    }));
    // No skipWaiting(): the page asks via {type:"SKIP_WAITING"} after the user taps Reload.
    if (self.registration.active) await broadcast({ type: "UPDATE_READY", version: VERSION });
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (!KEEP.has(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

async function broadcast(msg) {
  for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage(msg);
}

// ------------------------------------------------------------------ messages
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") { self.skipWaiting(); return; }
  if (data.type === "SAVE_MEAL") {
    const reply = (r) => { if (event.ports && event.ports[0]) event.ports[0].postMessage(r); };
    event.waitUntil(saveMeal(data.id, data.image).then(reply, () => reply({ ok: false, error: "network" })));
  } else if (data.type === "GET_VERSION" && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: VERSION });
  }
});

// "Save for offline": /api/meal/:id JSON + its image (must be a TheMealDB image URL) into `saved`.
async function saveMeal(id, image) {
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(String(id))) return { ok: false, error: "bad_id" };
  const cache = await caches.open(SAVED);
  const key = `/api/meal/${encodeURIComponent(id)}`;
  const res = await fetch(key, { headers: { accept: "application/json" } });
  if (!res.ok) return { ok: false, error: "http_" + res.status };
  await cache.put(key, res);
  if (typeof image === "string" && image.startsWith(MEAL_IMG_PREFIX)) {
    try { await cache.put(image, await fetch(new Request(image, { mode: "no-cors" }))); } catch { /* image optional */ }
  }
  return { ok: true };
}

// ------------------------------------------------------------------ fetch
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.headers.has("authorization")) return;
  const url = new URL(req.url);

  if (url.origin !== self.location.origin) {
    // The only cross-origin thing we touch: TheMealDB meal/ingredient images.
    if (url.href.startsWith(MEAL_IMG_PREFIX)) event.respondWith(imageStrategy(req));
    return; // Supabase, Google, YouTube and the rest: untouched
  }
  const path = url.pathname;
  if (NEVER.some((re) => re.test(path))) return;

  if (req.mode === "navigate") { event.respondWith(navigationStrategy(req, path)); return; }
  if (API_ALLOW.some((re) => re.test(path))) { event.respondWith(apiStrategy(req)); return; }
  if (path === "/manifest.webmanifest" || STATIC_ALLOW.test(path) || path === "/offline.html") {
    event.respondWith(staticStrategy(req));
  }
  // anything else: not handled (network)
});

function cacheable(res) {
  if (!res || res.status !== 200 || res.type === "error") return false;
  const cc = (res.headers.get("cache-control") || "").toLowerCase();
  if (cc.includes("no-store") || cc.includes("private")) return false;
  if (res.headers.has("set-cookie")) return false;
  return true;
}

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]); // oldest first
}

async function navigationStrategy(req, path) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), NAV_TIMEOUT_MS);
    try { return await fetch(req, { signal: ctrl.signal }); } finally { clearTimeout(timer); }
  } catch {
    const shell = await caches.open(SHELL);
    if (path === "/" || path === "/index.html") {
      const home = (await shell.match("/index.html")) || (await shell.match("/"));
      if (home) return home;
    }
    return (await shell.match("/offline.html")) ||
      new Response("You're offline.", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}

async function staticStrategy(req) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (cacheable(res)) cache.put(req, res.clone());
  return res;
}

async function apiStrategy(req) {
  const cache = await caches.open(API);
  const saved = await caches.open(SAVED);
  const cached = (await cache.match(req)) || (await saved.match(req));
  const refresh = fetch(req).then((res) => {
    if (cacheable(res)) {
      cache.put(req, res.clone()).then(() => trim(API, API_MAX));
    }
    return res;
  });
  if (cached) { refresh.catch(() => {}); return cached; } // stale now, fresh next time
  try { return await refresh; } catch {
    return new Response(JSON.stringify({ error: "offline" }), {
      status: 503, headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }
}

async function imageStrategy(req) {
  const saved = await caches.open(SAVED);
  const img = await caches.open(IMG);
  const hit = (await saved.match(req)) || (await img.match(req));
  if (hit) return hit;
  const res = await fetch(req);
  // Cross-origin <img> loads are opaque (status 0); cache those and ordinary 200s.
  if (res.type === "opaque" || res.ok) {
    await img.put(req, res.clone());
    await trim(IMG, IMG_MAX);
  }
  return res;
}
