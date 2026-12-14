// Browser: the real service worker. Online visit -> save a recipe -> go offline -> the app still opens, shows the
// offline banner, lists the saved recipe and opens it; unknown routes fall back; console/auth routes are never cached;
// a new release replaces the shell cache and keeps saved recipes. (service-worker-offline skill, docs/ux/flows-and-copy.md)
import { assert, equal, includes } from "../lib/harness.mjs";
import { PHONE, gone, open, see, settle } from "../lib/ui.mjs";

export default function (t, ctx) {
  const MEAL = "52937";
  const ready = async (page) => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    // controlled after a reload (the first load is not controlled until the worker claims it)
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
    if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) { await page.reload({ waitUntil: "domcontentloaded" }); await settle(page); }
    assert(await page.evaluate(() => !!navigator.serviceWorker.controller), "the page is controlled by the service worker");
  };
  const cacheKeys = (page) => page.evaluate(() => caches.keys());
  const cachedUrls = (page) => page.evaluate(async () => {
    const out = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url);
    return out;
  });

  t.test("service worker: pre-caches the shell, saves a recipe, and the app works offline", async () => {
    const s = await ctx.newPage({ ...PHONE, serviceWorkers: "allow" });
    try {
      const { page, context } = s;
      await open(page, "/");
      await see(page.getByRole("heading", { level: 1, name: "Cook a South Florida favorite" }), "home online");
      await ready(page);
      assert((await cacheKeys(page)).some((k) => k.startsWith("shell-")), "a shell-* cache exists");

      await open(page, `/recipe/${MEAL}`);
      await see(page.getByRole("button", { name: /Save for offline/ }), "'Save for offline' button");
      await page.getByRole("button", { name: /Save for offline/ }).click();
      await see(page.getByText(/Saved for offline|Saved on this phone|Remove from Saved/i).first(), "saved confirmation");
      const saved = await page.evaluate(async () => (await (await caches.open("saved")).keys()).map((r) => r.url));
      assert(saved.some((u) => u.includes(MEAL)), `the saved cache holds meal ${MEAL}: ${saved.join(", ")}`);

      await context.setOffline(true);
      await open(page, "/");
      await see(page.getByText("You're offline. Showing saved data."), "offline banner");
      await open(page, "/saved");
      await see(page.getByRole("heading", { level: 1, name: "Saved" }), "Saved heading offline");
      const link = page.getByRole("link", { name: /Jerk/i }).first();
      await see(link, "the saved recipe is listed offline");
      await link.click();
      await see(page.getByRole("heading", { level: 1, name: /Jerk/i }), "saved recipe opens offline");
      await see(page.getByRole("link", { name: /TheMealDB/ }).first(), "TheMealDB credit offline");

      // a recipe that was never saved: honest state, with a way to Saved
      await open(page, "/recipe/52772");
      await see(page.getByText(/isn't saved|You're offline/).first(), "unsaved recipe offline state");
      await see(page.getByRole("link", { name: "Open Saved" }), "'Open Saved' action");
      // a path that was never cached falls back to the offline page or the in-app offline state, never a browser error
      const res = await page.goto("/restaurants/never-visited", { waitUntil: "domcontentloaded" }).catch(() => null);
      assert(res, "navigation produced a document offline (not the browser's own error page)");
      equal(s.errors.length, 0, "page errors: " + s.errors.join("; "));
    } finally { await s.close(); }
  });

  t.test("never cached: console, auth, /api/me, /api/config, /api/agents, Supabase", async () => {
    const s = await signedIn(ctx);
    try {
      const { page } = s;
      await open(page, "/");
      await ready(page);
      await open(page, "/auth/login.html");
      await open(page, "/console/");
      await see(page.getByRole("heading", { level: 1, name: "Agents" }), "console agents (controlled)");
      const urls = await cachedUrls(page);
      const bad = urls.filter((u) => /\/(console|auth)(\/|$)|\/api\/(me|config|agents|proposals|jobs)|\/js\/console\/|supabase|\/auth\/v1\//.test(new URL(u).pathname + new URL(u).host + u));
      equal(bad.length, 0, "cached URLs that must never be cached: " + bad.join(", "));
    } finally { await s.close(); }
  });

  t.test("new release: the old shell cache is deleted, the new one is filled, saved recipes are kept", async () => {
    const s = await ctx.newPage({ ...PHONE, serviceWorkers: "allow" });
    try {
      const { page } = s;
      await open(page, "/recipe/" + MEAL);
      await ready(page);
      await see(page.getByRole("button", { name: /Save for offline/ }), "save button");
      await page.getByRole("button", { name: /Save for offline/ }).click();
      await page.waitForFunction(async (m) => (await (await caches.open("saved")).keys()).some((r) => r.url.includes(m)), MEAL, { timeout: 8000 });
      const before = (await cacheKeys(page)).filter((k) => k.startsWith("shell-"));
      assert(before.length === 1, "exactly one shell cache before the release: " + before.join(","));
      const current = /const VERSION = "([^"]+)"/.exec(await (await fetch(ctx.host.url + "/sw.js")).text())?.[1];
      assert(current, "sw.js declares const VERSION");
      const next = current + "-e2e-next";
      ctx.host.transform("/sw.js", (text) => text.replace(`const VERSION = "${current}"`, `const VERSION = "${next}"`));
      try {
        await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
        await page.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!(r.waiting || r.installing); }, null, { timeout: 10000 });
        // the page announces the update; applying it sends SKIP_WAITING and reloads once
        await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); (r.waiting || r.installing)?.postMessage({ type: "SKIP_WAITING" }); });
        await page.waitForFunction(async (n) => (await caches.keys()).includes("shell-" + n), next, { timeout: 15000 });
        await page.waitForFunction(async (o) => !(await caches.keys()).includes(o), before[0], { timeout: 15000 });
        const keys = await cacheKeys(page);
        assert(keys.includes("saved"), "the 'saved' cache is kept across the release: " + keys.join(","));
        const saved = await page.evaluate(async () => (await (await caches.open("saved")).keys()).map((r) => r.url));
        assert(saved.some((u) => u.includes(MEAL)), "the saved recipe is still there");
      } finally { ctx.host.transform("/sw.js", null); }
    } finally { await s.close(); }
  });
}

async function signedIn(ctx) {
  const session = await ctx.sessionFor("superAal2");
  return ctx.newPage({ session, ...PHONE, serviceWorkers: "allow" });
}
