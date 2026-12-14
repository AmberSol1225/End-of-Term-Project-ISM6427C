// Maps a restaurant's cuisine to a TheMealDB area the safe way (skill rule 4):
// 1. the area must appear in list.php?a=list, and
// 2. filter.php?a=<area> must actually return meals. On 2026-12-14 "Cuban" and
//    "Haitian" were LISTED but returned {"meals": null}, so step 1 alone is not enough.
// Run: node 02-cuisine-to-area.mjs   (offline, reads fixtures/)
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const fx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

// Restaurant cuisine labels people use in South Florida -> the area spelling to try.
const ALIASES = { "jamaican": "Jamaican", "cuban": "Cuban", "haitian": "Haitian", "caribbean": null, "nuevo latino": null, "puerto rican": "Puerto Rican" };

export async function mapCuisine(cuisine, { listAreas, filterByArea }) {
  const wanted = ALIASES[cuisine.trim().toLowerCase()] ?? null;
  if (!wanted) return { cuisine, area: null, reason: "no single TheMealDB area for this cuisine" };
  const areas = new Set((await listAreas()).map((a) => a.strArea)); // Set also collapses the duplicate "Dominican"
  if (!areas.has(wanted)) return { cuisine, area: null, reason: `"${wanted}" is not in the area list` };
  let meals;
  try { meals = (await filterByArea(wanted)) ?? []; } // TheMealDB returns meals: null for "none"
  catch { return { cuisine, area: null, reason: `could not check meals for "${wanted}"; leave unmatched and retry later` }; }
  if (meals.length === 0) return { cuisine, area: null, reason: `"${wanted}" is listed but has 0 meals` };
  return { cuisine, area: wanted, meals: meals.length };
}

// Offline stand-ins for the two calls our Netlify function would make.
const deps = {
  listAreas: async () => fx("list-areas.json").meals,
  filterByArea: async (area) => {
    return fx(`filter-area-${area}.json`).meals; // throws when we have no fixture (like a network error)
  },
};

const results = [];
for (const c of ["Jamaican", "Cuban", "Haitian", "Caribbean", "Puerto Rican"]) results.push(await mapCuisine(c, deps));
for (const r of results) console.log(r.area ? `${r.cuisine} -> ${r.area} (${r.meals} meals in fixture)` : `${r.cuisine} -> null (${r.reason})`);

assert.equal(results[0].area, "Jamaican");
assert.equal(results[1].area, null);
assert.match(results[1].reason, /listed but has 0 meals/);
assert.equal(results[2].area, null);
assert.equal(results[3].area, null);
// "Puerto Rican" is in our area-list fixture but we have no filter fixture for it,
// so the stand-in throws and the mapper must not guess.
assert.equal(results[4].area, null);
assert.match(results[4].reason, /could not check/);
console.log("OK 02-cuisine-to-area");
