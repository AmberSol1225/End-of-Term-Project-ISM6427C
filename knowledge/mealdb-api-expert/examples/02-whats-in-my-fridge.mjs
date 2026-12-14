// What's-in-my-fridge on the FREE key: one-ingredient filter, then lookup every
// candidate and compare full ingredient lists (AGENTS.md / SKILL.md rules).
import assert from "node:assert/strict";
import { createClient, normalise, fixtureFetch } from "./mealdb.mjs";

const api = createClient({ fetchImpl: fixtureFetch({
  "filter.php?i=chicken_breast": "filter-chicken_breast.json",
  "lookup.php?i=52850": "lookup-52850.json",
  "lookup.php?i=52820": "lookup-52820.json",
}) });

const norm = (s) => s.toLowerCase().replace(/s\b/g, "").trim(); // "Onions" ~ "onion"
const PANTRY = new Set(["salt", "pepper", "water", "olive oil", "vegetable oil"].map(norm));

async function fridge(have, { anchor, maxCandidates = 8 }) {
  const haveSet = new Set([...have.map(norm), ...PANTRY]);
  const candidates = (await api.filterByIngredient(anchor)).slice(0, maxCandidates);
  const results = [];
  for (const c of candidates) {
    const full = await api.lookup(c.idMeal);           // never trust the filter summary
    if (!full) continue;                               // fixture not recorded => skipped
    const meal = normalise(full);
    const names = [...new Set(meal.ingredients.map((i) => norm(i.name)))];
    const missing = names.filter((n) => !haveSet.has(n));
    results.push({ id: meal.id, name: meal.name, missing, exact: missing.length === 0 });
  }
  return results.sort((a, b) => a.missing.length - b.missing.length);
}

const res = await fridge(
  ["chicken breast", "onion", "ginger", "harissa spice", "dried apricots", "chickpeas", "couscous", "chicken stock", "coriander"],
  { anchor: "chicken breast", maxCandidates: 20 }, // 17 hits; only 2 lookups are recorded
);
for (const r of res) console.log(`${r.exact ? "EXACT " : "NEEDS "} ${r.name}${r.missing.length ? " — missing: " + r.missing.join(", ") : ""}`);

assert.equal(res[0].name, "Chicken Couscous");
assert.equal(res[0].exact, true);
assert.ok(res.find((r) => r.name === "Katsu Chicken curry").missing.includes("breadcrumb"));
console.log("OK 02-whats-in-my-fridge");
