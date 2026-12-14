// TheMealDB client + normaliser. Server-side only (Netlify Functions).
// Docs: https://www.themealdb.com/api.php and https://www.themealdb.com/AGENTS.md
//
// Env (read at call time):
//   MEALDB_API_KEY   default "1" (development key; a public release needs the supporter key)
//   MEALDB_BASE_URL  default https://www.themealdb.com/api/json/v1 . TEST/DEV ONLY override
//                    (point at a local mock); never set it in production.
import { completeness, parseSteps, pairIngredients, type Completeness, type IngredientPair, type RawMeal } from "./scoring.ts";

export const ATTRIBUTION = "Recipe data and imagery: TheMealDB";
export const ATTRIBUTION_URL = "https://www.themealdb.com/";
export const FETCH_TIMEOUT_MS = 5000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 300;

export class UpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpstreamError";
  }
}

export type NormalisedMeal = {
  id: string;
  name: string;
  area: string | null;
  category: string | null;
  /** Base thumbnail URL with /large appended (detail hero). */
  image: string | null;
  imageMedium: string | null;
  imageSmall: string | null;
  youtube: string | null;
  source: string | null;
  tags: string[];
  ingredients: IngredientPair[];
  steps: string[];
  completeness: Completeness;
  mealUrl: string;
  attribution: string;
  attributionUrl: string;
};

export type MealSummary = { id: string; name: string; image: string | null };

function baseUrl(): string {
  return (process.env.MEALDB_BASE_URL || "https://www.themealdb.com/api/json/v1").replace(/\/+$/, "");
}
function apiKey(): string {
  return process.env.MEALDB_API_KEY || "1";
}

const withSize = (thumb: string | null | undefined, size: "small" | "medium" | "large") =>
  thumb && thumb.trim() ? `${thumb.trim()}/${size}` : null;

export function normaliseMeal(raw: RawMeal): NormalisedMeal {
  const id = String(raw.idMeal ?? "");
  return {
    id,
    name: (raw.strMeal ?? "").trim(),
    area: (raw.strArea ?? "").trim() || null,
    category: (raw.strCategory ?? "").trim() || null,
    image: withSize(raw.strMealThumb, "large"),
    imageMedium: withSize(raw.strMealThumb, "medium"),
    imageSmall: withSize(raw.strMealThumb, "small"),
    youtube: (raw.strYoutube ?? "").trim() || null,
    source: (raw.strSource ?? "").trim() || null,
    tags: (raw.strTags ?? "").split(",").map((t) => t.trim()).filter(Boolean),
    ingredients: pairIngredients(raw),
    steps: parseSteps(raw.strInstructions),
    completeness: completeness(raw),
    mealUrl: `https://www.themealdb.com/meal/${id}`,
    attribution: ATTRIBUTION,
    attributionUrl: ATTRIBUTION_URL,
  };
}

async function getMeals(path: string, params: Record<string, string>): Promise<RawMeal[]> {
  const qs = new URLSearchParams(params).toString(); // URL-encodes user input
  const url = `${baseUrl()}/${encodeURIComponent(apiKey())}/${path}?${qs}`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) throw new UpstreamError(`TheMealDB answered ${res.status}`);
    const body = (await res.json()) as { meals?: RawMeal[] | null };
    return Array.isArray(body?.meals) ? body.meals : []; // {"meals":null} => []
  } catch (e) {
    if (e instanceof UpstreamError) throw e;
    throw new UpstreamError(e instanceof Error && e.name === "AbortError" ? "TheMealDB timed out" : "TheMealDB request failed");
  } finally {
    clearTimeout(timer);
  }
}

const cache = new Map<string, { at: number; meal: NormalisedMeal | null }>();
export function clearMealCache(): void {
  cache.clear();
}

/** Lookup by id (always, before showing a recipe). Returns null when TheMealDB has no such meal. */
export async function getMeal(id: string): Promise<NormalisedMeal | null> {
  if (!/^\d+$/.test(id)) return null;
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.meal;
  const rows = await getMeals("lookup.php", { i: id });
  const meal = rows[0] ? normaliseMeal(rows[0]) : null;
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(id, { at: Date.now(), meal });
  return meal;
}

/** search.php?s= summaries only. Empty array when nothing matches. */
export async function searchMeals(q: string): Promise<MealSummary[]> {
  const rows = await getMeals("search.php", { s: q });
  return rows.map((r) => ({
    id: String(r.idMeal ?? ""),
    name: (r.strMeal ?? "").trim(),
    image: withSize(r.strMealThumb, "small"),
  }));
}
