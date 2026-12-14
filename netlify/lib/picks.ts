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
  "drawn more often. Dishes without a home recipe are never picked, and the same dish is not picked two days in a row. " +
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

/** Candidates for a date in preference order: yesterday's first choice is moved out of first place. */
export function rankedForDate(candidates: Candidate[], date: string): Candidate[] {
  const order = orderForDate(candidates, date);
  if (order.length < 2) return order;
  const yesterday = orderForDate(candidates, addDays(date, -1))[0];
  return order[0] && key(order[0]) === key(yesterday) ? [...order.slice(1), order[0]] : order;
}

export function todayInNewYork(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: PICK_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Honest, user-readable reasons built only from our data and the recipe's own fields. */
export function buildReasons(c: Candidate, meal: NormalisedMeal): string[] {
  const reasons = [`Signature dish #${c.dish.rank} at ${c.restaurant.name}`];
  const label = matchLabel(c.dish.match);
  if (label === "Close match") reasons.push("Close match to the restaurant's version");
  else if (label === "Similar dish") reasons.push("Similar to the restaurant's version");
  if (meal.completeness.score >= COMPLETENESS_THRESHOLDS.high) {
    reasons.push(meal.youtube ? "Complete recipe with video" : "Complete recipe");
  } else if (meal.youtube) {
    reasons.push("Includes a video");
  }
  if (c.restaurant.cuisine) reasons.push(`${c.restaurant.cuisine} cuisine`);
  return reasons;
}
