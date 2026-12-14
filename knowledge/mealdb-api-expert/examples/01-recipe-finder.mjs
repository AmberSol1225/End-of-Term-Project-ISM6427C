// Recipe finder: restaurant dish name -> search -> lookup -> recipe card.
import assert from "node:assert/strict";
import { createClient, normalise, fixtureFetch } from "./mealdb.mjs";

const api = createClient({ fetchImpl: fixtureFetch({
  "search.php?s=Arrabiata": "search-arrabiata.json",
  "lookup.php?i=52771": "search-arrabiata.json", // same full record
}) });

async function findRecipe(dishName) {
  const hits = await api.searchByName(dishName);
  if (hits.length === 0) return { status: "no-recipe", dishName };
  const full = await api.lookup(hits[0].idMeal);   // always lookup before showing
  return { status: "ok", recipe: normalise(full) };
}

const found = await findRecipe("Arrabiata");
const r = found.recipe;
console.log(`${r.name} (${r.category}, ${r.area}) -> ${r.pageUrl}`);
for (const i of r.ingredients) console.log(`  - ${i.measure ? i.measure + " " : ""}${i.name}`);
console.log(`  ${r.steps.length} steps; video: ${r.video}`);
console.log(`  ${r.attribution}`);

assert.equal(r.ingredients.length, 8);
assert.deepEqual(r.ingredients[3], { name: "chopped tomatoes", measure: "1 tin" }); // trailing space trimmed
assert.equal(r.steps.length, 3);

const none = await findRecipe("Pastelito de guayaba");
console.log(none);
assert.equal(none.status, "no-recipe");
console.log("OK 01-recipe-finder");
