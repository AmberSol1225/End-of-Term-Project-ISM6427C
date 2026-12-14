import type { Config, Context } from "@netlify/functions";
import { error, json, methodNotAllowed, notFound, PUBLIC_CACHE, badRequest } from "../lib/http.ts";
import { DataUnavailableError, loadRestaurants, type Restaurant } from "../lib/restaurants-data.ts";
import { getMeal, UpstreamError, ATTRIBUTION } from "../lib/mealdb.ts";
import { LABELS, matchLabel } from "../lib/scoring.ts";

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

export const matchOf = (score: number | null) => ({ score, label: matchLabel(score) });

async function listResponse(req: Request, context: Context): Promise<Response> {
  const all = await loadRestaurants();
  const url = new URL(req.url);
  const wantNearby = url.searchParams.get("sort") === "nearby";
  const lat = context.geo?.latitude;
  const lng = context.geo?.longitude;
  const geoSort = wantNearby && typeof lat === "number" && typeof lng === "number";

  let items = all.map((r: Restaurant) => ({
    slug: r.slug,
    name: r.name,
    city: r.city,
    county: r.county,
    cuisine: r.cuisine,
    neighborhood: r.neighborhood,
    image: r.image,
    dishCount: r.dishes.length,
    distanceKm:
      geoSort && r.lat !== null && r.lng !== null ? Math.round(haversineKm(lat!, lng!, r.lat, r.lng) * 10) / 10 : null,
  }));
  if (geoSort) {
    items = items.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || a.name.localeCompare(b.name));
  }
  // IP-derived location is used for this request only and never stored. A geo-sorted answer is
  // per-user, so it must not sit in a shared cache.
  return json(200, { restaurants: items, sortedBy: geoSort ? "nearby" : "name" }, { cache: geoSort ? "private, max-age=300" : PUBLIC_CACHE });
}

async function detailResponse(slug: string): Promise<Response> {
  const r = (await loadRestaurants()).find((x) => x.slug === slug);
  if (!r) return notFound("Restaurant not found.");
  // Look up each matched dish (<= a handful). A failed lookup degrades that dish, not the page.
  const meals = await Promise.all(
    r.dishes.map((d) => (d.idMeal && (d.match ?? 0) >= 0.5 ? getMeal(d.idMeal).catch((e) => (e instanceof UpstreamError ? undefined : Promise.reject(e))) : null)),
  );
  const dishes = r.dishes.map((d, i) => {
    const meal = meals[i];
    const eligible = !!d.idMeal && (d.match ?? 0) >= 0.5; // never show a poor match
    const hasRecipe = eligible && meal !== null; // meal undefined = lookup failed, keep the id
    return {
      rank: d.rank,
      name: d.name,
      nameLang: d.nameLang,
      type: d.type,
      idMeal: hasRecipe ? d.idMeal : null,
      match: d.idMeal ? matchOf(d.match) : { score: null, label: LABELS.none },
      completeness: meal ? meal.completeness : null,
      thumb: meal ? meal.imageMedium : null,
      sources: d.sources,
    };
  });
  return json(
    200,
    {
      restaurant: {
        slug: r.slug,
        name: r.name,
        city: r.city,
        county: r.county,
        cuisine: r.cuisine,
        neighborhood: r.neighborhood,
        website: r.website,
        lat: r.lat,
        lng: r.lng,
        image: r.image,
        sources: r.sources,
      },
      dishes,
      attribution: ATTRIBUTION,
      disclaimer: "Not affiliated with the restaurants listed. Recipes are home-cook versions inspired by each dish.",
    },
    { cache: PUBLIC_CACHE },
  );
}

export default async (req: Request, context: Context): Promise<Response> => {
  if (req.method !== "GET") return methodNotAllowed(["GET"]);
  try {
    const slug = context.params?.slug;
    if (slug === undefined) return await listResponse(req, context);
    if (!/^[a-z0-9-]{1,80}$/.test(slug)) return badRequest("Bad restaurant slug.", "bad_slug");
    return await detailResponse(slug);
  } catch (e) {
    if (e instanceof DataUnavailableError) return error(503, "data_unavailable", "Restaurant list is unavailable. Try again in a minute.");
    if (e instanceof UpstreamError) return error(502, "upstream_error", "Recipe service is unavailable. Try again in a minute.");
    return error(500, "internal_error", "Something went wrong.");
  }
};

export const config: Config = {
  path: ["/api/restaurants", "/api/restaurants/:slug"],
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ["ip", "domain"] },
};
