// Meal planner: three looked-up meals -> plan with variety + merged shopping list.
// Measures are free text, so we list them side by side instead of adding them.
import assert from "node:assert/strict";
import { createClient, normalise, fixtureFetch } from "./mealdb.mjs";

const api = createClient({ fetchImpl: fixtureFetch({
  "lookup.php?i=52772": "lookup-52772.json",
  "lookup.php?i=52850": "lookup-52850.json",
  "lookup.php?i=52771": "search-arrabiata.json",
}) });

const ids = ["52772", "52850", "52771"];
const meals = (await Promise.all(ids.map(api.lookup))).filter(Boolean).map(normalise);
const days = ["Mon", "Tue", "Wed"];
const plan = meals.map((m, i) => ({ day: days[i], meal: m.name, area: m.area }));
console.table(plan);

const list = new Map();
for (const m of meals) for (const { name, measure } of m.ingredients) {
  const key = name.toLowerCase();
  const entry = list.get(key) ?? { name: key, uses: [] };
  entry.uses.push(`${measure || "to taste"} (${m.name})`);
  list.set(key, entry);
}
const shopping = [...list.values()].sort((a, b) => a.name.localeCompare(b.name));
for (const s of shopping.filter((s) => s.uses.length > 1)) console.log(`${s.name}: ${s.uses.join(" + ")}`);
console.log(`${shopping.length} distinct ingredients for ${meals.length} meals`);

assert.equal(new Set(plan.map((p) => p.area)).size, 3);          // variety across areas
assert.deepEqual(list.get("olive oil").uses.length, 2);          // merged across meals
assert.equal(shopping.length, 9 + 10 + 8 - 1);                   // one overlap
console.log("OK 03-meal-planner");
