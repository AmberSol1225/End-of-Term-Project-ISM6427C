// Loads data/restaurants.json (curated by restaurant-data-curator; schema in the
// restaurant-data-curation skill). Read with fs at runtime (not a JSON import) so a missing or
// invalid file produces a clean 503 instead of breaking the whole function bundle at build time.
// Functions get data/** through netlify.toml `included_files`. UNVERIFIED on a real deploy:
// where the bundled file lands, so we try several roots (cwd, LAMBDA_TASK_ROOT, next to the source).
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export type Source = { url: string; checked?: string };
export type Dish = {
  name: string;
  nameLang: string | null;
  rank: number;
  type: string | null;
  keyIngredients: string[];
  idMeal: string | null;
  /** Stored match score 0..1 (recipe-scoring formula), null when there is no home recipe. */
  match: number | null;
  sources: Source[];
};
export type Restaurant = {
  slug: string;
  name: string;
  city: string;
  county: string | null;
  cuisine: string;
  neighborhood: string | null;
  website: string | null;
  lat: number | null;
  lng: number | null;
  image: string | null;
  sources: Source[];
  dishes: Dish[];
};

export class DataUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DataUnavailableError";
  }
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const sources = (v: unknown): Source[] =>
  Array.isArray(v)
    ? v.flatMap((s) => (s && typeof s.url === "string" ? [{ url: s.url, ...(str(s.checked) ? { checked: str(s.checked)! } : {}) }] : []))
    : [];

/** Validate and shape the file. Malformed restaurants/dishes are dropped, never guessed. */
export function parseRestaurants(raw: unknown): Restaurant[] {
  const list = (raw as { restaurants?: unknown })?.restaurants;
  if (!Array.isArray(list)) throw new DataUnavailableError("restaurants.json has no restaurants array");
  const out: Restaurant[] = [];
  for (const r of list) {
    const slug = str(r?.slug);
    const name = str(r?.name);
    if (!slug || !name || !/^[a-z0-9-]+$/.test(slug)) continue;
    const dishes: Dish[] = [];
    for (const d of Array.isArray(r.dishes) ? r.dishes : []) {
      const dn = str(d?.name);
      const rank = num(d?.rank);
      if (!dn || rank === null) continue;
      const idMeal = typeof d.idMeal === "string" && /^\d+$/.test(d.idMeal) ? d.idMeal : null;
      dishes.push({
        name: dn,
        nameLang: str(d.nameLang),
        rank,
        type: str(d.type),
        keyIngredients: Array.isArray(d.keyIngredients) ? d.keyIngredients.filter((x: unknown) => typeof x === "string") : [],
        idMeal,
        match: idMeal ? num(d.match) : null,
        sources: sources(d.sources),
      });
    }
    dishes.sort((a, b) => a.rank - b.rank);
    out.push({
      slug,
      name,
      city: str(r.city) ?? "",
      county: str(r.county),
      cuisine: str(r.cuisine) ?? "",
      neighborhood: str(r.neighborhood),
      website: str(r.website),
      lat: num(r.lat),
      lng: num(r.lng),
      image: str(r.image),
      sources: sources(r.sources),
      dishes,
    });
  }
  return out;
}

let override: Restaurant[] | null = null;
let cached: { at: number; data: Restaurant[] } | null = null;
const TTL_MS = 5 * 60 * 1000;

/** Tests only: inject data (raw file contents) or pass null to reset. */
export function setRestaurantsForTests(raw: unknown | null): void {
  override = raw === null ? null : parseRestaurants(raw);
  cached = null;
}

function candidatePaths(): string[] {
  const rel = join("data", "restaurants.json");
  const roots = [process.cwd(), process.env.LAMBDA_TASK_ROOT, process.env.NETLIFY_FUNCTIONS_ROOT].filter(Boolean) as string[];
  const paths = roots.map((r) => join(r, rel));
  try {
    // next to this file: netlify/lib -> repo root (works under vitest and unbundled dev)
    const here = new URL("../../data/restaurants.json", import.meta.url);
    if (here.protocol === "file:") paths.push(decodeURIComponent(here.pathname));
  } catch {
    /* bundled without import.meta.url */
  }
  return paths;
}

export async function loadRestaurants(): Promise<Restaurant[]> {
  if (override) return override;
  if (cached && Date.now() - cached.at < TTL_MS) return cached.data;
  let lastErr: unknown;
  for (const p of candidatePaths()) {
    try {
      const data = parseRestaurants(JSON.parse(await readFile(p, "utf8")));
      cached = { at: Date.now(), data };
      return data;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new DataUnavailableError(lastErr instanceof Error ? lastErr.message : "restaurants.json not found");
}
