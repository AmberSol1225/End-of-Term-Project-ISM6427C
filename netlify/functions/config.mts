// GET /api/config — anonymous. The browser's only way to learn the Supabase project URL and the
// PUBLISHABLE key (both public by design; ADR 0010, docs/03 §3.5). Returns exactly these two keys.
// Never a secret key: readSupabaseEnv() refuses anything that does not start sb_publishable_.
// Does not read Authorization and calls nothing.
import type { Config } from "@netlify/functions";
import { readSupabaseEnv } from "../lib/auth";
import { error, json, methodNotAllowed, NO_STORE } from "../lib/http";

export default async (req: Request): Promise<Response> => {
  if (req.method !== "GET" && req.method !== "HEAD") return methodNotAllowed(["GET"]);
  const env = readSupabaseEnv();
  if (!env) {
    console.warn(JSON.stringify({ event: "config_missing", route: "/api/config" }));
    return error(503, "config_missing", "Sign-in isn't set up yet. Try again later.", { "Retry-After": "60" });
  }
  return json(200, { supabaseUrl: env.supabaseUrl, publishableKey: env.publishableKey }, { cache: NO_STORE });
};

export const config: Config = {
  path: "/api/config",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ["ip", "domain"] },
};
