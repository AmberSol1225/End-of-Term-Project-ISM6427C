// Registers /sw.js and exposes the update + "Save for offline" helpers.
// ES module. No inline script needed: import it from js/app.js.
//
//   import { registerServiceWorker, onUpdateAvailable, applyUpdate,
//            saveForOffline, removeSaved, listSaved } from "/js/sw-register.js";
//
// Update flow (docs/02 section 2.3, service-worker-offline skill): a new worker installs and WAITS.
// We dispatch a window event "pwa:update-available"; the UI shows a toast with a Reload button that
// calls applyUpdate(). The page reloads once on controllerchange.

export const UPDATE_EVENT = "pwa:update-available";
const SAVED_CACHE = "saved";
let registration = null;
let reloading = false;
// Only reload after an UPDATE (a controller existed before). The first install also fires controllerchange.
let hadController = false;

function announceIfWaiting(reg) {
  if (reg.waiting && navigator.serviceWorker.controller) {
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: { applyUpdate } }));
  }
}

export async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    if (!registration) return null;
  } catch (err) {
    console.warn("Service worker registration failed", err);
    return null;
  }
  hadController = Boolean(navigator.serviceWorker.controller);
  announceIfWaiting(registration);
  registration.addEventListener("updatefound", () => {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed") announceIfWaiting(registration);
    });
  });
  // Message from the worker (UPDATE_READY) is a second path to the same event.
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data && event.data.type === "UPDATE_READY") announceIfWaiting(registration);
  });
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloading) return;
    if (!hadController) { hadController = true; return; } // first install: the worker just took over
    reloading = true;
    location.reload();
  });
  // Every console approval redeploys production, so look for a new worker when the app returns to view.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") registration.update().catch(() => {});
  });
  return registration;
}

/** Subscribe to "update available". Returns an unsubscribe function. cb receives {applyUpdate}. */
export function onUpdateAvailable(cb) {
  const handler = (e) => cb(e.detail);
  window.addEventListener(UPDATE_EVENT, handler);
  // If a worker was already waiting before the listener was attached.
  if (registration) announceIfWaiting(registration);
  return () => window.removeEventListener(UPDATE_EVENT, handler);
}

/** Activate the waiting worker; the page reloads on controllerchange. */
export function applyUpdate() {
  if (registration && registration.waiting) registration.waiting.postMessage({ type: "SKIP_WAITING" });
}

const validId = (id) => /^[A-Za-z0-9_-]{1,32}$/.test(String(id));

/**
 * Save a recipe for offline use: caches GET /api/meal/:id and the image (pass the /medium URL).
 * Resolves {ok:boolean, error?:string}. Show the result in an aria-live status.
 */
export async function saveForOffline(id, imageUrl) {
  if (!validId(id)) return { ok: false, error: "bad_id" };
  const controller = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (controller) {
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve({ ok: false, error: "timeout" }), 15000);
      channel.port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data); };
      controller.postMessage({ type: "SAVE_MEAL", id: String(id), image: imageUrl || null }, [channel.port2]);
    });
  }
  // First visit (worker not controlling yet): cache the JSON from the page. The image is skipped on purpose:
  // the CSP connect-src does not allow www.themealdb.com, and <img> loads are cached by the worker later.
  try {
    const cache = await caches.open(SAVED_CACHE);
    const res = await fetch(`/api/meal/${encodeURIComponent(id)}`);
    if (!res.ok) return { ok: false, error: "http_" + res.status };
    await cache.put(`/api/meal/${encodeURIComponent(id)}`, res);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: "network" };
  }
}

/** Remove a saved recipe (and its image if you pass the same imageUrl). */
export async function removeSaved(id, imageUrl) {
  if (!("caches" in window) || !validId(id)) return false;
  const cache = await caches.open(SAVED_CACHE);
  const a = await cache.delete(`/api/meal/${encodeURIComponent(id)}`);
  if (imageUrl) await cache.delete(imageUrl);
  return a;
}

/** Saved recipes as normalised meal objects (works offline). Reads Cache Storage, not the network. */
export async function listSaved() {
  if (!("caches" in window)) return [];
  const cache = await caches.open(SAVED_CACHE);
  const out = [];
  for (const req of await cache.keys()) {
    if (!new URL(req.url).pathname.startsWith("/api/meal/")) continue;
    try { out.push(await (await cache.match(req)).json()); } catch { /* skip unreadable entry */ }
  }
  return out;
}

/** True when the recipe is already saved. */
export async function isSaved(id) {
  if (!("caches" in window) || !validId(id)) return false;
  const cache = await caches.open(SAVED_CACHE);
  return Boolean(await cache.match(`/api/meal/${encodeURIComponent(id)}`));
}
