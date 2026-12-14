import type { Config, Context } from "@netlify/functions";
import { badRequest, error, json, methodNotAllowed, PUBLIC_CACHE } from "../lib/http.ts";
import { ATTRIBUTION, getMeal, UpstreamError } from "../lib/mealdb.ts";
import { DataUnavailableError, loadRestaurants } from "../lib/restaurants-data.ts";
import { addDays, buildReasons, candidatesOf, PICK_METHOD, PICK_TIMEZONE, rankedForDate, todayInNewYork, type Candidate } from "../lib/picks.ts";
import { matchLabel } from "../lib/scoring.ts";

const MAX_TRIES = 6; // candidates tried per day if a recipe lookup returns nothing

async function pickFor(cands: Candidate[], date: string) {
  let upstream: unknown;
  for (const c of rankedForDate(cands, date).slice(0, MAX_TRIES)) {
    try {
      const meal = await getMeal(c.dish.idMeal);
      if (!meal) continue;
      return {
        dish: { name: c.dish.name, nameLang: c.dish.nameLang, rank: c.dish.rank, type: c.dish.type },
        restaurant: { slug: c.restaurant.slug, name: c.restaurant.name, city: c.restaurant.city, cuisine: c.restaurant.cuisine, neighborhood: c.restaurant.neighborhood },
        meal: { id: meal.id, name: meal.name, image: meal.imageMedium, area: meal.area, category: meal.category, youtube: meal.youtube },
        scores: {
          signatureRank: c.dish.rank,
          match: { score: c.dish.match, label: matchLabel(c.dish.match) },
          completeness: meal.completeness,
        },
        reasons: buildReasons(c, meal),
      };
    } catch (e) {
      if (!(e instanceof UpstreamError)) throw e;
      upstream = e;
    }
  }
  if (upstream) throw upstream;
  return null;
}

export default async (req: Request, _context: Context): Promise<Response> => {
  if (req.method !== "GET") return methodNotAllowed(["GET"]);
  const raw = new URL(req.url).searchParams.get("days");
  let days = 5;
  if (raw !== null) {
    if (!/^\d+$/.test(raw) || +raw < 1 || +raw > 7) return badRequest("days must be a whole number from 1 to 7.", "bad_days");
    days = +raw;
  }
  try {
    const cands = candidatesOf(await loadRestaurants());
    const date = todayInNewYork();
    if (cands.length === 0) return error(503, "data_unavailable", "No dishes are available yet.");
    const pick = await pickFor(cands, date);
    // days = how many following days to include in `upcoming`
    const rest = await Promise.allSettled(
      Array.from({ length: days }, (_, i) => addDays(date, i + 1)).map(async (d) => ({ date: d, pick: await pickFor(cands, d) })),
    );
    const upcoming = rest.flatMap((r) => (r.status === "fulfilled" && r.value.pick ? [r.value] : []));
    return json(
      200,
      { date, timezone: PICK_TIMEZONE, method: PICK_METHOD, pick, upcoming, attribution: ATTRIBUTION },
      { cache: PUBLIC_CACHE },
    );
  } catch (e) {
    if (e instanceof DataUnavailableError) return error(503, "data_unavailable", "Restaurant list is unavailable. Try again in a minute.");
    if (e instanceof UpstreamError) return error(502, "upstream_error", "Recipe service is unavailable. Try again in a minute.");
    return error(500, "internal_error", "Something went wrong.");
  }
};

export const config: Config = {
  path: "/api/today",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 30, aggregateBy: ["ip", "domain"] },
};
