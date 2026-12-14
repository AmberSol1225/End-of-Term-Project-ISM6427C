// The only network door for the app: same-origin GET /api/*. No keys, no third-party hosts (CLAUDE.md).
export class ApiError extends Error {
  /** kind: "offline" | "network" | "timeout" | "notfound" | "server" */
  constructor(kind, status = 0, code = "") {
    super(kind);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
    this.code = code;
  }
}

async function request(path, { signal, timeoutMs = 15000 } = {}) {
  if (typeof path !== "string" || !path.startsWith("/api/") || path.startsWith("//")) throw new Error("API paths must start with /api/");
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, timeoutMs);
  const onAbort = () => ctl.abort();
  if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener("abort", onAbort, { once: true }); }
  try {
    let res;
    try {
      res = await fetch(path, { signal: ctl.signal, headers: { accept: "application/json" }, credentials: "same-origin" });
    } catch (err) {
      if (signal && signal.aborted) throw err; // caller left the page: let the AbortError through
      if (timedOut) throw new ApiError("timeout");
      throw new ApiError(navigator.onLine === false ? "offline" : "network");
    }
    if (res.status === 404) throw new ApiError("notfound", 404);
    if (!res.ok) {
      let code = "";
      try { code = (await res.json()).code || ""; } catch { /* not JSON */ }
      throw new ApiError("server", res.status, code);
    }
    try { return await res.json(); } catch { throw new ApiError("server", res.status, "bad_json"); }
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onAbort);
  }
}

const enc = encodeURIComponent;
let listMemo = null; // {at, promise}
const LIST_TTL = 5 * 60 * 1000;

/** Restaurant list; shared by Home, Restaurants and Search. nearby=true bypasses the memo (per-user answer). */
export function getRestaurants({ nearby = false, signal } = {}) {
  if (nearby) return request("/api/restaurants?sort=nearby", { signal });
  if (!listMemo || Date.now() - listMemo.at > LIST_TTL) {
    const promise = request("/api/restaurants").catch((e) => { listMemo = null; throw e; });
    listMemo = { at: Date.now(), promise };
  }
  return listMemo.promise;
}
export const getRestaurant = (slug, { signal } = {}) => request(`/api/restaurants/${enc(slug)}`, { signal });
export const getMeal = (id, { signal } = {}) => request(`/api/meal/${enc(id)}`, { signal });
export const searchMeals = (q, { signal } = {}) => request(`/api/search?q=${enc(q)}`, { signal });
export const getToday = (days = 6, { signal } = {}) => request(`/api/today?days=${enc(days)}`, { signal });
