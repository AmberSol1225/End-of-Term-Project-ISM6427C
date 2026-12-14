// Smoke test for the public pages (Ines, Wave B). Reusable by Prue.
//
//   node tests/e2e/smoke-public.mjs            # headless Chromium, 390x844 and 1280x800
//
// It starts its own tiny server: it serves public/ with the same rewrites and the same
// Content-Security-Policy as netlify.toml, and answers /api/* from fixtures below, so it needs
// no network, no Netlify CLI and no secrets. Images from www.themealdb.com and YouTube are stubbed.
// Checks: every route renders one h1, focus moves to the h1, no console errors, no CSP violations,
// no sideways scroll, loading/empty/error states, save for offline, and axe when it is installed.
//
// Playwright is loaded from node_modules, or from PLAYWRIGHT_PATH / NODE_PATH if it lives elsewhere.
// Run Playwright with traces off (this script never turns them on).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const pub = path.join(root, "public");

function load(name) {
  for (const base of [undefined, process.env.PLAYWRIGHT_PATH, "/opt/node-tools/node_modules"].filter((x, i) => i === 0 || x)) {
    try { return require(base ? path.join(base, name) : name); } catch { /* try next */ }
  }
  return null;
}
const playwright = load("playwright");
if (!playwright) { console.error("playwright not found. Set PLAYWRIGHT_PATH to its node_modules folder."); process.exit(2); }
const AxeBuilder = (() => { const m = load("@axe-core/playwright"); return m ? (m.default || m.AxeBuilder || m) : null; })();

// ---------------------------------------------------------------- CSP: read the real one from netlify.toml
const toml = fs.readFileSync(path.join(root, "netlify.toml"), "utf8");
const CSP = (/Content-Security-Policy\s*=\s*"([^"]+)"/.exec(toml) || [])[1];
if (!CSP) { console.error("Could not read the CSP from netlify.toml"); process.exit(2); }

// ---------------------------------------------------------------- fixtures (shapes from docs/api-contracts.md)
const IMG = (n) => `https://www.themealdb.com/images/media/meals/${n}.jpg`;
const restaurants = [
  { slug: "casa-juancho-miami", name: "Casa Juancho", city: "Miami", county: "Miami-Dade", cuisine: "Spanish", neighborhood: "Little Havana", image: null, dishCount: 2, distanceKm: null },
  { slug: "jerk-machine-lauderhill", name: "Jerk Machine", city: "Lauderhill", county: "Broward", cuisine: "Jamaican", neighborhood: null, image: null, dishCount: 2, distanceKm: null },
  { slug: "fiwe-island-grill-west-palm-beach", name: "Fiwe Island Grill", city: "West Palm Beach", county: "Palm Beach", cuisine: "Haitian", neighborhood: null, image: null, dishCount: 3, distanceKm: null },
];
const hostile = '<img src=x onerror="window.pwned=1">';
const meal = (id, name, extra = {}) => ({
  id, name, area: "Spanish", category: "Seafood", image: IMG(`m${id}`) + "/large", imageMedium: IMG(`m${id}`) + "/medium", imageSmall: IMG(`m${id}`) + "/small",
  youtube: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", source: "https://example.com/recipe", tags: [],
  ingredients: [{ name: "Rice", measure: "2 cups" }, { name: "Salt", measure: "" }, { name: "Prawns", measure: "300g" }],
  steps: ["Heat the oil.", "Add the rice and stir.", "Serve hot."],
  completeness: { score: 90, label: "Very complete" }, mealUrl: `https://www.themealdb.com/meal/${id}`,
  attribution: "Recipe data and imagery: TheMealDB", attributionUrl: "https://www.themealdb.com/", ...extra,
});
const meals = { 53151: meal("53151", "Gambas al Ajillo"), 53144: meal("53144", "Paella"), 52819: meal("52819", hostile, { youtube: "", source: "", steps: [] }) };
const detail = {
  restaurant: { slug: "casa-juancho-miami", name: "Casa Juancho", city: "Miami", county: "Miami-Dade", cuisine: "Spanish", neighborhood: "Little Havana", website: "https://www.casajuancho.com/", lat: 25.7, lng: -80.2, image: null, sources: [{ url: "https://example.com/menu", checked: "2026-12-14" }] },
  dishes: [
    { rank: 1, name: "Gambas al Ajillo", nameLang: "es", type: "Seafood", idMeal: "53151", match: { score: 0.87, label: "Close match" }, completeness: { score: 90, label: "Very complete" }, thumb: IMG("m53151") + "/medium", sources: [{ url: "https://example.com/menu", checked: "2026-12-14" }] },
    { rank: 2, name: "Paella", nameLang: "es", type: "Rice", idMeal: "53144", match: { score: 0.61, label: "Similar dish" }, completeness: { score: 70, label: "Fairly complete" }, thumb: IMG("m53144") + "/medium", sources: [] },
    { rank: 3, name: "Vaca Frita", nameLang: "es", type: "Beef", idMeal: null, match: { score: 0.2, label: "No home recipe yet" }, completeness: null, thumb: null, sources: [] },
  ],
  attribution: "Recipe data and imagery: TheMealDB",
  disclaimer: "Not affiliated with the restaurants listed. Recipes are home-cook versions inspired by each dish.",
};
const pickOf = (i, name) => ({
  dish: { name, nameLang: "es", rank: 1, type: "Seafood" },
  restaurant: { slug: "casa-juancho-miami", name: "Casa Juancho", city: "Miami", cuisine: "Spanish", neighborhood: null },
  meal: { id: "53151", name: "Gambas al Ajillo", image: IMG("m53151") + "/medium", area: "Spanish", category: "Seafood", youtube: null },
  scores: { signatureRank: 1, match: { score: 0.87, label: "Close match" }, completeness: { score: 90, label: "Very complete" } },
  reasons: ["Signature dish #1 at Casa Juancho", "Close match to the restaurant's version", "Complete recipe with video", `Spanish cuisine ${i}`],
});
const today = {
  date: "2026-12-16", timezone: "America/New_York", method: "daily draw", attribution: "Recipe data and imagery: TheMealDB",
  pick: pickOf(0, "Gambas al Ajillo"),
  upcoming: [1, 2, 3, 4, 5, 6].map((i) => ({ date: `2026-12-${16 + i}`, pick: pickOf(i, `Dish ${i}`) })),
};

let failSearch = false;
function api(req, res) {
  const u = new URL(req.url, "http://x");
  const send = (code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
  const p = u.pathname;
  if (p === "/api/restaurants") return send(200, { restaurants, sortedBy: u.searchParams.get("sort") === "nearby" ? "nearby" : "name" });
  if (p === "/api/restaurants/casa-juancho-miami") return send(200, detail);
  if (p.startsWith("/api/restaurants/")) return send(404, { error: "Restaurant not found.", code: "not_found" });
  if (p.startsWith("/api/meal/")) { const m = meals[p.split("/").pop()]; return m ? send(200, m) : send(404, { error: "No recipe found for that id.", code: "not_found" }); }
  if (p === "/api/search") {
    const q = u.searchParams.get("q") || "";
    if (q === "boom" || failSearch) return send(502, { error: "Recipe service is unavailable.", code: "upstream_error" });
    if (q === "zzzz") return send(200, { meals: [], attribution: "x" });
    return send(200, { meals: [{ id: "53151", name: "Gambas al Ajillo", image: IMG("m53151") }, { id: "52819", name: hostile, image: IMG("m52819") }], attribution: "x" });
  }
  if (p === "/api/today") return send(200, today);
  return send(404, { error: "Not found.", code: "not_found" });
}

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png" };
const SHELL_ROUTES = [/^\/$/, /^\/restaurants(\/.*)?$/, /^\/recipe\/.*$/, /^\/search$/, /^\/saved$/];
function serve(req, res) {
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/api/")) return api(req, res);
  let rel = decodeURIComponent(url.pathname);
  if (SHELL_ROUTES.some((re) => re.test(rel))) rel = "/index.html";
  let file = path.join(pub, rel);
  if (!file.startsWith(pub)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    if (!rel.endsWith("/")) { res.writeHead(301, { location: rel + "/" }); return res.end(); }
    file = path.join(file, "index.html");
  }
  if (!fs.existsSync(file)) { res.writeHead(404, { "content-type": "text/plain" }); return res.end("Not found"); }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "content-security-policy": CSP, "cache-control": file.endsWith("sw.js") ? "no-cache" : "no-cache" });
  fs.createReadStream(file).pipe(res);
}

// ---------------------------------------------------------------- tiny test harness
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
let failures = 0;
const ok = (cond, msg) => { if (cond) console.log(`  ok   ${msg}`); else { failures += 1; console.log(`  FAIL ${msg}`); } };

async function newPage(browser, viewport, base, problems, { sw = false } = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers: "allow" });
  await context.route("https://www.themealdb.com/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await context.route("https://www.youtube-nocookie.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>stub</title>" }));
  await context.route(/^https:\/\/(?!www\.themealdb|www\.youtube-nocookie)[^/]*\//, (r) => r.abort()); // nothing else may leave the page
  // Playwright routes do not see requests made by a service worker, so the worker is removed from the page
  // everywhere except the offline pass (sw: true). The page code treats a missing worker as normal.
  if (!sw) await context.addInitScript(() => { delete Navigator.prototype.serviceWorker; });
  await context.addInitScript(() => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  const page = await context.newPage();
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const text = m.text();
    // The error-state checks below ask the mock for 404 and 502 on purpose; the browser logs those as console errors.
    if (/status of (404|502)/.test(text) && /\/api\//.test(m.location().url)) return;
    problems.push(`console: ${text} @ ${m.location().url}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => { if (!r.url().startsWith("https://www.themealdb.com")) problems.push(`requestfailed: ${r.url()} ${r.failure() && r.failure().errorText}`); });
  return { context, page };
}

async function checkRoute(page, base, url, { titleHas, h1Has, axe = true, label = url } = {}) {
  await page.goto(base + url, { waitUntil: "load" });
  await page.waitForFunction(() => !document.querySelector("#view [aria-busy='true']"), null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(350); // let the data views paint
  const h1s = await page.locator("h1:visible").count();
  ok(h1s === 1, `${label}: exactly one visible h1 (${h1s})`);
  if (h1Has) ok(((await page.locator("h1").first().textContent()) || "").includes(h1Has), `${label}: h1 says "${h1Has}"`);
  if (titleHas) ok((await page.title()).includes(titleHas), `${label}: title has "${titleHas}" (${await page.title()})`);
  ok((await page.locator("main").count()) === 1 && (await page.locator("header").count()) >= 1 && (await page.locator("footer").count()) === 1, `${label}: header, main, footer landmarks`);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${label}: no sideways scroll`);
  const navs = await page.locator("a:visible", { hasText: /^(Home|Restaurants|Search|Saved|Agents|How it works|Resources|Guide)$/ }).allTextContents();
  const need = ["Home", "Restaurants", "Search", "Saved", "Agents", "How it works", "Resources", "Guide"];
  ok(need.every((n) => navs.includes(n)), `${label}: all eight links visible somewhere (${need.filter((n) => !navs.includes(n)).join(", ") || "all"})`);
  if (process.env.SMOKE_SHOTS) {
    const name = label.replace(/[^a-z0-9]+/gi, "_").slice(0, 40);
    await page.screenshot({ path: path.join(process.env.SMOKE_SHOTS, `${name}-${page.viewportSize().width}.png`) });
  }
  if (axe && AxeBuilder) {
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    ok(r.violations.length === 0, `${label}: axe zero violations${r.violations.length ? " -> " + r.violations.map((v) => `${v.id}(${v.nodes.length}) ${v.nodes[0].target.join(" ")}`).join("; ") : ""}`);
  }
}

async function run() {
  const server = http.createServer(serve);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await playwright.chromium.launch();
  if (!AxeBuilder) console.log("note: @axe-core/playwright is not installed; axe checks are skipped");

  for (const [name, viewport] of [["phone 390x844", { width: 390, height: 844 }], ["desktop 1280x800", { width: 1280, height: 800 }]]) {
    console.log(`\n== ${name}`);
    const problems = [];
    const { context, page } = await newPage(browser, viewport, base, problems);

    await checkRoute(page, base, "/", { h1Has: "Cook a South Florida favorite", titleHas: "SoFlo Plates" });
    ok((await page.locator(".hero").count()) === 1, "home: hero card drawn");
    ok((await page.locator(".days-list > li").count()) === 5, "home: five next-day cards");
    ok(await page.evaluate(() => {
      const hero = document.querySelector(".hero"); const r = hero.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + 8, r.top + 8); // a corner of the hero, away from the buttons
      return Boolean(hit && hit.closest("a.card-link")) || getComputedStyle(document.querySelector(".hero a.card-link"), "::after").position === "absolute" && getComputedStyle(document.querySelector(".hero a.card-link")).position === "static";
    }), "home: the whole hero is the Cook this link (card-link ::after anchors to the hero)");
    ok(!/\b(trending|popular|top.?rated)\b/i.test(await page.locator("#view").innerText()), "home: no trending/popular/top-rated wording");
    ok((await page.locator('.hero [lang="es"]').count()) >= 1, 'home: Spanish dish name has lang="es"');
    await page.locator("summary", { hasText: "Why this one" }).click();
    ok(await page.getByText("Signature dish #1 at Casa Juancho").isVisible(), "home: Why this one shows the reasons");

    await checkRoute(page, base, "/restaurants", { h1Has: "Restaurants", titleHas: "Restaurants" });
    ok((await page.locator("#rlist h2").allTextContents()).join("|") === "Miami-Dade|Broward|Palm Beach", "restaurants: grouped by county");
    await page.fill("#rq", "haitian");
    ok((await page.locator("#rlist .list-item").count()) === 1, "restaurants: search filters the list");
    await page.fill("#rq", "nothing here");
    ok(await page.getByText('No restaurants match "nothing here"').isVisible(), "restaurants: empty search state");

    await checkRoute(page, base, "/restaurants/casa-juancho-miami", { h1Has: "Casa Juancho", titleHas: "Casa Juancho" });
    ok((await page.locator(".dish-card").count()) === 3, "restaurant: three dish cards");
    ok(await page.locator(".badge", { hasText: "No home recipe yet" }).first().isVisible(), "restaurant: 'No home recipe yet' shown for the dish with no idMeal");
    ok((await page.locator(".dish-card a[href^='/recipe/']").count()) === 2, "restaurant: only dishes with a recipe link to one");
    await checkRoute(page, base, "/restaurants/does-not-exist", { h1Has: "Restaurant not found", axe: true });

    await checkRoute(page, base, "/recipe/53151?r=casa-juancho-miami&dish=1", { h1Has: "Gambas al Ajillo", titleHas: "Gambas" });
    ok(await page.getByText("Amount not listed").isVisible(), "recipe: blank measure says 'Amount not listed'");
    ok((await page.locator("ol.recipe-steps > li").count()) === 3, "recipe: three steps");
    ok(await page.getByText("Recipe data and imagery:").first().isVisible(), "recipe: TheMealDB credit");
    ok(await page.getByText("Home-cook version inspired by").isVisible(), "recipe: inspired-by line from the restaurant link");
    await page.getByRole("button", { name: "Play video here" }).click();
    const frame = await page.locator("iframe").getAttribute("src");
    ok(/^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]{11}$/.test(frame || ""), `recipe: video is a youtube-nocookie iframe (${frame})`);
    await page.locator(".kitchen-toggle").first().click();
    ok(await page.locator("#view, body, main").first().evaluate(() => document.querySelector("main").classList.contains("kitchen") || document.getElementById("view").classList.contains("kitchen") || document.body.classList.contains("kitchen")) , "recipe: kitchen mode toggles a class");
    await page.locator(".kitchen-toggle").first().click();
    // hostile name from the API must stay text
    await checkRoute(page, base, "/recipe/52819", { axe: false, label: "/recipe/52819 (hostile name)" });
    ok((await page.evaluate(() => window.pwned)) === undefined && (await page.locator("h1 img").count()) === 0, "recipe: hostile meal name rendered as text, nothing executed");
    await checkRoute(page, base, "/recipe/999", { h1Has: "Recipe not found" });

    await checkRoute(page, base, "/search?q=gambas", { h1Has: "Search", titleHas: "Search" });
    ok((await page.locator(".sm-body .list-item").count()) === 2, "search: recipe results listed");
    await page.fill("#sq", "zzzz"); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
    if (process.env.SMOKE_DEBUG) console.log("DEBUG search:", (await page.locator("#view").innerText()).replace(/\n+/g, " | "));
    ok(await page.getByText('Nothing found for "zzzz"').isVisible(), "search: empty state");
    await page.fill("#sq", "boom"); await page.keyboard.press("Enter"); await page.waitForTimeout(500);
    ok(await page.getByText("Couldn't search recipes").isVisible(), "search: error state with Try again");

    // client navigation: focus lands on the h1
    await page.goto(base + "/", { waitUntil: "load" });
    await page.waitForTimeout(300);
    const tab = viewport.width < 900 ? ".tab-bar" : ".site-nav";
    await page.locator(`${tab} a`, { hasText: "Saved" }).click();
    await page.waitForTimeout(300);
    ok((await page.evaluate(() => document.activeElement && document.activeElement.tagName)) === "H1", "navigation: focus moves to the h1 on a route change");
    ok(new URL(page.url()).pathname === "/saved", "navigation: URL changed with the History API");
    await checkRoute(page, base, "/saved", { h1Has: "Saved" });
    ok(await page.getByText("No saved recipes yet").isVisible(), "saved: empty state");

    // save for offline, then see it under Saved, then offline
    await page.goto(base + "/recipe/53151", { waitUntil: "load" });
    await page.waitForSelector(".recipe-bar");
    const saveBtn = page.locator(".recipe-bar button", { hasText: /Save for offline|Saved\. Remove/ }).first();
    ok((await saveBtn.getAttribute("aria-pressed")) === null, "recipe: Save button has no aria-pressed (the label carries the state)");
    await saveBtn.click();
    await page.waitForTimeout(800);
    ok(((await saveBtn.textContent()) || "").includes("Saved. Remove"), "recipe: Save for offline toggles to 'Saved. Remove'");
    await page.locator(`${tab} a`, { hasText: "Saved" }).click();
    await page.waitForTimeout(500);
    ok(await page.locator(".saved-list").getByText("Gambas al Ajillo").isVisible(), "saved: the saved recipe is listed");
    await page.getByRole("button", { name: "Remove Gambas al Ajillo" }).click();
    await page.waitForTimeout(300);
    ok(await page.getByText("Removed Gambas al Ajillo.").isVisible(), "saved: Remove shows an Undo toast");

    // static pages: real HTML, work without JS
    for (const [url, h1, label] of [["/how-it-works", "How it works", "how-it-works"], ["/resources/", "Resources", "resources"], ["/guide/", "Step-by-step guide", "guide"]]) {
      await checkRoute(page, base, url, { h1Has: h1, titleHas: h1, label });
    }
    const hrefs = await page.evaluate(() => 0);
    await page.goto(base + "/resources/");
    const links = await page.locator("main a[href^='http']").evaluateAll((as) => as.map((a) => a.href));
    for (const must of ["https://github.com/AmberSol1225/End-of-Term-Project-ISM6427C", "https://mcp-api.netlify.app/"]) ok(links.includes(must), `resources: links to ${must}`);
    ok((await page.locator("main a[href='/guide/']").count()) >= 1, "resources: links to /guide/");
    ok((await page.locator("main a[target=_blank]:not([rel*=noopener])").count()) === 0, "resources: every new-tab link has rel=noopener");
    await page.goto(base + "/guide/");
    const text = await page.locator("main").innerText();
    const scripts = fs.readdirSync(path.join(root, "scripts"));
    const named = [...text.matchAll(/\b([\w-]+\.mjs)\b/g)].map((m) => m[1]).filter((n) => !scripts.includes(n));
    ok(named.length === 0, `guide: names no build script that is missing from scripts/ (${named.join(", ") || "none"})`);

    // no-JS check of a static page
    const nojs = await browser.newContext({ viewport, javaScriptEnabled: false });
    const p2 = await nojs.newPage();
    await p2.goto(base + "/how-it-works/");
    ok((await p2.locator("h1").textContent()) === "How it works" && (await p2.locator("main h2").count()) > 5, "how-it-works: readable with JavaScript off");
    await nojs.close();

    const csp = await page.evaluate(() => window.__csp);
    ok(csp.length === 0, `no CSP violations (${csp.join("; ") || "none"})`);
    ok(problems.length === 0, `no console errors, page errors or failed requests (${problems.slice(0, 4).join(" | ") || "none"})`);
    await context.close();
  }

  // offline: the shell and a saved recipe still open
  console.log("\n== offline");
  {
    const problems = [];
    const { context, page } = await newPage(browser, { width: 390, height: 844 }, base, problems, { sw: true });
    await page.goto(base + "/recipe/53144", { waitUntil: "load" });
    await page.waitForSelector(".recipe-bar");
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.locator(".recipe-bar button", { hasText: "Save for offline" }).first().click();
    await page.getByText("Saved. Remove").first().waitFor({ timeout: 5000 });
    await page.goto(base + "/", { waitUntil: "load" });
    await page.waitForSelector(".hero");
    await context.setOffline(true);
    // A hard page load of /saved with no connection: the worker must answer with the app shell.
    await page.goto(base + "/saved", { waitUntil: "load" });
    await page.waitForSelector("h1", { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(500);
    const h1 = await page.locator("h1").first().textContent().catch(() => "");
    ok(h1 === "Saved", `offline: Saved opens with no connection (h1: ${h1 || "none"})`);
    ok(await page.getByText("Paella").first().isVisible().catch(() => false), "offline: the saved recipe is listed");
    ok(await page.getByText("You're offline. Showing saved data.").isVisible().catch(() => false), "offline: banner shown");
    await context.close();
  }

  // SC 2.4.11 Focus Not Obscured, recipe page at 320x568: Tab through every control; none may sit under the sticky bar or tab bar.
  console.log("\n== 2.4.11 at 320x568");
  {
    const problems = [];
    const { context, page } = await newPage(browser, { width: 320, height: 568 }, base, problems);
    await page.goto(base + "/recipe/53151?r=casa-juancho-miami&dish=1", { waitUntil: "load" });
    await page.waitForSelector(".recipe-bar");
    await page.waitForTimeout(400);
    const hidden = [];
    let seen = 0;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const r = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const b = el.getBoundingClientRect();
        const overlap = (sel) => [...document.querySelectorAll(sel)].some((o) => {
          const c = getComputedStyle(o); if (c.display === "none" || c.visibility === "hidden") return false;
          const q = o.getBoundingClientRect();
          // Fully hidden = the focused box lies entirely inside the bar (2.4.11 AA fails only when the control is entirely hidden).
          return b.top >= q.top && b.bottom <= q.bottom && b.left >= q.left - 1 && b.right <= q.right + 1;
        });
        const bars = [...document.querySelectorAll(".recipe-bar, .tab-bar, .site-header")].some((o) => o.contains(el));
        return { name: (el.getAttribute("aria-label") || el.textContent || el.id || el.tagName).trim().slice(0, 30), inBar: bars, covered: !bars && (overlap(".recipe-bar") || overlap(".tab-bar") || overlap(".site-header")) };
      });
      if (!r) continue;
      seen += 1;
      if (r.covered) hidden.push(r.name);
    }
    ok(seen > 8, `2.4.11: tabbed through ${seen} controls`);
    ok(hidden.length === 0, `2.4.11: no focused control hidden behind the sticky bar, tab bar or header (${hidden.join(", ") || "none"})`);
    ok(problems.length === 0, `2.4.11: no console errors (${problems.slice(0, 3).join(" | ") || "none"})`);
    await context.close();
  }

  await browser.close();
  server.close();
  console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
  process.exit(failures ? 1 : 0);
}

run().catch((e) => { console.error(e); process.exit(1); });
