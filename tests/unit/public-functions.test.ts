import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import restaurantsFn from "../../netlify/functions/restaurants.mts";
import mealFn from "../../netlify/functions/meal.mts";
import searchFn from "../../netlify/functions/search.mts";
import todayFn from "../../netlify/functions/today.mts";
import { clearMealCache } from "../../netlify/lib/mealdb.ts";
import { setRestaurantsForTests } from "../../netlify/lib/restaurants-data.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const jerkBody = read("../fixtures/mealdb/lookup-52937.json");
const rope = JSON.stringify({ meals: [{ idMeal: "99999", strMeal: "Ropa Vieja (synthetic test meal)", strCategory: "Beef", strArea: "Cuban", strMealThumb: "https://x/t.jpg", strInstructions: "Cook.\nServe.", strIngredient1: "Beef", strMeasure1: "", strIngredient2: "", strMeasure2: "" }] });

let calls: string[];
function mockFetch(mode: "ok" | "down" = "ok") {
  calls = [];
  vi.stubGlobal("fetch", async (url: string) => {
    calls.push(url);
    if (mode === "down") return new Response("x", { status: 500 });
    const u = new URL(url);
    if (u.pathname.endsWith("/lookup.php")) {
      const i = u.searchParams.get("i");
      if (i === "52937") return new Response(jerkBody);
      if (i === "99999") return new Response(rope);
    }
    if (u.pathname.endsWith("/search.php") && u.searchParams.get("s") === "jerk") {
      return new Response(JSON.stringify({ meals: [{ idMeal: "52937", strMeal: "Jerk", strMealThumb: "https://x/j.jpg" }] }));
    }
    return new Response('{"meals":null}');
  });
}
const ctx = (params: Record<string, string> = {}, geo?: unknown) => ({ params, geo }) as never;
const get = (path: string) => new Request(`https://site.test${path}`);

beforeEach(() => {
  clearMealCache();
  setRestaurantsForTests(JSON.parse(read("../fixtures/restaurants.test.json")));
  mockFetch();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setRestaurantsForTests(null);
});

describe("/api/meal/:id", () => {
  it("returns the normalised recipe with attribution and public cache", async () => {
    const res = await mealFn(get("/api/meal/52937"), ctx({ id: "52937" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    const b = await res.json();
    expect(b).toMatchObject({ id: "52937", area: "Jamaican", attribution: "Recipe data and imagery: TheMealDB" });
    expect(b.ingredients).toHaveLength(20);
    expect(b.completeness).toEqual({ score: expect.any(Number), label: expect.any(String) });
    expect(Array.isArray(b.steps)).toBe(true);
  });
  it("404 for meals:null, 400 for a bad id, 502 when upstream fails, 405 for POST", async () => {
    expect((await mealFn(get("/api/meal/1"), ctx({ id: "1" }))).status).toBe(404);
    for (const id of ["abc", "12a", "1e3", "-1", "1234567890123"]) {
      const r = await mealFn(get("/x"), ctx({ id }));
      expect(r.status).toBe(400);
    }
    mockFetch("down");
    const r = await mealFn(get("/api/meal/2"), ctx({ id: "2" }));
    expect(r.status).toBe(502);
    expect((await r.json()).code).toBe("upstream_error");
    expect((await mealFn(new Request("https://site.test/x", { method: "POST" }), ctx({ id: "1" }))).status).toBe(405);
  });
});

describe("/api/search", () => {
  it("returns summaries", async () => {
    const r = await searchFn(get("/api/search?q=jerk"), ctx());
    expect(await r.json()).toMatchObject({ meals: [{ id: "52937", name: "Jerk", image: "https://x/j.jpg/small" }], attribution: expect.stringContaining("TheMealDB") });
  });
  it("empty result is 200 with []; validates q", async () => {
    expect(await (await searchFn(get("/api/search?q=zzz"), ctx())).json()).toMatchObject({ meals: [] });
    expect((await searchFn(get("/api/search"), ctx())).status).toBe(400);
    expect((await searchFn(get("/api/search?q=%20%20"), ctx())).status).toBe(400);
    expect((await searchFn(get(`/api/search?q=${"a".repeat(64)}`), ctx())).status).toBe(200);
    expect((await searchFn(get(`/api/search?q=${"a".repeat(65)}`), ctx())).status).toBe(400);
    mockFetch("down");
    expect((await searchFn(get("/api/search?q=jerk"), ctx())).status).toBe(502);
  });
});

describe("/api/restaurants", () => {
  it("lists with dishCount, public cache and no meal lookups", async () => {
    const res = await restaurantsFn(get("/api/restaurants"), ctx());
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    const b = await res.json();
    expect(b.restaurants).toHaveLength(3);
    expect(b.restaurants[0]).toMatchObject({ slug: "test-jerk-miami", dishCount: 2, neighborhood: "Little Haiti", image: null });
    expect(b.restaurants.map((r: { county: string | null }) => r.county).sort()).toEqual(["Miami-Dade", "Miami-Dade", "Palm Beach"]);
    for (const r of b.restaurants) expect(r).not.toHaveProperty("lat");
    expect(calls).toHaveLength(0);
  });
  it("geo sort is opt-in, uses context.geo, and is not publicly cached", async () => {
    const boca = { latitude: 26.36, longitude: -80.09 };
    const plain = await (await restaurantsFn(get("/api/restaurants"), ctx({}, boca))).json();
    expect(plain.sortedBy).toBe("name");
    const res = await restaurantsFn(get("/api/restaurants?sort=nearby"), ctx({}, boca));
    expect(res.headers.get("cache-control")).toMatch(/^private/);
    const b = await res.json();
    expect(b.sortedBy).toBe("nearby");
    expect(b.restaurants[0].slug).toBe("test-grill-boca");
    expect(b.restaurants[0].distanceKm).toBeLessThan(3);
  });
  it("nearby without geo falls back to name order", async () => {
    const b = await (await restaurantsFn(get("/api/restaurants?sort=nearby"), ctx())).json();
    expect(b.sortedBy).toBe("name");
  });
  it("detail returns dishes with match, completeness, thumb and sources", async () => {
    const res = await restaurantsFn(get("/x"), ctx({ slug: "test-jerk-miami" }));
    const b = await res.json();
    expect(b.attribution).toContain("TheMealDB");
    expect(b.dishes[0]).toMatchObject({ rank: 1, name: "Jerk Chicken", idMeal: "52937", match: { score: 0.82, label: "Close match" } });
    expect(b.dishes[0].completeness.score).toBeGreaterThan(0);
    expect(b.dishes[0].thumb).toMatch(/\/medium$/);
    expect(b.dishes[0].sources).toHaveLength(1);
    expect(b.dishes[1]).toMatchObject({ idMeal: null, match: { score: null, label: "No home recipe yet" }, completeness: null, thumb: null });
  });
  it("never offers a poor match, and keeps nameLang", async () => {
    const b = await (await restaurantsFn(get("/x"), ctx({ slug: "test-cafe-hialeah" }))).json();
    expect(b.dishes[0]).toMatchObject({ nameLang: "es", idMeal: "99999", match: { score: 0.6, label: "Similar dish" } });
    expect(b.dishes[1]).toMatchObject({ name: "Flan", idMeal: null, match: { score: 0.3, label: "No home recipe yet" } });
    expect(calls.some((c) => c.includes("i=11111"))).toBe(false);
  });
  it("detail degrades (no 502) when TheMealDB is down; 404 unknown; 400 bad slug", async () => {
    mockFetch("down");
    const r = await restaurantsFn(get("/x"), ctx({ slug: "test-jerk-miami" }));
    expect(r.status).toBe(200);
    const b = await r.json();
    expect(b.dishes[0]).toMatchObject({ idMeal: "52937", thumb: null, completeness: null });
    expect((await restaurantsFn(get("/x"), ctx({ slug: "nope" }))).status).toBe(404);
    expect((await restaurantsFn(get("/x"), ctx({ slug: "../etc" }))).status).toBe(400);
  });
});

describe("/api/today", () => {
  const at = (iso: string) => vi.useFakeTimers({ now: new Date(iso), toFake: ["Date"] });
  it("returns a pick with reasons, scores, method and upcoming days", async () => {
    at("2026-12-14T15:00:00Z");
    const res = await todayFn(get("/api/today?days=3"), ctx());
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.date).toBe("2026-12-14");
    expect(b.timezone).toBe("America/New_York");
    expect(b.method).toMatch(/not a popularity or trend ranking/);
    expect(b.attribution).toContain("TheMealDB");
    expect(b.pick.reasons.length).toBeGreaterThanOrEqual(2);
    expect(b.pick.reasons[0]).toMatch(/^Signature dish #\d at /);
    expect(b.pick.scores).toMatchObject({ signatureRank: expect.any(Number), match: { label: expect.any(String) }, completeness: { score: expect.any(Number) } });
    expect(b.pick.meal.id).toMatch(/^\d+$/);
    expect(b.upcoming.map((u: { date: string }) => u.date)).toEqual(["2026-12-15", "2026-12-16", "2026-12-17"]);
    expect(b.upcoming[0].pick.restaurant.slug).toBeTruthy();
  });
  it("is stable within a day and uses the New York date", async () => {
    at("2026-12-15T03:30:00Z");
    const a = await (await todayFn(get("/api/today?days=1"), ctx())).json();
    expect(a.date).toBe("2026-12-14");
    const b = await (await todayFn(get("/api/today?days=1"), ctx())).json();
    expect(b.pick).toEqual(a.pick);
  });
  it("a day's pick does not depend on the window start (tomorrow's upcoming = tomorrow's pick)", async () => {
    at("2026-12-14T15:00:00Z");
    const a = await (await todayFn(get("/api/today?days=1"), ctx())).json();
    at("2026-12-15T15:00:00Z");
    const b = await (await todayFn(get("/api/today"), ctx())).json();
    expect(b.pick).toEqual(a.upcoming[0].pick);
    expect(b.upcoming).toHaveLength(5);
  });
  it("validates days; 502 when TheMealDB is down; 503 when data is missing", async () => {
    for (const d of ["0", "8", "x", "-1", "2.5"]) expect((await todayFn(get(`/api/today?days=${d}`), ctx())).status).toBe(400);
    mockFetch("down");
    expect((await todayFn(get("/api/today"), ctx())).status).toBe(502);
    setRestaurantsForTests({ restaurants: [] });
    expect((await todayFn(get("/api/today"), ctx())).status).toBe(503);
  });
});
