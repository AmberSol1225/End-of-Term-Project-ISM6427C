// Pure scoring helpers (recipe-scoring skill, docs/01 section 1.4). No I/O.
// TheMealDB has no ratings: these are THREE SEPARATE things and none is a "rating":
//   1. signature rank   -> curated in data/restaurants.json (not computed here)
//   2. match score      -> matchScore() below, how close a TheMealDB recipe is to the restaurant's dish
//   3. completeness     -> completeness() below, how complete the recipe's own fields are

export const LABELS = {
  close: "Close match",
  similar: "Similar dish",
  none: "No home recipe yet",
} as const;

export const MATCH_THRESHOLDS = { close: 0.75, similar: 0.5 } as const;
export const COMPLETENESS_THRESHOLDS = { high: 80, mid: 50 } as const;
export const COMPLETENESS_LABELS = { high: "Very complete", mid: "Fairly complete", low: "Basic" } as const;

const STOP_WORDS = new Set(["the", "with", "house", "style", "de", "la", "el"]);

/** Lower-case, strip accents, keep letters/digits only. */
export function foldText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Tokens after folding and removing stop words. */
export function tokens(s: string): string[] {
  return foldText(s)
    .split(" ")
    .filter((t) => t && !STOP_WORDS.has(t));
}

export function jaccard(a: Iterable<string>, b: Iterable<string>): number {
  const A = new Set(a);
  const B = new Set(b);
  if (A.size === 0 && B.size === 0) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

/**
 * PINNED DEFINITION (project decision, Basil): nameSimilarity = Jaccard similarity of the
 * token SETS of the two names, after folding (lower-case, accents stripped) and stop-word removal
 * (the, with, house, style, de, la, el). No stemming, no fuzzy matching, so it is reproducible.
 */
export function nameSimilarity(dishName: string, mealName: string): number {
  return jaccard(tokens(dishName), tokens(mealName));
}

// Light singularisation used for ingredient tokens only ("peppers" == "pepper").
function ingredientTokens(names: string[]): string[] {
  const out: string[] = [];
  for (const n of names) {
    for (const t of tokens(n)) out.push(t.length > 3 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t);
  }
  return out;
}

/** Jaccard on the flattened, normalised ingredient-name tokens ("beef brisket" -> beef, brisket). */
export function ingredientOverlap(keyIngredients: string[], mealIngredients: string[]): number {
  return jaccard(ingredientTokens(keyIngredients), ingredientTokens(mealIngredients));
}

export type MatchInput = {
  dishName: string;
  mealName: string;
  restaurantCuisine?: string | null;
  mealArea?: string | null;
  dishType?: string | null;
  mealCategory?: string | null;
  keyIngredients?: string[];
  mealIngredients?: string[];
};

/** match = 0.50 name + 0.20 area + 0.15 category + 0.15 ingredient overlap; 0..1, 2 decimals. */
export function matchScore(i: MatchInput): number {
  const same = (a?: string | null, b?: string | null) => !!a && !!b && foldText(a) === foldText(b);
  const score =
    0.5 * nameSimilarity(i.dishName, i.mealName) +
    0.2 * (same(i.restaurantCuisine, i.mealArea) ? 1 : 0) +
    0.15 * (same(i.dishType, i.mealCategory) ? 1 : 0) +
    0.15 * ingredientOverlap(i.keyIngredients ?? [], i.mealIngredients ?? []);
  return Math.round(score * 100) / 100;
}

export type MatchLabel = (typeof LABELS)[keyof typeof LABELS];

/** >= 0.75 Close match; 0.50-0.74 Similar dish; < 0.50 (or missing) No home recipe yet. */
export function matchLabel(score: number | null | undefined): MatchLabel {
  if (typeof score !== "number" || Number.isNaN(score)) return LABELS.none;
  if (score >= MATCH_THRESHOLDS.close) return LABELS.close;
  if (score >= MATCH_THRESHOLDS.similar) return LABELS.similar;
  return LABELS.none;
}

// ---------- recipe completeness (0-100), TheMealDB fields only ----------

export type RawMeal = Record<string, string | null | undefined>;

/** Split instructions into steps on line breaks and "STEP n" markers; drop empty lines and bare numbers. */
export function parseSteps(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const line of (text ?? "").replace(/\r/g, "\n").split("\n")) {
    for (const part of line.split(/(?=\bSTEP\s*\d+\b)/)) {
      const s = part.trim().replace(/^step\s*\d+\s*[:.)-]?\s*/i, "").trim();
      if (!s || /^\d+[.)]?$/.test(s)) continue;
      out.push(s);
    }
  }
  return out;
}

export type IngredientPair = { name: string; measure: string };

/** Pair strIngredientN with strMeasureN for N = 1..20; skip empty names, keep blank measures. */
export function pairIngredients(meal: RawMeal): IngredientPair[] {
  const out: IngredientPair[] = [];
  for (let n = 1; n <= 20; n++) {
    const name = (meal[`strIngredient${n}`] ?? "").trim();
    if (!name) continue;
    out.push({ name, measure: (meal[`strMeasure${n}`] ?? "").trim() });
  }
  return out;
}

export type Completeness = { score: number; label: string };

export function completenessLabel(score: number): string {
  if (score >= COMPLETENESS_THRESHOLDS.high) return COMPLETENESS_LABELS.high;
  if (score >= COMPLETENESS_THRESHOLDS.mid) return COMPLETENESS_LABELS.mid;
  return COMPLETENESS_LABELS.low;
}

/**
 * 25 ingredients (5 each, max 25) + 15 every ingredient has a measure + 25 instruction length
 * (linear to 400 chars) + 10 steps detectable (>= 2) + 10 thumb + 10 YouTube + 5 source = 100.
 */
export function completeness(meal: RawMeal): Completeness {
  const ings = pairIngredients(meal);
  const instructions = (meal.strInstructions ?? "").trim();
  let score = 0;
  score += Math.min(25, ings.length * 5);
  if (ings.length > 0 && ings.every((i) => i.measure !== "")) score += 15;
  score += Math.round((25 * Math.min(instructions.length, 400)) / 400);
  if (parseSteps(instructions).length >= 2) score += 10;
  if ((meal.strMealThumb ?? "").trim()) score += 10;
  if ((meal.strYoutube ?? "").trim()) score += 10;
  if ((meal.strSource ?? "").trim()) score += 5;
  return { score, label: completenessLabel(score) };
}
