import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { clearMealCache, getMeal, normaliseMeal, searchMeals, UpstreamError } from "../../netlify/lib/mealdb.ts";

const fixture = (n: string) => readFileSync(new URL(`../fixtures/mealdb/${n}`, import.meta.url), "utf8");
const ok = (body: string) => new Response(body, { status: 200 });

beforeEach(() => {
  clearMealCache();
  delete process.env.MEALDB_BASE_URL;
  delete process.env.MEALDB_API_KEY;
});
afterEach(() => vi.unstubAllGlobals());

describe("normaliseMeal", () => {
  const meal = normaliseMeal(JSON.parse(fixture("lookup-52937.json")).meals[0]);
  it("maps the recorded meal", () => {
    expect(meal.id).toBe("52937");
    expect(meal.area).toBe("Jamaican");
    expect(meal.ingredients).toHaveLength(20);
    expect(meal.ingredients[0].name).toBeTruthy();
    expect(meal.steps.length).toBeGreaterThan(2);
    expect(meal.mealUrl).toBe("https://www.themealdb.com/meal/52937");
    expect(meal.attribution).toBe("Recipe data and imagery: TheMealDB");
    expect(meal.image).toMatch(/\/large$/);
    expect(meal.imageSmall).toMatch(/\/small$/);
  });
  it("keeps blank measures and nulls out missing optional fields", () => {
    const m = normaliseMeal({ idMeal: "1", strMeal: "X", strArea: null, strIngredient1: "Salt", strMeasure1: "", strIngredient2: null, strInstructions: "a\nb" });
    expect(m.ingredients).toEqual([{ name: "Salt", measure: "" }]);
    expect(m.area).toBeNull();
    expect(m.youtube).toBeNull();
    expect(m.image).toBeNull();
    expect(m.tags).toEqual([]);
  });
});

describe("client", () => {
  it("looks up by id with default base and key 1, no live call", async () => {
    const f = vi.fn(async () => ok(fixture("lookup-52937.json")));
    vi.stubGlobal("fetch", f);
    const meal = await getMeal("52937");
    expect(meal?.name).toMatch(/Jerk chicken/);
    expect((f.mock.calls[0] as unknown[])[0]).toBe("https://www.themealdb.com/api/json/v1/1/lookup.php?i=52937");
  });
  it("honours MEALDB_BASE_URL and MEALDB_API_KEY", async () => {
    process.env.MEALDB_BASE_URL = "http://localhost:9/mock/";
    process.env.MEALDB_API_KEY = "abc";
    const f = vi.fn(async () => ok('{"meals":null}'));
    vi.stubGlobal("fetch", f);
    await getMeal("1");
    expect((f.mock.calls[0] as unknown[])[0]).toBe("http://localhost:9/mock/abc/lookup.php?i=1");
  });
  it("meals:null -> null, and caches the answer", async () => {
    const f = vi.fn(async () => ok('{"meals":null}'));
    vi.stubGlobal("fetch", f);
    expect(await getMeal("5")).toBeNull();
    expect(await getMeal("5")).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("rejects non-numeric ids without calling out", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await getMeal("../x")).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
  it("search encodes the query and returns summaries; null -> []", async () => {
    const f = vi.fn(async () => ok(JSON.stringify({ meals: [{ idMeal: "7", strMeal: "A&B", strMealThumb: "https://x/t.jpg" }] })));
    vi.stubGlobal("fetch", f);
    expect(await searchMeals("a b&c")).toEqual([{ id: "7", name: "A&B", image: "https://x/t.jpg/small" }]);
    expect((f.mock.calls[0] as unknown[])[0]).toContain("s=a+b%26c");
    vi.stubGlobal("fetch", async () => ok('{"meals":null}'));
    expect(await searchMeals("zzz")).toEqual([]);
  });
  it("maps HTTP errors, bad JSON and network failures to UpstreamError", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 503 }));
    await expect(getMeal("1")).rejects.toBeInstanceOf(UpstreamError);
    vi.stubGlobal("fetch", async () => ok("<html>"));
    await expect(getMeal("2")).rejects.toBeInstanceOf(UpstreamError);
    vi.stubGlobal("fetch", async () => { throw new TypeError("down"); });
    await expect(getMeal("3")).rejects.toBeInstanceOf(UpstreamError);
  });
  it("times out after 5 s", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", (_u: string, init: RequestInit) => new Promise((_r, rej) => init.signal!.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" })))));
    const p = getMeal("4");
    const assertion = expect(p).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(5001);
    await assertion;
    vi.useRealTimers();
  });
});
