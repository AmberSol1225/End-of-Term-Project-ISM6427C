// Example 1: a modern Netlify Function (Request -> Response) with config.path,
// config.method and config.rateLimit, tested locally by calling the default export
// with real web-platform Request objects. No network: TheMealDB is faked.
// Docs: knowledge/netlify-engineer/docs/01-functions-and-limits.md, 04-headers-and-rate-limits.md
import assert from "node:assert/strict";

// ---- the function file (what would live in netlify/functions/recipe.mjs) ----
export function makeRecipeFunction({ fetchImpl = fetch, key = process.env.MEALDB_API_KEY || "1" } = {}) {
  return async (req, context) => {
    // Function responses do NOT get [[headers]] from netlify.toml: set them here.
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    };
    const id = context?.params?.id ?? new URL(req.url).pathname.split("/").pop();
    if (!/^\d{1,7}$/.test(id)) {
      return Response.json({ error: "Recipe id must be a number." }, { status: 400, headers });
    }
    try {
      const res = await fetchImpl(
        `https://www.themealdb.com/api/json/v1/${key}/lookup.php?i=${id}`,
        { signal: AbortSignal.timeout(8000) }, // stay far below the 60 s limit
      );
      if (!res.ok) throw new Error(`upstream ${res.status}`);
      const body = await res.json();
      if (!body.meals) return Response.json({ error: "No recipe with that id." }, { status: 404, headers });
      const m = body.meals[0];
      return Response.json(
        { id: m.idMeal, name: m.strMeal, source: "TheMealDB", sourceUrl: `https://www.themealdb.com/meal/${m.idMeal}` },
        { headers },
      );
    } catch {
      // Never leak upstream URLs (they contain the key) or stack traces.
      return Response.json({ error: "Recipes are unavailable right now. Try again soon." },
        { status: 502, headers: { ...headers, "Cache-Control": "no-store" } });
    }
  };
}
export default makeRecipeFunction();
export const config = {
  path: "/api/meal/:id",
  method: ["GET"],
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

// ---- a config lint that encodes the documented rules ----
export function lintConfig(cfg) {
  const problems = [];
  if (!cfg.path) problems.push("rateLimit needs config.path (docs: rate limiting > set limits for functions)");
  if (cfg.rateLimit) {
    const { windowLimit, windowSize, aggregateBy, action, to } = cfg.rateLimit;
    if (!Number.isInteger(windowLimit) || windowLimit < 1) problems.push("windowLimit must be a positive integer");
    if (!Number.isInteger(windowSize) || windowSize < 1 || windowSize > 180) problems.push("windowSize must be 1..180 seconds");
    if (aggregateBy && !aggregateBy.every((a) => ["ip", "domain"].includes(a))) problems.push("aggregateBy accepts ip and domain");
    if (action === "rewrite" && !to) problems.push("action rewrite needs `to`");
  }
  return problems;
}

// ---- checks (run: node 01-function-handler.mjs) ----
if (import.meta.url === `file://${process.argv[1]}`) {
  const fixture = { meals: [{ idMeal: "52772", strMeal: "Teriyaki Chicken Casserole" }] };
  const calls = [];
  const okFetch = async (url) => { calls.push(url); return new Response(JSON.stringify(url.includes("i=52772") ? fixture : { meals: null })); };
  const fn = makeRecipeFunction({ fetchImpl: okFetch, key: "1" });

  let res = await fn(new Request("https://example.netlify.app/api/meal/52772"), { params: { id: "52772" } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=300");
  assert.equal((await res.json()).name, "Teriyaki Chicken Casserole");

  res = await fn(new Request("https://example.netlify.app/api/meal/1"), { params: { id: "1" } });
  assert.equal(res.status, 404);

  res = await fn(new Request("https://example.netlify.app/api/meal/x"), { params: { id: "../../etc" } });
  assert.equal(res.status, 400);
  assert.equal(calls.length, 2, "invalid id never reaches TheMealDB");

  const down = makeRecipeFunction({ fetchImpl: async () => new Response("oops", { status: 503 }), key: "SECRETKEY" });
  res = await down(new Request("https://example.netlify.app/api/meal/52772"), { params: { id: "52772" } });
  const text = await res.text();
  assert.equal(res.status, 502);
  assert.ok(!text.includes("SECRETKEY") && !text.includes("themealdb.com/api"), "error hides key and upstream URL");
  assert.equal(res.headers.get("cache-control"), "no-store");

  assert.deepEqual(lintConfig(config), []);
  assert.deepEqual(lintConfig({ rateLimit: { windowLimit: 5, windowSize: 600 } }),
    ["rateLimit needs config.path (docs: rate limiting > set limits for functions)", "windowSize must be 1..180 seconds"]);
  assert.deepEqual(lintConfig({ path: "/x", rateLimit: { windowLimit: 5, windowSize: 60, action: "rewrite" } }), ["action rewrite needs `to`"]);
  console.log("200 / 404 / 400 / 502 paths OK; key never leaked; config lint OK");
  console.log("OK 01-function-handler");
}
