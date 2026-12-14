---
name: themealdb-api
description: How to call TheMealDB recipe API correctly from this project's Netlify Functions, covering endpoints, the test key vs supporter key, lookup-before-show, ingredient/measure pairing, empty results, image sizes and attribution. Use when writing or reviewing any code, test or copy that touches TheMealDB data.
---

# TheMealDB API

Source: https://www.themealdb.com/api.php and https://www.themealdb.com/AGENTS.md (read 2026-12-14). Background: `docs/01-use-case-and-scoring.md`.

## Rules
1. **Call TheMealDB only from Netlify Functions** (`netlify/functions/*`), never from the browser. The key comes from `process.env.MEALDB_API_KEY` (default `1`).
2. Key `1` is for development and educational use. A public app-store release needs the supporter (premium) key. Swapping keys is an env-var change, never a code change.
3. **Search/filter first, then always `lookup.php?i={idMeal}` before showing a recipe.** `filter.php` returns only `idMeal`, `strMeal`, `strMealThumb`.
4. Never invent quantities, steps, temperatures or substitutions. Never claim a recipe is allergen-free, halal, kosher, vegan etc. from its name, category or tags.
5. `meals` may be `null` or `[]`. Treat that as "not found" and return a clean 404-style payload.
6. URL-encode user input. Spaces in filter values may be underscores (`chicken_breast`).
7. Do not scrape themealdb.com HTML; do not resell the API.

## Endpoints (base `https://www.themealdb.com/api/json/v1/{key}/`)
| Need | Request |
|---|---|
| Search by name | `search.php?s={name}` |
| By first letter | `search.php?f={letter}` |
| Full meal | `lookup.php?i={idMeal}` |
| Random | `random.php` |
| Categories (with details) | `categories.php` |
| Lists | `list.php?c=list`, `list.php?a=list` (areas), `list.php?i=list` |
| Filters (summaries) | `filter.php?i=`, `filter.php?c=`, `filter.php?a=` |
Premium only (v2): multi-ingredient filter, `randomselection.php`, `latest.php`, more than 100 results.

## Normalising a meal (do this in one shared helper, `netlify/lib/mealdb.ts`)
```ts
type Ingredient = { name: string; measure: string };
function ingredients(meal: Record<string, string | null>): Ingredient[] {
  const out: Ingredient[] = [];
  for (let n = 1; n <= 20; n++) {
    const name = (meal[`strIngredient${n}`] ?? "").trim();
    if (!name) continue;                                   // skip null/empty slots
    out.push({ name, measure: (meal[`strMeasure${n}`] ?? "").trim() }); // measure may be blank
  }
  return out;
}
```
Normalised shape returned by `/api/meal/:id`:
`{ id, name, category, area, image, youtube, source, tags[], ingredients[], steps[], completeness, attribution, mealUrl }`.
- `steps`: split `strInstructions` on line breaks or "STEP n"; drop empty lines.
- `mealUrl`: `https://www.themealdb.com/meal/{idMeal}`.

## Images
- Meal: `{strMealThumb}/small` (200), `/medium` (350), `/large` (500). Use `/medium` in lists and `/large` on the detail page.
- Ingredient: `https://www.themealdb.com/images/ingredients/{Name}.png` (+ `/small` etc.). URL-encode the name.
- CSP must allow `img-src https://www.themealdb.com`.

## Attribution (show on every recipe view)
"Recipe data and imagery: TheMealDB (https://www.themealdb.com/)", plus a link from the meal name to `mealUrl`.

## Caching
Our function responses: `Cache-Control: public, max-age=300` (plus a longer CDN TTL, see `netlify-deploy-and-config`). The service worker uses stale-while-revalidate (see `service-worker-offline`).

## Tests you must keep green
Fixtures for a full meal, a meal with blank measures, `meals:null`; see `testing-automation`.
