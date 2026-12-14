// Deterministic "today's pick" rotation. TheMealDB has NO popularity data, so this is NOT a
// trend or popularity ranking. It is a seeded weighted draw over our curated dishes.
import type { Dish, Restaurant } from "./restaurants-data.ts";
import type { NormalisedMeal } from "./mealdb.ts";
import { matchLabel, COMPLETENESS_THRESHOLDS } from "./scoring.ts";

export const PICK_TIMEZONE = "America/New_York";

export const PICK_METHOD =
  "Dish of the day is a fixed daily rotation over our curated signature dishes, not a popularity or trend ranking " +
  "(TheMealDB has no popularity data). Each day is drawn with a seed made from the date, so it is the same all day " +
  "and different on other days. Dishes with a better signature rank (#1 is most likely) and a closer recipe match are " +
  "drawn more often. Dishes without a home recipe are never picked, and the same dish isn't picked two days in a row. " +
  "Recipe completeness is shown with each pick but is not part of the draw.";

export type Candidate = { restaurant: Restaurant; dish: Dish & { idMeal: string; match: number } };

/** Dishes eligible for a pick: has an idMeal and a stored match at or above 0.50 (never a poor match). */
export function candidatesOf(restaurants: Restaurant[]): Candidate[] {
  const out: Candidate[] = [];
  for (const restaurant of restaurants) {
    for (const dish of restaurant.dishes) {
      if (dish.idMeal && typeof dish.match === "number" && dish.match >= 0.5) {
        out.push({ restaurant, dish: dish as Candidate["dish"] });
      }
    }
  }
  return out;
}

/** weight = rank weight (1/sqrt(rank)) x match^2. Rank 1 at match 0.9 beats rank 5 at match 0.6 about 6:1. */
export function weightOf(c: Candidate): number {
  return (1 / Math.sqrt(Math.max(1, c.dish.rank))) * c.dish.match ** 2;
}

// FNV-1a string hash -> mulberry32 PRNG
export function hashSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const key = (c: Candidate) => `${c.restaurant.slug}#${c.dish.rank}#${c.dish.idMeal}`;

/** Weighted order without replacement for one date (YYYY-MM-DD). Pure function of (candidates, date). */
export function orderForDate(candidates: Candidate[], date: string): Candidate[] {
  const pool = [...candidates].sort((a, b) => key(a).localeCompare(key(b))); // input-order independent
  const rand = rng(hashSeed(`mealdb-pick:${date}`));
  const out: Candidate[] = [];
  while (pool.length) {
    const total = pool.reduce((s, c) => s + weightOf(c), 0);
    let r = rand() * total;
    let idx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      r -= weightOf(pool[i]);
      if (r < 0) {
        idx = i;
        break;
      }
    }
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// The no-repeat rule must compare against the dish that was ACTUALLY chosen yesterday, and yesterday's
// choice itself depends on the day before. So the chain starts at a fixed epoch (the first day's choice is
// its raw first draw) and walks forward. Pure and deterministic; memoised per candidate list.
export const PICK_EPOCH = "2026-01-01";
const chosenMemo = new WeakMap<Candidate[], Map<string, string>>();

function chosenKey(candidates: Candidate[], date: string): string | null {
  if (candidates.length === 0) return null;
  let memo = chosenMemo.get(candidates);
  if (!memo) chosenMemo.set(candidates, (memo = new Map()));
  const start = date < PICK_EPOCH ? date : PICK_EPOCH;
  let prev: string | null = null;
  for (let d = start; d <= date; d = addDays(d, 1)) {
    const hit = memo.get(d);
    if (hit !== undefined) {
      prev = hit;
      continue;
    }
    const order = orderForDate(candidates, d);
    const first = order.length > 1 && key(order[0]) === prev ? order[1] : order[0];
    prev = key(first);
    memo.set(d, prev);
  }
  return prev;
}

/**
 * Candidates for a date in preference order. The first entry is never the dish chosen the day before
 * (when there is more than one candidate). If a recipe lookup fails the caller moves to the next entry,
 * which can then repeat; that is a degraded day, not the normal rule.
 */
export function rankedForDate(candidates: Candidate[], date: string): Candidate[] {
  const order = orderForDate(candidates, date);
  if (order.length < 2) return order;
  const yesterday = chosenKey(candidates, addDays(date, -1));
  return key(order[0]) === yesterday ? [...order.slice(1), order[0]] : order;
}

export function todayInNewYork(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: PICK_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Honest, user-readable reasons built only from our data and the recipe's own fields. */
export function buildReasons(c: Candidate, meal: NormalisedMeal): string[] {
  const reasons = [`Signature dish #${c.dish.rank} at ${c.restaurant.name}`];
  const label = matchLabel(c.dish.match);
  if (label === "Close match") reasons.push("Close match for this dish");
  else if (label === "Similar dish") reasons.push("A similar dish, so read the ingredients first");
  if (meal.completeness.score >= COMPLETENESS_THRESHOLDS.high) {
    reasons.push(meal.youtube ? "Complete recipe with video" : "Complete recipe");
  } else if (meal.youtube) {
    reasons.push("Includes a video");
  }
  if (c.restaurant.cuisine) reasons.push(`${c.restaurant.cuisine} cuisine`);
  reasons.push("Picked by today's draw");
  return reasons;
}
