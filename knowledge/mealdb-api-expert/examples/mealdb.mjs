// Small, correct TheMealDB client + normaliser used by the examples.
// Docs: https://www.themealdb.com/api.php, https://www.themealdb.com/AGENTS.md
const BASE = "https://www.themealdb.com/api/json/v1/";

export function ingredients(meal) {
  const out = [];
  for (let n = 1; n <= 20; n++) {
    const name = (meal[`strIngredient${n}`] ?? "").trim();
    if (!name) continue;                                   // skip null or empty slots
    out.push({ name, measure: (meal[`strMeasure${n}`] ?? "").trim() }); // keep blank measures
  }
  return out;
}

export function normalise(meal) {
  return {
    id: meal.idMeal,
    name: meal.strMeal,
    category: meal.strCategory ?? null,
    area: meal.strArea ?? null,
    image: meal.strMealThumb,
    imageSmall: meal.strMealThumb ? `${meal.strMealThumb}/small` : null,
    video: meal.strYoutube || null,
    source: meal.strSource || null,
    tags: meal.strTags ? meal.strTags.split(",").map((t) => t.trim()).filter(Boolean) : [],
    ingredients: ingredients(meal),
    steps: (meal.strInstructions ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
    pageUrl: `https://www.themealdb.com/meal/${meal.idMeal}`,
    attribution: "Recipe data and imagery: TheMealDB (https://www.themealdb.com/)",
  };
}

// fetchImpl is injectable so tests and examples run offline against fixtures.
export function createClient({ key = "1", fetchImpl = fetch } = {}) {
  async function get(path, params) {
    const qs = new URLSearchParams(params).toString(); // URL-encodes user input
    const res = await fetchImpl(`${BASE}${encodeURIComponent(key)}/${path}?${qs}`);
    if (!res.ok) throw new Error(`TheMealDB ${res.status}`);
    const body = await res.json();
    return body.meals ?? [];                              // {"meals":null} => []
  }
  return {
    searchByName: (s) => get("search.php", { s }),
    filterByIngredient: (i) => get("filter.php", { i: i.trim().replace(/\s+/g, "_") }),
    filterByArea: (a) => get("filter.php", { a }),
    lookup: async (id) => (await get("lookup.php", { i: id }))[0] ?? null,
  };
}

// Offline fetch that serves the recorded fixtures by URL.
import { readFileSync } from "node:fs";
export function fixtureFetch(map) {
  const dir = new URL("./fixtures/", import.meta.url);
  return async (url) => {
    const u = new URL(url);
    const key = `${u.pathname.split("/").pop()}?${u.searchParams.toString()}`;
    const file = map[key];
    if (!file) return new Response('{"meals":null}', { status: 200 });
    return new Response(readFileSync(new URL(file, dir)), { status: 200 });
  };
}
