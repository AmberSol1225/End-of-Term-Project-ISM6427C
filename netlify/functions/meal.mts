import type { Config, Context } from "@netlify/functions";
import { badRequest, error, json, methodNotAllowed, notFound, PUBLIC_CACHE } from "../lib/http.ts";
import { getMeal, UpstreamError } from "../lib/mealdb.ts";

export default async (req: Request, context: Context): Promise<Response> => {
  if (req.method !== "GET") return methodNotAllowed(["GET"]);
  const id = context.params?.id ?? "";
  if (!/^\d+$/.test(id) || id.length > 12) return badRequest("Meal id must be digits only.", "bad_id");
  try {
    const meal = await getMeal(id); // lookup.php?i=, never filter data
    if (!meal) return notFound("No recipe found for that id.");
    return json(200, meal, { cache: PUBLIC_CACHE });
  } catch (e) {
    if (e instanceof UpstreamError) return error(502, "upstream_error", "Recipe service is unavailable. Try again in a minute.");
    return error(500, "internal_error", "Something went wrong.");
  }
};

export const config: Config = {
  path: "/api/meal/:id",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ["ip", "domain"] },
};
