import type { Config, Context } from "@netlify/functions";
import { badRequest, error, json, methodNotAllowed, PUBLIC_CACHE } from "../lib/http.ts";
import { ATTRIBUTION, searchMeals, UpstreamError } from "../lib/mealdb.ts";

export default async (req: Request, _context: Context): Promise<Response> => {
  if (req.method !== "GET") return methodNotAllowed(["GET"]);
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  if (!q) return badRequest("Type a dish name to search.", "missing_query");
  if (q.length > 64) return badRequest("Search text is too long (64 characters at most).", "query_too_long");
  try {
    const meals = await searchMeals(q);
    return json(200, { meals, attribution: ATTRIBUTION }, { cache: PUBLIC_CACHE });
  } catch (e) {
    if (e instanceof UpstreamError) return error(502, "upstream_error", "Recipe service is unavailable. Try again in a minute.");
    return error(500, "internal_error", "Something went wrong.");
  }
};

export const config: Config = {
  path: "/api/search",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 30, aggregateBy: ["ip", "domain"] },
};
