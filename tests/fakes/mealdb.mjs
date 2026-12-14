// Fake TheMealDB served at MEALDB_BASE_URL (netlify/lib/mealdb.ts calls <base>/<key>/<endpoint>).
// Real recorded JSON (tests/fixtures/mealdb, knowledge/mealdb-api-expert/examples/fixtures) is served as is.
// Meal ids that have no recording are SYNTHETIC: a copy of the recorded meal 52937 with another id and the
// name "Fixture dish <id>", so Today's pick and the restaurant pages always have a recipe to show.
// Special ids: 99999999 -> {"meals":null}; 500500 -> HTTP 500; 66666 -> a hostile meal name (XSS check).
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { listen, sendJson } from "./util.mjs";

export async function startMealdb(root) {
  const requests = [];
  const fault = { status: null };
  const read = (rel) => {
    const p = join(root, rel);
    return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
  };
  const recorded = new Map();
  for (const [id, rel] of [
    ["52937", "tests/fixtures/mealdb/lookup-52937.json"],
    ["52772", "knowledge/mealdb-api-expert/examples/fixtures/lookup-52772.json"],
    ["52820", "knowledge/mealdb-api-expert/examples/fixtures/lookup-52820.json"],
    ["52850", "knowledge/mealdb-api-expert/examples/fixtures/lookup-52850.json"],
  ]) {
    const j = read(rel);
    if (j?.meals?.[0]) recorded.set(id, j.meals[0]);
  }
  const template = recorded.get("52937");
  const searchArrabiata = read("knowledge/mealdb-api-expert/examples/fixtures/search-arrabiata.json");

  const meal = (id) => {
    if (recorded.has(id)) return recorded.get(id);
    if (!template) return null;
    const m = { ...template, idMeal: id, strMeal: `Fixture dish ${id}` };
    if (id === "66666") m.strMeal = `<img src=x onerror="window.__xss=1">Hostile <b>name</b>`;
    return m;
  };

  const srv = await listen((req, res, url) => {
    requests.push({ method: req.method, path: url.pathname, query: url.search });
    if (typeof fault.status === "number") return sendJson(res, fault.status, { message: "mealdb fault" });
    const m = /^\/([^/]+)\/(lookup|search|filter|list|random)\.php$/.exec(url.pathname);
    if (!m) return sendJson(res, 404, { message: "fake mealdb: no route" });
    const [, , endpoint] = m;
    if (endpoint === "lookup") {
      const id = url.searchParams.get("i") ?? "";
      if (id === "500500") return sendJson(res, 500, { message: "boom" });
      if (id === "99999999") return sendJson(res, 200, { meals: null });
      const found = meal(id);
      return sendJson(res, 200, { meals: found ? [found] : null });
    }
    if (endpoint === "search") {
      const s = (url.searchParams.get("s") ?? "").toLowerCase();
      if (s.includes("arrabiata") && searchArrabiata) return sendJson(res, 200, searchArrabiata);
      if (s.includes("jerk") && template) return sendJson(res, 200, { meals: [template] });
      return sendJson(res, 200, { meals: null });
    }
    return sendJson(res, 200, { meals: null });
  });

  return {
    url: srv.url,
    requests,
    setFault(status) {
      fault.status = status;
    },
    close: srv.close,
  };
}
