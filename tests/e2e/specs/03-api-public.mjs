// API: the public recipe routes against the fake TheMealDB (recorded fixtures), plus caching and attribution rules.
import { assert, deepEqual, equal, includes } from "../lib/harness.mjs";

export default function (t, ctx) {
  const { api, mealdb } = ctx;

  t.test("GET /api/restaurants lists the curated restaurants, cacheable, no console data", async () => {
    const r = await api("/api/restaurants");
    equal(r.status, 200, "status");
    assert(r.json.restaurants.length >= 6, "at least the six curated restaurants");
    for (const k of ["slug", "name", "city", "cuisine"]) assert(k in r.json.restaurants[0], `restaurant has ${k}`);
    includes(r.headers.get("cache-control"), "public", "cache-control");
  });

  t.test("GET /api/restaurants/:slug returns ranked dishes; a dish without a recipe has idMeal null, never a made-up recipe", async () => {
    const r = await api("/api/restaurants/versailles-restaurant-miami");
    equal(r.status, 200, r.text);
    assert(r.json.dishes.length >= 2, "dishes");
    assert(r.json.dishes.some((d) => d.idMeal === null), "a dish with no close recipe is shown as none");
    assert(r.json.attribution, "attribution present");
    const jerk = await api("/api/restaurants/jerk-machine-lauderhill");
    const d = jerk.json.dishes.find((x) => x.idMeal === "52937");
    assert(d, "Jerk Chicken matched to 52937");
    equal(d.rank, 1, "signature rank");
    assert(d.match && typeof d.match.score === "number" && typeof d.match.label === "string", "match score and label");
    const unknown = await api("/api/restaurants/no-such-place");
    equal(unknown.status, 404, "unknown slug");
  });

  t.test("GET /api/meal/:id normalises the recorded meal: 20 ingredient slots paired with measures, steps, completeness, TheMealDB credit", async () => {
    const r = await api("/api/meal/52937");
    equal(r.status, 200, r.text);
    equal(r.json.id, "52937", "id");
    assert(r.json.ingredients.length >= 10, "ingredients paired");
    assert(r.json.ingredients.every((i) => i.name && "measure" in i), "every ingredient has name and measure");
    assert(r.json.steps.length > 0, "steps");
    assert(typeof r.json.completeness?.score === "number" || typeof r.json.completeness === "number", "completeness");
    includes(r.json.attribution, "TheMealDB", "attribution");
    equal(r.json.mealUrl, "https://www.themealdb.com/meal/52937", "mealUrl");
    includes(r.headers.get("cache-control"), "public", "cache-control");
    assert(mealdb.requests.some((q) => q.path.endsWith("/lookup.php") && q.query === "?i=52937"), "lookup.php was called (never filter-only)");
  });

  t.test("meals:null -> a clean 404, not a recipe; a bad id -> 400/404; TheMealDB 500 -> 502 with friendly copy", async () => {
    const none = await api("/api/meal/99999999");
    equal(none.status, 404, "meals:null");
    assert(typeof none.json?.error === "string", "friendly JSON error");
    for (const id of ["abc", "1; DROP TABLE", "%00"]) {
      const bad = await api(`/api/meal/${encodeURIComponent(id)}`);
      assert([400, 404].includes(bad.status), `bad id ${id} -> ${bad.status}`);
    }
    const down = await api("/api/meal/500500");
    equal(down.status, 502, "upstream 500");
    equal(down.json.code, "upstream_error", "code");
    assert(!/themealdb\.com\/api|127\.0\.0\.1/.test(down.text), "no upstream URL leaked");
  });

  t.test("a hostile meal name is returned as plain JSON text (the UI must render it as text)", async () => {
    const r = await api("/api/meal/66666");
    equal(r.status, 200, r.text);
    includes(r.json.name, "<img", "name is carried verbatim");
    includes(r.headers.get("content-type"), "application/json", "never served as HTML");
    equal(r.headers.get("x-content-type-options"), "nosniff", "nosniff");
  });

  t.test("GET /api/search?q= returns summaries and the credit; no match -> empty list; missing q -> 400", async () => {
    const hit = await api("/api/search?q=arrabiata");
    equal(hit.status, 200, hit.text);
    assert(hit.json.meals.length > 0 && hit.json.meals[0].id && hit.json.meals[0].name, "summaries");
    includes(hit.json.attribution, "TheMealDB", "attribution");
    const none = await api("/api/search?q=zzqqxx");
    equal(none.status, 200, "no match is not an error");
    deepEqual(none.json.meals, [], "empty list");
    const bad = await api("/api/search");
    assert([400, 422].includes(bad.status), `missing q -> ${bad.status}`);
  });

  t.test("GET /api/today: a pick plus 5 upcoming days, rotation not popularity, credit present; days=0/8/abc -> 400", async () => {
    const r = await api("/api/today");
    equal(r.status, 200, r.text);
    assert(r.json.pick?.dish?.name && r.json.pick?.restaurant?.name && r.json.pick?.meal?.id, "pick has dish, restaurant, meal");
    equal(r.json.upcoming.length, 5, "5 upcoming days");
    const dates = [r.json.date, ...r.json.upcoming.map((u) => u.date)];
    equal(new Set(dates).size, 6, "six distinct dates");
    includes(r.json.attribution, "TheMealDB", "attribution");
    assert(!/trending|popular|top[- ]rated|stars?\b|rating/i.test(JSON.stringify(r.json.pick.reasons)), "reasons make no trending/popular/rating claims");
    includes(r.json.method, "not a popularity", "the method text says plainly it is not a popularity ranking");
    for (const days of ["0", "8", "abc", "-1"]) equal((await api(`/api/today?days=${days}`)).status, 400, `days=${days}`);
  });

  t.test("public routes are anonymous: no token needed; console routes are not reachable without one", async () => {
    for (const p of ["/api/restaurants", "/api/today", "/api/meal/52937", "/api/search?q=jerk", "/api/config"]) equal((await api(p)).status, 200, p);
    equal((await api("/api/agents")).status, 401, "/api/agents needs sign-in");
  });

  t.test("TheMealDB is only ever called from the functions, and only the fake was called (no real network)", async () => {
    assert(mealdb.requests.length > 0, "the fake TheMealDB received the function's calls");
    assert(mealdb.requests.every((q) => /^\/[^/]+\/(lookup|search|filter|list|random)\.php$/.test(q.path)), "only documented endpoints");
  });
}
